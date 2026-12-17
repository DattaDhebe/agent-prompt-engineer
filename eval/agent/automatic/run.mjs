import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { automaticJSON, rawJSON } from '../../../profiles/raw-json.mjs';
import { matches, readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { deliveryPair } from '../json.mjs';
import { collect } from '../mixed/run.mjs';
import { readCalls } from '../mixed/report.mjs';
import { compareWorkloads, measure } from '../report.mjs';

const source = path => readText(new URL(path, import.meta.url));
const file = agent => join(local, 'automatic-' + agent + '.jsonl');
const units = ['input', 'cacheRead', 'cacheWrite', 'output', 'extraCost'];
const json = data => JSON.stringify(data, null, 2) + '\n';

function fields(object, allowed) {
  if (!object || Array.isArray(object) || !isDeepStrictEqual(Object.keys(object).sort(), [...allowed].sort())) {
    throw new Error('Unexpected public fields.');
  }
}

export async function protocol() {
  const raw = await source('plan.json');
  const { tasksPerWorkload, sources } = JSON.parse(raw);
  for (const [name, hash] of Object.entries(sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed input ' + name);
  }
  const plan = { ...JSON.parse(await source('../plan.json')), workloads: ['extraction'], tasksPerWorkload,
    suiteSha256: sources['tasks.json'] };
  const items = JSON.parse(await source('tasks.json'));
  if (items.length !== tasksPerWorkload || new Set(items.map(t => t.request)).size !== items.length ||
      items.some((t, i) => t.id !== 'auto-' + String(i + 1).padStart(2, '0') || !t.request?.trim() ||
        t.workload !== 'extraction' || !t.expected || typeof t.expected !== 'object' || Array.isArray(t.expected))) {
    throw new Error('Invalid extraction suite.');
  }
  const schedule = [{ id: 'warmup', repeat: 0, request: plan.warmup }];
  for (let k = 0; k < plan.repeats; k++) {
    for (let i = 0; i < items.length; i++) {
      const { id, request } = items[(i + k) % items.length];
      schedule.push({ id, repeat: k + 1, request });
    }
  }
  return { plan, items, schedule, guide: await source('../../../AGENTS.md'), planSha256: sha256(raw) };
}

export async function audit() {
  const probes = JSON.parse(await source('../../../test/fixtures/automatic-intent.json'));
  if (probes.length !== 96 || new Set(probes.map(p => p.request)).size !== probes.length ||
      probes.some(p => !p.request?.trim() || typeof p.eligible !== 'boolean') ||
      probes.filter(p => p.eligible).length !== 36) throw new Error('Invalid intent checks.');
  const counts = { truePositive: 0, falsePositive: 0, trueNegative: 0, falseNegative: 0 };
  for (const { request, eligible } of probes) {
    const choice = rawJSON(request);
    if (typeof choice !== 'boolean') throw new Error('Expected a definite selection or abstention.');
    counts[(choice === eligible ? 'true' : 'false') + (choice ? 'Positive' : 'Negative')]++;
  }
  return counts;
}

// The shared collector records a historical delivery alternative. Ignore it.
// Use only the raw answer and the frozen request-aware formatter. Score every
// trial including abstentions, then export only disjoint usage and outcomes.
export async function record(frozen, run) {
  const series = await measure(frozen.items, run, []);
  for (const [index, row] of series.trials.entries()) {
    const { answer } = run.trials[index];
    const { request } = frozen.schedule[index + 1];
    const text = automaticJSON(request, answer);
    row.unwrapped = text !== answer;
    row.delivered = matches(text, frozen.items.find(item => item.id === row.id).expected);
  }
  return { toolsHash: run.toolsHash, developerParts: run.warmup.call.developerParts ?? 0, series };
}

export async function verify(frozen, data) {
  fields(data, ['planSha256', 'agents']);
  fields(data.agents, Object.keys(frozen.plan.agents));
  if (data.planSha256 !== frozen.planSha256) throw new Error('Unmatched study.');
  const intent = await audit();
  const results = { observed: {}, cold: {} };
  for (const [agent, entry] of Object.entries(data.agents)) {
    fields(entry, ['toolsHash', 'developerParts', 'series']);
    const { series, toolsHash, developerParts } = entry;
    if (typeof toolsHash !== 'string' || !/^[a-f0-9]{64}$/.test(toolsHash) ||
        developerParts !== (agent === 'codex' ? 3 : 0)) throw new Error('Unexpected client configuration.');
    fields(series, ['setup', 'trials']);
    fields(series.setup, units);
    validateUsage(agent, series.setup, true);
    const rows = series.trials;
    if (!Array.isArray(rows) || rows.length !== frozen.schedule.length - 1) throw new Error('Missing trials.');
    let selected = 0;
    for (const [index, row] of rows.entries()) {
      const { request, id, repeat } = frozen.schedule[index + 1];
      const eligible = rawJSON(request);
      fields(row, ['id', 'repeat', ...units, 'first', 'success', 'unwrapped', 'delivered']);
      validateUsage(agent, row, false);
      if (row.id !== id || row.repeat !== repeat || row.first !== row.success ||
          (row.unwrapped && !eligible)) throw new Error('Unmatched request or outcome.');
      if (eligible) selected++;
    }
    const arms = deliveryPair(series);
    for (const [name, view] of Object.entries(results)) {
      const groups = compareWorkloads(frozen, arms, name === 'cold');
      const r = groups.extraction;
      r.selected = selected;
      r.unwrapped = rows.filter(t => t.unwrapped).length;
      r.stillWrong = rows.filter(t => t.unwrapped && !t.delivered).length;
      if (intent.falsePositive) r.reasons.push('A separate language test found a false selection.');
      if (!r.unwrapped) r.reasons.push('No answer changed.');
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
  const [action, client] = process.argv.slice(2);
  if (action === 'verify') return console.log(json(await published()));
  const frozen = await protocol();
  const agents = Object.keys(frozen.plan.agents);
  if (action === 'audit') {
    console.log(await audit(), 'selected tasks', frozen.items.filter(t => rawJSON(t.request)).length);
    return;
  }
  if (action === 'collect' && (!client || agents.includes(client))) {
    for (const agent of client ? [client] : agents) await collect(frozen, agent, { destination: file(agent) });
    return;
  }
  if (action !== 'score') throw new Error('Use run.mjs audit|collect [codex|claude]|score|verify');
  const data = { planSha256: frozen.planSha256, agents: {} };
  for (const agent of agents) {
    data.agents[agent] = await record(frozen, await readCalls(frozen, agent, file(agent)));
  }
  const { results } = await verify(frozen, data);
  await writeFile(join(local, 'automatic-results.local.json'), json(data), { flag: 'wx', mode: 0o600 });
  for (const [agent, { extraction: r }] of Object.entries(results.observed)) {
    console.log(agent, r.baseline.first, r.optimized.first, r.selected, r.unwrapped, r.savings, r.meetsTarget);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
