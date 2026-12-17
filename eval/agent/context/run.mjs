import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { answer, provider } from '../../../local.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { chooseGuide } from '../../../profiles/context.mjs';
import { matchesRequest, matchingTurn } from '../../../profiles/verified.mjs';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold, withColdServer } from './cold.mjs';
import { sameSource } from '../versions.mjs';

const path = name => new URL(name, import.meta.url);
const source = name => readText(path(name));
const arms = ['baseline', 'optimized'];
// The original runner is preserved at commit 4dc3388. The later CLI adds an
// interactive entry point and a policy callback. This study uses neither and
// always passes the exact topic arrays from the original experiment.
const interactive = '9b1b0d3f9843e6762a97a61896e95752a6d46bd288c4a2069a615f1238782fd5';
// Only the frozen historical study retains the original packet and server
// settings. Private calibrations always use the current local transport.
const compatible = {
  'local.mjs': 'b4cd60ab2dbf4ce15070c5680d3edd331739f97356e49290b8a14008e599bcec',
  'eval/agent/context/cold.mjs': '78e89bc655733640b0d9d80aee00d015ac96eb24c126aa0787e313d1cd2634e9',
};

export const contextSize = (plan, agent) => plan.private && agent === 'codex' ? codexContext : 4096;

export async function study() {
  const [spec, base, guide, tasks] = await Promise.all(
    ['plan.json', '../plan.json', 'guide.md', 'tasks.json'].map(source));
  const control = JSON.parse(spec);
  if (sha256(base) !== control.basePlanSha256 || sha256(guide) !== control.guideSha256 ||
      sha256(tasks) !== control.suiteSha256) throw new Error('Experiment inputs changed.');
  for (const [name, expected] of Object.entries(control.sources)) {
    const actual = sha256(await source('../../../' + name));
    if (actual !== expected && !sameSource(compatible[name], actual) && !(name === 'local.mjs' && actual === interactive)) {
      throw new Error('Changed source ' + name);
    }
  }
  return scheduleStudy({ ...JSON.parse(base), suiteSha256: control.suiteSha256 }, guide, JSON.parse(tasks), sha256(spec));
}

export function scheduleStudy(plan, guide, items, planSha256) {
  const groups = plan.workloads.map(w => items.filter(item => item.workload === w));
  if (items.length !== groups.flat().length || groups.some(g => g.length !== plan.tasksPerWorkload) ||
      new Set(items.map(t => t.id)).size !== items.length) throw new Error('Invalid workload schedule.');
  const schedule = [];
  for (const agent of Object.keys(plan.agents)) {
    const a = agent === 'claude' ? 1 : 0;
    function pair(task, repeat, parity) {
      for (const arm of (parity + a) % 2 ? [...arms].reverse() : arms) {
        schedule.push({ agent, arm, id: task.id, request: task.request, repeat });
      }
    }
    pair({ id: 'warmup', request: plan.warmup }, 0, 0);
    for (let k = 0; k < plan.repeats; k++) {
      for (let i = 0; i < plan.tasksPerWorkload; i++) {
        for (let w = 0; w < groups.length; w++) {
          const group = (w + k) % groups.length;
          const index = (i + k) % plan.tasksPerWorkload;
          pair(groups[group][index], k + 1, group + index + k);
        }
      }
    }
  }
  return { plan, planSha256, guide, items, schedule };
}

const checkpoint = directory => join(directory, 'context-cold.jsonl');

export function sections(plan, arm, request) {
  if (arm !== 'optimized' || (plan.private && !matchesRequest(request))) return [];
  return plan.workloads;
}

