import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { matches, readText, sha256 } from '../run.mjs';
import { local, protocol } from './collect.mjs';
import { gradeCode } from './code-grade.mjs';
import { score } from './score.mjs';
import { routine } from './routine.mjs';
import { selective } from './selective.mjs';
import { direct } from './direct.mjs';

const units = ['input', 'output', 'cacheRead', 'cacheWrite'];
const usage = row => Object.fromEntries([...units, 'extraCost'].map(k => [k, row[k]]));
const reviewKey = (item, answer) => sha256(JSON.stringify([item.id, item.rubric, answer]));
const json = value => JSON.stringify(value, null, 2) + '\n';

export async function readRun(frozen, agent, arm, stage = 'paired') {
  const routed = stage === 'selective' && arm === 'optimized';
  const replication = stage === 'replication';
  const prefix = replication || stage === 'json' ? stage + '-' : '';
  const text = await readFile(join(local, prefix + agent + '-' + (routed ? stage : arm) + '.jsonl'), 'utf8');
  const [header, ...rows] = text.trimEnd().split('\n').map(line => JSON.parse(line));
  const runtime = await readText(new URL('runtime.mjs', import.meta.url));
  const profile = arm === 'baseline' ? null : replication ? await direct() : routed ? await selective() : await routine();
  const identity = profile?.identity ?? null;
  if (header.agent !== agent || header.arm !== arm || header.cliVersion !== frozen.plan.agents[agent] ||
      !isDeepStrictEqual(identity, header.optimizer) ||
      header.planSha256 !== frozen.planSha256 || header.runtimeSha256 !== sha256(runtime) ||
      rows.length !== frozen.schedule.length) throw new Error('Incomplete or mismatched run.');
  const toolsHash = rows[0].calls[0].toolsHash;
  for (const [index, row] of rows.entries()) {
    const task = frozen.schedule[index];
    if (routed && row.route !== profile.forRequest(agent, task.request).route) throw new Error('Route mismatch.');
    const active = routed ? row.route !== null : arm === 'optimized';
    if (row.id !== task.id || row.repeat !== task.repeat || typeof row.answer !== 'string' ||
        row.calls.length !== 1 || row.calls[0].task !== true || row.calls[0].toolsHash !== toolsHash ||
        row.calls[0].marker !== active) throw new Error('Unmatched trial at ' + index);
  }
  const [warmup, ...trials] = rows;
  return { header, toolsHash, warmup, trials };
}

