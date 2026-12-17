import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { collect } from '../mixed/run.mjs';
import { readCalls } from '../mixed/report.mjs';
import { compareWorkloads } from '../report.mjs';
import { tableValue } from '../../../profiles/table.mjs';
import { automaticJSON } from '../../../profiles/raw-json.mjs';

const source = name => readText(new URL(name, import.meta.url));
const file = (agent, arm) => join(local, 'lookup-' + agent + '-' + arm + '.jsonl');
const units = ['input', 'cacheRead', 'cacheWrite', 'output', 'extraCost'];
const usage = row => Object.fromEntries(units.map(k => [k, row[k]]));
const zero = Object.fromEntries(units.map(k => [k, 0]));
const arms = ['baseline', 'optimized'];

function fields(obj, names) {
  if (!obj || Array.isArray(obj) || !isDeepStrictEqual(Object.keys(obj).sort(), [...names].sort())) {
    throw new Error('Unexpected public fields.');
  }
}

export async function protocol() {
  const raw = await source('plan.json');
  const { sources, tasksPerWorkload } = JSON.parse(raw);
  for (const [name, hash] of Object.entries(sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed study input ' + name);
  }
  const plan = { ...JSON.parse(await source('../plan.json')), workloads: ['extraction'],
    tasksPerWorkload, suiteSha256: sources['tasks.json'] };
  const items = JSON.parse(await source('tasks.json')).map(t => ({ ...t, workload: 'extraction' }));
  if (items.length !== tasksPerWorkload || new Set(items.map(t => t.request)).size !== items.length ||
      items.some((t, i) => t.id !== 'lookup-' + String(i + 1).padStart(2, '0') ||
        !t.request?.trim() || typeof t.expected !== 'string' || !t.expected.trim())) throw new Error('Invalid cases.');
  const schedule = [];
  for (let k = 0; k < plan.repeats; k++) {
    for (let i = 0; i < items.length; i++) {
      const { id, request } = items[(i + k) % items.length];
      schedule.push({ id, repeat: k + 1, request });
    }
  }
  return { plan, items, schedule, guide: await source('../../../AGENTS.md'), planSha256: sha256(raw) };
}

export async function audit() {
  const probes = JSON.parse(await source('../../../test/fixtures/table-intent.json'));
  if (probes.length !== 60 || new Set(probes.map(t => t.request)).size !== probes.length ||
      probes.filter(t => t.expected === null).length !== 40 ||
      probes.some(t => !t.request?.trim() || (t.expected !== null && typeof t.expected !== 'string'))) {
    throw new Error('Invalid language panel.');
  }
  const intent = { answered: 0, wrong: 0, falseSelections: 0, eligible: 20, unrelated: 40 };
  for (const { request, expected } of probes) {
    const value = tableValue(request);
    if (value === null) continue;
    if (expected === null) intent.falseSelections++;
    else if (value !== expected) intent.wrong++;
    else intent.answered++;
  }
  return intent;
}

// Only the unanswered requests reach the model. Keep the original relative
// order, prime each server separately, and charge the warmup on both sides.
export function schedule(study, arm) {
  if (!arms.includes(arm)) throw new Error('Unexpected arm.');
  const calls = study.schedule.filter(t => arm === 'baseline' || tableValue(t.request) === null);
  return { ...study, schedule: [{ id: 'warmup', request: study.plan.warmup, repeat: 0 }, ...calls],
    planSha256: sha256(study.planSha256 + '\n' + arm) };
}

async function record(study, agent) {
  const result = {};
  for (const arm of arms) {
    const { toolsHash, warmup, trials } = await readCalls(schedule(study, arm), agent, file(agent, arm));
    result.toolsHash ??= toolsHash;
    if (toolsHash !== result.toolsHash) throw new Error('Tool definitions changed.');
    const rows = study.schedule.map(({ request, id, repeat }) => {
      const direct = arm === 'baseline' ? null : tableValue(request);
      const row = direct === null ? trials.shift() : null;
      if (direct === null && (row?.id !== id || row?.repeat !== repeat)) throw new Error('Missing inference.');
      const answer = direct ?? automaticJSON(request, row.answer);
      const success = answer.trim() === study.items.find(item => item.id === id).expected;
      return { id, repeat, local: direct !== null, first: success, success, ...(row ? usage(row) : zero) };
    });
    if (trials.length) throw new Error('Unexpected inference.');
    result[arm] = { setup: usage(warmup), trials: rows };
  }
  return result;
}

export async function verify(study, data) {
  fields(data, ['planSha256', 'agents']);
  fields(data.agents, Object.keys(study.plan.agents));
  if (data.planSha256 !== study.planSha256) throw new Error('Different study.');
  const intent = await audit();
  const results = { observed: {}, cold: {} };
  for (const [agent, run] of Object.entries(data.agents)) {
    fields(run, ['toolsHash', ...arms]);
    if (typeof run.toolsHash !== 'string' || !/^[a-f0-9]{64}$/.test(run.toolsHash)) throw new Error('Invalid tools.');
    for (const arm of arms) {
      const block = run[arm];
      fields(block, ['setup', 'trials']);
      fields(block.setup, units);
      validateUsage(agent, block.setup, true);
      if (!Array.isArray(block.trials) || block.trials.length !== study.schedule.length) throw new Error('Incomplete run.');
      for (const [i, row] of block.trials.entries()) {
        fields(row, ['id', 'repeat', 'local', 'first', 'success', ...units]);
        const { request, id, repeat } = study.schedule[i];
        const value = arm === 'baseline' ? null : tableValue(request);
        if (row.id !== id || row.repeat !== repeat || row.first !== row.success || row.local !== (value !== null)) {
          throw new Error('Unexpected lookup decision or result.');
        }
        if (value === null) validateUsage(agent, row, false);
        else if (!isDeepStrictEqual(usage(row), zero) ||
            row.success !== (value === study.items.find(t => t.id === id).expected)) throw new Error('Invalid local result.');
      }
    }
    const selected = run.optimized.trials.filter(row => row.local);
    for (const [mode, view] of Object.entries(results)) {
      const groups = compareWorkloads(study, { baseline: run.baseline, optimized: run.optimized }, mode === 'cold');
      const r = groups.extraction;
      r.resolved = selected.length;
      r.localErrors = selected.filter(t => !t.success).length;
      if (r.localErrors || intent.wrong || intent.falseSelections) r.reasons.push('A local answer failed a check.');
      if (!r.resolved || !intent.answered) r.reasons.push('No verified local coverage.');
      if (r.reasons.length) r.meetsTarget = false;
      view[agent] = groups;
    }
  }
  return { intent, results };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

async function main() {
  const [action, agent, arm] = process.argv.slice(2);
  if (action === 'verify') return console.log(JSON.stringify(await published(), null, 2));
  const study = await protocol();
  if (action === 'audit') return console.log(await audit(), 'Model calls per optimized block including warmup',
    schedule(study, 'optimized').schedule.length);
  if (action === 'collect') {
    const order = [['codex', 'baseline'], ['codex', 'optimized'], ['claude', 'optimized'], ['claude', 'baseline']];
    const blocks = !agent && !arm ? order : order.filter(([a, b]) => a === agent && b === arm);
    if (!blocks.length) throw new Error('Choose a client and arm.');
    for (const [client, name] of blocks) {
      console.log(client, name);
      await collect(schedule(study, name), client, { destination: file(client, name) });
    }
    return;
  }
  if (action !== 'score') throw new Error('Use run.mjs audit|collect|score|verify.');
  const data = { planSha256: study.planSha256, agents: {} };
  for (const client of Object.keys(study.plan.agents)) data.agents[client] = await record(study, client);
  const { results } = await verify(study, data);
  await writeFile(join(local, 'lookup-results.local.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  for (const [client, { extraction: r }] of Object.entries(results.observed)) {
    console.log(client, r.baseline.first, r.optimized.first, r.resolved, r.localErrors, r.savings, r.meetsTarget);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
