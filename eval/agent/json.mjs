import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { jsonObject } from '../../profiles/json-object.mjs';
import { matches } from '../run.mjs';
import { collect, local, protocol } from './collect.mjs';
import { compareWorkloads, measure, readRun } from './report.mjs';

// Store each inference once. Apply the same exact-answer grader to the agent
// response and to the first result a downstream JSON consumer would receive.
export async function delivery(items, run) {
  const record = await measure(items, run, []);
  for (const [index, row] of record.trials.entries()) {
    const { answer } = run.trials[index];
    const text = jsonObject(answer);
    row.unwrapped = text !== answer;
    row.delivered = matches(text, items.find(t => t.id === row.id).expected);
  }
  return record;
}

// Both alternatives paid for every generated token, including discarded fences.
export function deliveryPair({ setup, trials }) {
  const baseline = [], optimized = [];
  for (const { unwrapped, delivered, ...row } of trials) {
    if (typeof unwrapped !== 'boolean' || typeof delivered !== 'boolean' ||
        (unwrapped ? row.first : delivered !== row.first)) throw new Error('Invalid JSON delivery comparison.');
    baseline.push(row);
    optimized.push({ ...row, first: delivered, success: delivered });
  }
  return { baseline: { setup, trials: baseline }, optimized: { setup, trials: optimized } };
}

async function main() {
  const frozen = await protocol('json');
  const agents = Object.keys(frozen.plan.agents);
  if (process.argv[2] === 'collect') {
    for (const agent of agents) await collect(agent, 'baseline', { suite: 'json' });
    return;
  }
  if (process.argv[2] !== 'score') throw new Error('Use node eval/agent/json.mjs collect|score');
  const records = { planSha256: frozen.planSha256, runtimeSha256: null,
    optimizer: { profile: 'json', filter: frozen.plan.filterSha256 }, agents: {} };
  for (const agent of agents) {
    const run = await readRun(frozen, agent, 'baseline', 'json');
    records.runtimeSha256 = run.header.runtimeSha256;
    const series = await delivery(frozen.items, run);
    records.agents[agent] = { toolsHash: run.toolsHash, series };
    const pair = deliveryPair(series);
    for (const cold of [false, true]) {
      const r = compareWorkloads(frozen, pair, cold).extraction;
      console.log(agent, cold ? 'cold' : 'observed', r.baseline.first, r.optimized.first, r.savings,
        r.meetsTarget ? 'pass' : r.reasons.join(' '));
    }
  }
  await writeFile(join(local, 'json-measurements.local.json'), JSON.stringify(records, null, 2) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
