import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { answer, provider } from '../../../local.mjs';
import { chooseGuide } from '../../../profiles/context.mjs';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold, withColdServer } from './cold.mjs';

const path = name => new URL(name, import.meta.url);
const source = name => readText(path(name));
const arms = ['baseline', 'optimized'];

export async function study() {
  const [spec, base, guide, tasks] = await Promise.all(
    ['plan.json', '../plan.json', 'guide.md', 'tasks.json'].map(source));
  const control = JSON.parse(spec);
  if (sha256(base) !== control.basePlanSha256 || sha256(guide) !== control.guideSha256 ||
      sha256(tasks) !== control.suiteSha256) throw new Error('Experiment inputs changed.');
  for (const [name, expected] of Object.entries(control.sources)) {
    if (sha256(await source('../../../' + name)) !== expected) throw new Error('Changed source ' + name);
  }
  const plan = { ...JSON.parse(base), suiteSha256: control.suiteSha256 };
  const items = JSON.parse(tasks);
  const groups = plan.workloads.map(w => items.filter(item => item.workload === w));
  if (items.length !== groups.flat().length || groups.some(g => g.length !== plan.tasksPerWorkload) ||
      new Set(items.map(t => t.id)).size !== items.length) throw new Error('Invalid workload schedule.');
  const schedule = [];
  for (const [a, agent] of Object.keys(plan.agents).entries()) {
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
  return { plan, planSha256: sha256(spec), guide, items, schedule };
}

const checkpoint = join(local, 'context-cold.jsonl');

export function checkRow(frozen, index, row, tools) {
  const task = frozen.schedule[index];
  const { agent, arm, id, repeat, call } = row;
  if (!task || agent !== task.agent || arm !== task.arm || id !== task.id || repeat !== task.repeat ||
      typeof row.answer !== 'string' || !isDeepStrictEqual(row.runtime, frozen.plan.runtime)) {
    throw new Error('Mismatched trial ' + index);
  }
  const enabled = arm === 'optimized' ? frozen.plan.workloads : [];
  const expected = chooseGuide(frozen.guide.trimEnd(), task.request, enabled);
  if (!call || call.guide !== sha256(expected.guide) || call.topic !== expected.topic ||
      !/^[a-f0-9]{64}$/.test(call.tools) || (tools[agent] && tools[agent] !== call.tools)) {
    throw new Error('Unconfirmed project rules, request, or tools at ' + index);
  }
  tools[agent] = call.tools;
  if (row.cacheRead !== 0 || row.cacheWrite !== 0 || row.extraCost !== 0 ||
      !Number.isSafeInteger(row.input) || !Number.isSafeInteger(row.output) ||
      row.input <= 0 || row.output <= 0 || row.input + row.output >= 4096) {
    throw new Error('Unexpected usage or context size at ' + index);
  }
}

export async function loadTrials(frozen) {
  const lines = (await readFile(checkpoint, 'utf8')).trimEnd().split('\n').map(line => JSON.parse(line));
  const tools = {};
  const [header, ...rows] = lines;
  if (header.planSha256 !== frozen.planSha256) throw new Error('Wrong experiment checkpoint.');
  rows.forEach((row, i) => checkRow(frozen, i, row, tools));
  return { rows, tools };
}

async function collect() {
  const frozen = await study();
  const { plan, planSha256, schedule, guide } = frozen;
  for (const [agent, version] of Object.entries(plan.agents)) {
    const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8' }).trim();
    if (actual !== version) throw new Error('Unexpected CLI version.');
  }
  await mkdir(local, { recursive: true });
  try {
    await writeFile(checkpoint, JSON.stringify({ planSha256 }) + '\n', { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const { rows, tools } = await loadTrials(frozen);
  if (rows.length === schedule.length) return;
  await withColdServer(async endpoint => {
    if (!isDeepStrictEqual(await provider(endpoint), plan.runtime)) throw new Error('Runtime mismatch.');
    for (let i = rows.length; i < schedule.length; i++) {
      const { request, ...trial } = schedule[i];
      const enabled = trial.arm === 'optimized' ? plan.workloads : [];
      const cwd = await mkdtemp(join(tmpdir(), 'ape-guide-'));
      try {
        execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd });
        await writeFile(join(cwd, 'AGENTS.md'), guide);
        await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
        await waitForCold(endpoint);
        const result = await answer({ agent: trial.agent, cwd, request, enabled, endpoint });
        const row = { ...trial, ...result };
        // Save before validation so a failed condition cannot silently trigger a rerun.
        await appendFile(checkpoint, JSON.stringify(row) + '\n');
        checkRow(frozen, i, row, tools);
        console.log(i + 1, '/', schedule.length, trial.agent, trial.arm, result.input, result.output);
      } finally {
        await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
      }
    }
    await waitForCold(endpoint);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  collect().catch(error => { console.error(error.message); process.exitCode = 1; });
}
