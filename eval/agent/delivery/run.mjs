import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { answer, provider } from '../../../local.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { wantsObject } from '../../../profiles/delivery.mjs';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold, withLocalServer } from '../context/cold.mjs';
import { delivery, deliveryPair } from '../json.mjs';
import { compareWorkloads } from '../report.mjs';
import { sameSource } from '../versions.mjs';

const source = path => readText(new URL(path, import.meta.url));
const usage = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = value => JSON.stringify(value, null, 2) + '\n';

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  for (const [path, hash] of Object.entries(spec.sources)) {
    if (!sameSource(hash, sha256(await source(path)))) throw new Error('Source changed ' + path);
  }
  const base = JSON.parse(await source('../plan.json'));
  const plan = { ...base, workloads: ['extraction'], tasksPerWorkload: spec.tasksPerWorkload };
  const items = JSON.parse(await source('tasks.json'));
  if (items.length !== plan.tasksPerWorkload || new Set(items.map(t => t.id)).size !== items.length ||
      items.some(t => t.workload !== 'extraction' || !t.expected || typeof t.expected !== 'object' ||
        Array.isArray(t.expected) || !t.request?.trim())) throw new Error('Invalid delivery tasks.');
  const schedule = [{ id: 'warmup', request: plan.warmup, repeat: 0 }];
  for (let k = 0; k < plan.repeats; k++) {
    for (let i = 0; i < items.length; i++) {
      const { id, request } = items[(i + k) % items.length];
      schedule.push({ id, request, repeat: k + 1 });
    }
  }
  return { plan, items, schedule, guide: await source('../../../AGENTS.md'), planSha256: sha256(raw) };
}

export async function auditIntent() {
  const probes = JSON.parse(await source('../../../test/fixtures/raw-object-intent.json'));
  const counts = { truePositive: 0, falsePositive: 0, trueNegative: 0, falseNegative: 0 };
  for (const { request, eligible } of probes) {
    if (typeof eligible !== 'boolean' || !request?.trim()) throw new Error('Invalid probe.');
    const selected = wantsObject(request);
    counts[(selected === eligible ? 'true' : 'false') + (selected ? 'Positive' : 'Negative')]++;
  }
  return counts;
}

function fields(row, allowed) {
  if (!isDeepStrictEqual(Object.keys(row).sort(), [...allowed].sort())) throw new Error('Unexpected report fields.');
}

export function validateUsage(agent, row, setup) {
  const input = row.input + row.cacheRead + row.cacheWrite;
  if (usage.some(k => !Number.isSafeInteger(row[k]) || row[k] < 0) || !row.output || !row.input ||
      input < (agent === 'codex' ? 4096 : 1000) || input + row.output >= codexContext ||
      row.extraCost || row.cacheWrite || (setup && row.cacheRead !== 0)) {
    throw new Error('Unexpected usage or cache state.');
  }
}