export function checkRow(frozen, index, row, tools) {
  const task = frozen.schedule[index];
  const { agent, arm, id, repeat, call } = row;
  if (!task || agent !== task.agent || arm !== task.arm || id !== task.id || repeat !== task.repeat ||
      typeof row.answer !== 'string' || !isDeepStrictEqual(row.runtime, frozen.plan.runtime)) {
    throw new Error('Mismatched trial ' + index);
  }
  const enabled = sections(frozen.plan, arm, task.request);
  const expected = chooseGuide(frozen.guide.trimEnd(), task.request, enabled);
  if (!call || call.guide !== sha256(expected.guide) || call.topic !== expected.topic ||
      !/^[a-f0-9]{64}$/.test(call.tools) || (tools[agent] && tools[agent] !== call.tools)) {
    throw new Error('Unconfirmed project rules, request, or tools at ' + index);
  }
  tools[agent] = call.tools;
  if (frozen.plan.private && agent === 'codex' && !(call.developerParts > 0)) {
    throw new Error('Unconfirmed Codex developer instructions.');
  }
  if (row.cacheRead !== 0 || row.cacheWrite !== 0 || row.extraCost !== 0 ||
      !Number.isSafeInteger(row.input) || !Number.isSafeInteger(row.output) ||
      row.input <= 0 || row.output <= 0 || row.input + row.output >= contextSize(frozen.plan, agent)) {
    throw new Error('Unexpected usage or context size at ' + index);
  }
}

export async function loadTrials(frozen, directory = local) {
  const lines = (await readFile(checkpoint(directory), 'utf8')).trimEnd().split('\n').map(line => JSON.parse(line));
  const tools = {};
  const [header, ...rows] = lines;
  if (header.planSha256 !== frozen.planSha256) throw new Error('Wrong experiment checkpoint.');
  rows.forEach((row, i) => checkRow(frozen, i, row, tools));
  return { rows, tools };
}

export async function collect(frozen, directory = local) {
  const { plan, planSha256, schedule, guide } = frozen;
  for (const [agent, version] of Object.entries(plan.agents)) {
    const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8' }).trim();
    if (actual !== version) throw new Error('Unexpected CLI version.');
  }
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(checkpoint(directory), JSON.stringify({ planSha256 }) + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const { rows, tools } = await loadTrials(frozen, directory);
  if (rows.length === schedule.length) return;
  await withColdServer(async endpoint => {
    if (!isDeepStrictEqual(await provider(endpoint), plan.runtime)) throw new Error('Runtime mismatch.');
    for (let i = rows.length; i < schedule.length; i++) {
      const { request, ...trial } = schedule[i];
      const scopes = sections(plan, trial.arm, request);
      const enabled = !plan.private || !scopes.length ? scopes : turn =>
        matchingTurn({ toolsHash: tools[trial.agent] }, turn) ? scopes : [];
      const cwd = await mkdtemp(join(tmpdir(), 'ape-guide-'));
      try {
        const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'LANG'];
        const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
        Object.assign(env, { HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' });
        execFileSync('git', ['init', '--quiet', '--initial-branch=main', '--template='], { cwd, env });
        await writeFile(join(cwd, 'AGENTS.md'), guide);
        await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
        await waitForCold(endpoint);
        // A transport failure before a reply can have an unknown cost. Do not
        // authorize an automatic retry for an unmetered private calibration.
        const pending = join(directory, 'pending.local.json');
        if (plan.private) {
          try {
            await writeFile(pending, JSON.stringify({ index: i }), { flag: 'wx', mode: 0o600 });
          } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            throw new Error('Calibration already running or interrupted before usage was confirmed. Kept full context.');
          }
        }
        const result = await answer({ agent: trial.agent, cwd, request, enabled, endpoint, historical: !plan.private });
        const row = { ...trial, ...result };
        // Save before validation so a failed condition cannot silently trigger a rerun.
        await appendFile(checkpoint(directory), JSON.stringify(row) + '\n');
        checkRow(frozen, i, row, tools);
        if (plan.private) await unlink(pending);
        console.log(i + 1, '/', schedule.length, trial.agent, trial.arm, result.input, result.output);
      } finally {
        // Windows can hold a just-exited CLI's working directory briefly.
        // Retry only cleanup, never the inference that was already recorded.
        await rm(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
      }
    }
    await waitForCold(endpoint);
  }, contextSize(plan, schedule[0].agent));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  study().then(frozen => collect(frozen)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