// Show each distinct writing answer once, without agent, run order, arm or cost.
export function blind(items, runs) {
  const answers = new Map();
  for (const { trials } of runs) {
    for (const { id, answer } of trials) {
      const item = items.find(t => t.id === id);
      if (item.workload !== 'writing') continue;
      const key = reviewKey(item, answer);
      answers.set(key, { key, request: item.request, rubric: item.rubric, answer, checks: '' });
    }
  }
  return [...answers.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export async function assess(item, answer, reviews) {
  if (item.workload === 'writing') {
    const key = reviewKey(item, answer);
    const review = reviews.filter(r => r.key === key);
    if (review.length !== 1 || !/^[01]{4}$/.test(review[0].checks) || typeof review[0].checks !== 'string') {
      throw new Error('Need exactly four binary rubric checks for ' + key);
    }
    return { success: review[0].checks === '1111', checks: review[0].checks };
  }
  if (item.workload === 'code') return { success: await gradeCode(answer, item.tests) };
  return { success: matches(answer, item.expected) };
}

// A diagnostic only. The raw answer still has to pass the original grader.
export function fenceOnly(answer, expected) {
  const outer = /^```(?:json)?[ \t]*\r?\n([\s\S]+?)\r?\n```$/i.exec(answer.trim());
  return Boolean(outer && matches(outer[1], expected));
}

// Publish only structured measurements of the synthetic suite. Never forward a
// raw CLI event, path, request, generated answer or review comment.
export async function measure(items, run, reviews, diagnostics = false) {
  const trials = [];
  for (const row of run.trials) {
    const item = items.find(t => t.id === row.id);
    const result = await assess(item, row.answer, reviews);
    if (diagnostics && item.workload === 'extraction') result.fenceOnly = fenceOnly(row.answer, item.expected);
    const route = row.route === undefined ? {} : { route: row.route };
    trials.push({ id: row.id, repeat: row.repeat, ...route, ...usage(row), first: result.success, ...result });
  }
  return { setup: usage(run.warmup), trials };
}

export function compareWorkloads({ plan, items }, arms, cold = false) {
  const rates = cold ? { ...plan.rates, cacheRead: plan.rates.input, cacheWrite: plan.rates.input } : plan.rates;
  const setup = { optimized: 0 };
  const all = [];
  for (const [arm, run] of Object.entries(arms)) {
    const warm = run.setup;
    if (!units.every(k => Number.isSafeInteger(warm[k]) && warm[k] >= 0) ||
      !Number.isFinite(warm.extraCost) || warm.extraCost < 0) throw new Error('Invalid setup usage.');
    setup[arm] = units.reduce((sum, k) => sum + warm[k] * rates[k], 0) / 1e6 + warm.extraCost;
    for (const row of run.trials) {
      const item = items.find(t => t.id === row.id);
      if (!item || (item.workload === 'writing' && (typeof row.checks !== 'string' ||
          !/^[01]{4}$/.test(row.checks) || row.success !== (row.checks === '1111')))) {
        throw new Error('Unknown task or inconsistent writing rubric.');
      }
      all.push({ ...row, arm });
    }
  }
  const reports = {};
  for (const workload of plan.workloads) {
    const ids = items.filter(item => item.workload === workload).map(item => item.id);
    reports[workload] = score({ ids, repeats: plan.repeats, uses: plan.uses, rates, setup },
      all.filter(row => ids.includes(row.id)));
  }
  return reports;
}

async function main() {
  const [action, stage] = process.argv.slice(2);
  if (!['blind', 'score'].includes(action) || !['baseline', 'paired', 'selective', 'replication'].includes(stage)) {
    throw new Error('Use node eval/agent/report.mjs blind|score baseline|paired|selective|replication');
  }
  const replication = stage === 'replication';
  const frozen = await protocol(replication ? 'replication' : 'original');
  const arms = stage === 'baseline' ? ['baseline'] : ['baseline', 'optimized'];
  const runs = [];
  for (const agent of Object.keys(frozen.plan.agents)) {
    for (const arm of arms) runs.push(await readRun(frozen, agent, arm, stage));
  }
  const form = join(local, stage + '-review.local.json');
  if (action === 'blind') {
    const forms = blind(frozen.items, runs);
    if (stage === 'paired' || stage === 'selective') {
      const prior = stage === 'paired' ? 'baseline' : 'paired';
      const graded = JSON.parse(await readText(join(local, prior + '-review.local.json')));
      for (const item of forms) item.checks = graded.find(x => x.key === item.key)?.checks ?? '';
    }
    await writeFile(form, json(forms), { flag: 'wx' });
    console.log('Fill checks in', form);
    return;
  }
  const reviews = JSON.parse(await readText(form));
  if (!isDeepStrictEqual(reviews.map(r => ({ ...r, checks: '' })), blind(frozen.items, runs))) {
    throw new Error('Only checks may change in a blinded review.');
  }
  const records = { planSha256: frozen.planSha256, runtimeSha256: runs[0].header.runtimeSha256,
    optimizer: runs.at(-1).header.optimizer, agents: {} };
  for (const { header, toolsHash, ...run } of runs) {
    const record = records.agents[header.agent] ??= { toolsHash, arms: {} };
    if (toolsHash !== record.toolsHash) throw new Error('Different tool definitions across arms.');
    record.arms[header.arm] = await measure(frozen.items, run, reviews, replication);
    if (header.arm === 'optimized') record.activations = run.trials.filter(r => r.calls[0].marker).length;
  }
  for (const [agent, record] of Object.entries(records.agents)) {
    for (const cold of [false, true]) {
      const results = compareWorkloads(frozen, record.arms, cold);
      for (const [task, r] of Object.entries(results)) {
        const display = a => a ? a.first + '/' + a.attempts + ' ' + (a.costPerSuccess?.toPrecision(5) ?? 'undefined') : '';
        console.log(agent, cold ? 'cold' : 'observed', task, display(r.baseline), display(r.optimized),
          r.savings === null ? 'n/a' : (100 * r.savings).toFixed(1) + '%', r.meetsTarget ? 'pass' : r.reasons.join(' '));
      }
    }
  }
  await writeFile(join(local, stage + '-measurements.local.json'), json(records));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
