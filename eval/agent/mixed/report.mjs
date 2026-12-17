import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { local } from '../collect.mjs';
import { blind, compareWorkloads, measure } from '../report.mjs';
import { contract } from '../../../profiles/format.mjs';
import { audit, check, file, protocol, source } from './run.mjs';
import { readText } from '../../run.mjs';
import { validateUsage } from '../delivery/run.mjs';

const usage = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = value => JSON.stringify(value, null, 2) + '\n';
const form = join(local, 'mixed-review.local.json');

function fields(obj, keys) {
  if (!isDeepStrictEqual(Object.keys(obj).sort(), [...keys].sort())) throw new Error('Unexpected report fields.');
}

export async function readCalls(frozen, agent, path = file(agent)) {
  const lines = (await readText(path)).trimEnd().split('\n').map(line => JSON.parse(line));
  const [header, ...rows] = lines;
  const { planSha256, plan } = frozen;
  if (rows.pop()?.complete !== planSha256 || rows.length !== frozen.schedule.length ||
      !isDeepStrictEqual(header, { agent, version: plan.agents[agent], planSha256 })) throw new Error('Incomplete run.');
  const toolsHash = rows[0].call.tools;
  rows.forEach((row, i) => check(frozen, agent, i, row, toolsHash));
  const [warmup, ...trials] = rows;
  return { toolsHash, warmup, trials };
}

function pair(run) {
  return [run, { ...run, trials: run.trials.map(row => ({ ...row, answer: row.delivery.text })) }];
}

// Only measured numeric usage, outcomes and detector decisions leave the local
// directory. A changed answer receives a full independent grade.
export async function record(frozen, run, reviews) {
  const [raw, delivered] = pair(run);
  const baseline = await measure(frozen.items, raw, reviews);
  const optimized = await measure(frozen.items, delivered, reviews);
  const trials = baseline.trials.map((row, i) => {
    const { topic, text } = run.trials[i].delivery;
    const result = optimized.trials[i];
    return { ...row, topic, changed: text !== raw.trials[i].answer, delivered: result.success,
      ...(result.checks === undefined ? {} : { deliveredChecks: result.checks }) };
  });
  return { toolsHash: run.toolsHash, developerParts: run.warmup.call.developerParts ?? 0,
    setup: baseline.setup, trials };
}

function alternatives(frozen, agent, record) {
  fields(record, ['toolsHash', 'developerParts', 'setup', 'trials']);
  const { toolsHash, developerParts, setup, trials } = record;
  fields(setup, usage);
  validateUsage(agent, setup, true);
  if (developerParts !== (agent === 'codex' ? 3 : 0) || typeof toolsHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(toolsHash) || trials.length !== frozen.schedule.length - 1) {
    throw new Error('Unexpected client configuration or trial count.');
  }
  const baseline = [], optimized = [];
  for (const [index, row] of trials.entries()) {
    const task = frozen.schedule[index + 1];
    const item = frozen.items.find(t => t.id === task.id);
    const writing = item.workload === 'writing';
    fields(row, ['id', 'repeat', ...usage, 'first', 'success', 'topic', 'changed', 'delivered',
      ...(writing ? ['checks', 'deliveredChecks'] : [])]);
    validateUsage(agent, row, false);
    const { topic, changed, delivered, deliveredChecks, ...original } = row;
    if (task.id !== row.id || task.repeat !== row.repeat || row.first !== row.success ||
        (contract(task.request)?.topic ?? null) !== topic ||
        typeof changed !== 'boolean' || typeof delivered !== 'boolean' || (changed && !topic) ||
        (!changed && (row.success !== delivered || row.checks !== deliveredChecks))) throw new Error('Inconsistent comparison.');
    baseline.push(original);
    optimized.push({ ...original, first: delivered, success: delivered, ...(writing ? { checks: deliveredChecks } : {}) });
  }
  return { baseline: { setup, trials: baseline }, optimized: { setup, trials: optimized } };
}

export async function verify(frozen, data) {
  fields(data, ['planSha256', 'agents']);
  fields(data.agents, Object.keys(frozen.plan.agents));
  if (data.planSha256 !== frozen.planSha256) throw new Error('Different protocol.');
  const intent = await audit();
  const results = { observed: {}, cold: {} };
  for (const [agent, run] of Object.entries(data.agents)) {
    const arms = alternatives(frozen, agent, run);
    const workload = row => frozen.items.find(t => t.id === row.id).workload;
    for (const [name, mode] of Object.entries(results)) {
      const reports = compareWorkloads(frozen, arms, name === 'cold');
      for (const [topic, report] of Object.entries(reports)) {
        const trials = run.trials.filter(row => workload(row) === topic);
        report.matched = trials.filter(row => row.topic === topic).length;
        report.changed = trials.filter(row => row.changed).length;
        report.gained = trials.filter(row => row.delivered && !row.success).length;
        report.lost = trials.filter(row => row.success && !row.delivered).length;
        if (intent.stats[topic]?.falseSelections) report.reasons.push('A separate language test found a false selection.');
        if (run.trials.some(row => row.topic && row.topic !== workload(row) &&
            (row.topic === topic || workload(row) === topic))) report.reasons.push('A task was misclassified.');
        if (!report.changed) report.reasons.push('No answer changed.');
        if (report.reasons.length) report.meetsTarget = false;
      }
      mode[agent] = reports;
    }
  }
  return { intent, results };
}

async function main() {
  const action = process.argv[2];
  const frozen = await protocol();
  if (action === 'verify') {
    const result = await verify(frozen, JSON.parse(await source('results.json')));
    return console.log(json(result));
  }
  if (!['blind', 'score'].includes(action)) throw new Error('Use report.mjs blind|score|verify');
  const agents = Object.keys(frozen.plan.agents);
  const runs = await Promise.all(agents.map(agent => readCalls(frozen, agent)));
  const original = blind(frozen.items, runs.flatMap(pair));
  if (action === 'blind') {
    await writeFile(form, json(original), { flag: 'wx', mode: 0o600 });
    console.log('Distinct writing answers', original.length);
    return;
  }
  const reviews = JSON.parse(await readText(form));
  if (!isDeepStrictEqual(reviews.map(row => ({ ...row, checks: '' })), original)) {
    throw new Error('Only the four checks may change.');
  }
  const data = { planSha256: frozen.planSha256, agents: {} };
  for (const [i, agent] of agents.entries()) data.agents[agent] = await record(frozen, runs[i], reviews);
  const { results } = await verify(frozen, data);
  await writeFile(join(local, 'mixed-results.local.json'), json(data), { flag: 'wx', mode: 0o600 });
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.matched, r.changed, r.savings, r.meetsTarget);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