// A common response, two downstream alternatives. Neither sees a reference
// answer. Abstentions, incorrect objects and unchanged text are all charged.
export async function verify(frozen, records) {
  fields(records, ['planSha256', 'agents']);
  if (records.planSha256 !== frozen.planSha256) throw new Error('Different plan.');
  fields(records.agents, Object.keys(frozen.plan.agents));
  const intent = await auditIntent();
  const views = { automatic: { observed: {}, cold: {} }, contract: { observed: {}, cold: {} } };
  for (const [agent, record] of Object.entries(records.agents)) {
    fields(record, ['toolsHash', 'developerParts', 'series']);
    if (record.developerParts !== (agent === 'codex' ? 3 : 0) || typeof record.toolsHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(record.toolsHash)) throw new Error('Unverified client configuration.');
    fields(record.series, ['setup', 'trials']);
    const { setup, trials } = record.series;
    fields(setup, usage);
    validateUsage(agent, setup, true);
    if (trials.length !== frozen.schedule.length - 1) throw new Error('Missing trials.');
    const selected = trials.map((row, index) => {
      const { id, repeat, request } = frozen.schedule[index + 1];
      fields(row, [...usage, 'id', 'repeat', 'first', 'success', 'delivered', 'unwrapped']);
      if (id !== row.id || repeat !== row.repeat || row.first !== row.success) throw new Error('Unexpected trial.');
      validateUsage(agent, row, false);
      return wantsObject(request);
    });
    for (const [key, viewsByCache] of Object.entries(views)) {
      const automatic = key === 'automatic';
      const arms = deliveryPair(record.series);
      if (automatic) {
        arms.optimized.trials = arms.optimized.trials.map((row, i) => selected[i] ? row : arms.baseline.trials[i]);
      }
      for (const mode of ['observed', 'cold']) {
        const result = compareWorkloads(frozen, arms, mode === 'cold');
        const r = result.extraction;
        r.selected = trials.filter((_, i) => !automatic || selected[i]).length;
        r.unwrapped = trials.filter((t, i) => t.unwrapped && (!automatic || selected[i])).length;
        if (automatic && intent.falsePositive) {
          r.meetsTarget = false;
          r.reasons.push('The detector selected an unrelated request in the intent test.');
        }
        viewsByCache[mode][agent] = result;
      }
    }
  }
  return { intent, ...views };
}

async function runAgent(agent, frozen) {
  const { plan, schedule, guide } = frozen;
  const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (version !== plan.agents[agent]) throw new Error('Different client version.');
  const rows = [];
  // One clean root per agent, unchanged across calls. Each CLI home is new.
  const cwd = await mkdtemp(join(tmpdir(), 'ape-delivery-'));
  try {
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') };
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', '--template='], { cwd, env });
    await writeFile(join(cwd, 'AGENTS.md'), guide);
    await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
    await withLocalServer(async endpoint => {
      if (!isDeepStrictEqual(await provider(endpoint), plan.runtime)) throw new Error('Different local model.');
      await waitForCold(endpoint);
      for (const { id, repeat, request } of schedule) {
        const result = await answer({ agent, cwd, request, endpoint });
        const { call } = result;
        if (!isDeepStrictEqual(result.runtime, plan.runtime) || call.guide !== sha256(guide.trimEnd()) ||
            call.topic !== null || (call.developerParts ?? 0) !== (agent === 'codex' ? 3 : 0) ||
            (rows.length && !isDeepStrictEqual(rows[0].call, call))) throw new Error('Unconfirmed instructions or tools.');
        validateUsage(agent, result, !repeat);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
        const { models } = await state.json();
        if (!state.ok || models?.length !== 1 || models[0].context_length !== codexContext ||
            models[0].digest !== plan.runtime.digest) throw new Error('Unexpected model state.');
        rows.push({ id, repeat, ...result });
        console.log(agent, rows.length, '/', schedule.length, result.input, result.cacheRead, result.output);
      }
    }, { context: codexContext, warm: true });
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
  const [warmup, ...trials] = rows;
  return { toolsHash: warmup.call.tools, developerParts: warmup.call.developerParts ?? 0,
    series: await delivery(frozen.items, { warmup, trials }) };
}

async function main() {
  const frozen = await protocol();
  const action = process.argv[2];
  if (action === 'verify') {
    const records = JSON.parse(await source('results.json'));
    console.log(json(await verify(frozen, records)));
    return;
  }
  if (action !== 'collect') throw new Error('Use node eval/agent/delivery/run.mjs collect|verify');
  await mkdir(local, { recursive: true });
  const records = { planSha256: frozen.planSha256, agents: {} };
  for (const agent of Object.keys(frozen.plan.agents)) {
    const file = join(local, 'delivery-' + agent + '.local.json');
    await writeFile(file, json({ pending: true, planSha256: frozen.planSha256 }), { flag: 'wx', mode: 0o600 });
    records.agents[agent] = await runAgent(agent, frozen);
    await writeFile(file, json(records.agents[agent]));
  }
  await verify(frozen, records);
  await writeFile(join(local, 'delivery-results.local.json'), json(records), { flag: 'wx', mode: 0o600 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
