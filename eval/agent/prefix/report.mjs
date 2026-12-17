import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { automaticJSON, rawJSON } from '../../../profiles/raw-json.mjs';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind, assess, measure } from '../report.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { atReadRate } from '../cache/pricing.mjs';
import { score } from '../score.mjs';
import { source } from './probe.mjs';
import { attribution, expectedHeader, protocol, readBlock } from './run.mjs';

const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'prefix-review-' + i + '.local.json'));
const units = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const setups = ['baseline', 'optimized'];
const views = ['both', 'raw', 'combined'];

function fields(row, keys) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !isDeepStrictEqual(Object.keys(row).sort(), [...keys].sort())) throw new Error('Unexpected public fields.');
}

export function majority(votes) {
  if (!Array.isArray(votes) || votes.length !== 3 || votes.some(v => typeof v !== 'string' || !/^[01]{4}$/.test(v))) {
    throw new Error('Expected three sets of four binary checks.');
  }
  return Array.from(votes[0], (_, i) => votes.filter(v => v[i] === '1').length >= 2 ? '1' : '0').join('');
}

export function reviewPanel(original, reviews) {
  if (reviews.length !== 3 || reviews.some(form =>
    !isDeepStrictEqual(form.map(row => ({ ...row, checks: '' })), original))) {
    throw new Error('Only the checks may change in each review.');
  }
  return original.map((row, i) => {
    const votes = reviews.map(form => form[i].checks);
    return { ...row, checks: majority(votes), votes };
  });
}

// An anonymous index identifies repeated writing answers to the same task.
// Neither generated text nor a digest of it goes into the public record.
export async function record(study, runs, panel) {
  const blocks = [];
  for (const [i, run] of runs.entries()) {
    const block = study.blocks[i];
    const { setup, trials } = await measure(study.items, run, panel);
    for (const [n, row] of trials.entries()) {
      const item = study.items.find(t => t.id === row.id);
      const { answer } = run.trials[n];
      const text = automaticJSON(item.request, answer);
      row.changed = text !== answer;
      row.delivered = row.changed ? (await assess(item, text, panel)).success : row.success;
      if (item.workload === 'writing') {
        row.review = panel.findIndex(r => r.request === item.request && r.answer === answer);
      }
    }
    const { call } = run.warmup;
    blocks.push({ ...expectedHeader(study, block), toolsHash: call.tools, developerParts: call.developerParts ?? 0,
      attribution: run.warmup.attribution, setup, trials });
  }
  return { blocks, reviews: panel.map(t => t.votes) };
}

export function validate(study, data) {
  fields(data, ['blocks', 'reviews']);
  if (!Array.isArray(data.blocks) || data.blocks.length !== study.blocks.length || !Array.isArray(data.reviews)) {
    throw new Error('Incomplete comparison.');
  }
  const ids = new Map();
  const checks = data.reviews.map(majority);
  for (const [i, block] of study.blocks.entries()) {
    const record = data.blocks[i];
    const { agent } = block;
    const { toolsHash, developerParts } = study.tools[agent];
    const { setup, trials, ...identity } = record;
    if (!isDeepStrictEqual(identity, { ...expectedHeader(study, block), toolsHash, developerParts,
      attribution: attribution(block) }) || !Array.isArray(trials) || trials.length !== block.schedule.length - 1) {
      throw new Error('Unexpected client, block or trial count.');
    }
    fields(setup, units);
    validateUsage(agent, setup, true);
    for (const [j, row] of trials.entries()) {
      const { id, request } = block.schedule[j + 1];
      const { workload } = study.items.find(t => t.id === id);
      const writing = workload === 'writing';
      fields(row, ['id', 'repeat', ...units, 'first', 'success', 'changed', 'delivered',
        ...(writing ? ['checks', 'review'] : [])]);
      validateUsage(agent, row, false);
      if (row.id !== id || row.repeat !== block.repeat ||
          [row.success, row.first, row.changed, row.delivered].some(v => typeof v !== 'boolean') ||
          row.first !== row.success || (!row.changed && row.success !== row.delivered) ||
          (row.changed && (row.success || !rawJSON(request) || workload !== 'extraction'))) {
        throw new Error('Unmatched task, retry or unexpected delivery.');
      }
      if (writing) {
        if (!Number.isSafeInteger(row.review) || row.review < 0 || row.review >= checks.length ||
            (ids.has(row.review) && ids.get(row.review) !== id) ||
            row.checks !== checks[row.review] || row.success !== (row.checks === '1111')) {
          throw new Error('Inconsistent writing checks.');
        }
        ids.set(row.review, id);
      }
    }
  }
  if (ids.size !== checks.length) throw new Error('Unmatched reviews.');
}

export function price(row, rates) {
  return row.extraCost + Object.keys(rates).reduce((sum, key) => sum + row[key] * rates[key], 0) / 1e6;
}

const improved = ({ baseline, optimized }) =>
  optimized.input < baseline.input && optimized.cacheRead > baseline.cacheRead;

// Each tested price is a whole percentage of the fresh input rate. A
// passing price has to work for the pooled comparison and all repeats.
export function passingPrices(report) {
  if (!report.cacheImproved) return null;
  const pass = [];
  for (let percent = 0; percent <= 100; percent++) {
    if (atReadRate(report, percent / 100).meets) pass.push(percent);
  }
  if (!pass.length) return null;
  // With nonnegative costs each target inequality is linear in the read
  // price. Fail rather than display an interval containing a failed price.
  const min = pass[0], max = pass.at(-1);
  if (pass.length !== max - min + 1) throw new Error('Discontinuous price interval.');
  return { min, max };
}

// The base scorer normally charges one common warmup. These repeats each
// started a separate server. Pool with a mean charge and price each repeat
// with its own setup. Rebuild decisions after substituting the actual costs.
export function compare(plan, rows, costs) {
  const { repeats } = plan;
  if (repeats !== 3 || costs.length !== repeats) throw new Error('Expected three repeats with measured setup costs.');
  const setup = Object.fromEntries(setups.map(arm =>
    [arm, costs.reduce((sum, pair) => sum + pair[arm], 0) / repeats]));
  const pooled = score({ ...plan, setup }, rows);
  const byRepeat = costs.map((actual, i) => score({ ...plan, setup: actual }, rows).byRepeat[i]);
  const reasons = [];
  if (pooled.savings === null) reasons.push('Cost per success is undefined.');
  else if (pooled.savings < 0.30) reasons.push('Savings below 30%.');
  if (pooled.optimized.first < pooled.baseline.first) reasons.push('First-attempt accuracy declined.');
  if (!improved(pooled)) reasons.push('Cache reuse did not improve overall.');
  const totalPass = reasons.length === 0;
  for (const trial of byRepeat) {
    if (!improved(trial)) {
      trial.meetsTarget = false;
      trial.reasons.push('Cache reuse did not improve.');
    }
    if (trial.reasons.length) reasons.push('Repeat ' + trial.repeat + ' · ' + trial.reasons.join(' '));
  }
  const inconclusive = pooled.savings === null || byRepeat.some(r => r.savings === null || r.meetsTarget !== totalPass);
  if (inconclusive) reasons.push('The cost comparison is inconclusive.');
  const baseline = rows.filter(t => t.arm === 'baseline');
  const pairs = baseline.map(t => [t, rows.find(u => u.arm === 'optimized' && u.id === t.id && u.repeat === t.repeat)]);
  return { ...pooled, byRepeat, reasons, inconclusive, meetsTarget: !reasons.length,
    cacheImproved: improved(pooled) && byRepeat.every(improved),
    gained: pairs.filter(([a, b]) => !a.first && b.first).length,
    lost: pairs.filter(([a, b]) => a.first && !b.first).length };
}

function results(study, blocks, mode, view) {
  const { items, plan } = study;
  const rates = { ...plan.rates };
  if (mode === 'cold') rates.cacheRead = rates.cacheWrite = rates.input;
  const costs = Array.from({ length: plan.repeats }, () => ({}));
  const rows = [];
  for (const { arm, repeat, setup, trials } of blocks) {
    costs[repeat - 1][arm] = price(setup, rates);
    const useDelivery = view === 'both' || (view === 'combined' && arm === 'optimized');
    for (const row of trials) {
      const success = useDelivery ? row.delivered : row.success;
      rows.push({ ...row, arm, first: success, success });
    }
  }
  return Object.fromEntries(plan.workloads.map(key => {
    const ids = items.filter(t => t.workload === key).map(t => t.id);
    const report = compare({ ids, repeats: plan.repeats, uses: plan.uses, rates },
      rows.filter(t => ids.includes(t.id)), costs);
    report.prices = passingPrices(report);
    return [key, report];
  }));
}

export function verify(study, data) {
  validate(study, data);
  const reports = {};
  for (const view of views) {
    reports[view] = { observed: {}, cold: {} };
    for (const agent of Object.keys(study.plan.agents)) {
      const blocks = data.blocks.filter(t => t.agent === agent);
      for (const mode of Object.keys(reports[view])) reports[view][mode][agent] = results(study, blocks, mode, view);
    }
  }
  return reports;
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

async function main(action) {
  if (action === 'verify') return console.log(json(await published()));
  if (!['blind', 'score'].includes(action)) throw new Error('Use blind, score or verify.');
  const study = await protocol();
  const runs = await Promise.all(study.blocks.map(block => readBlock(study, block)));
  const original = blind(study.items, runs);
  const save = (path, data) => writeFile(path, json(data), { flag: 'wx', mode: 0o600 });
  if (action === 'blind') {
    for (const path of forms) await save(path, original);
    return console.log('Distinct writing answers to review', original.length);
  }
  const reviews = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await record(study, runs, reviewPanel(original, reviews));
  const report = verify(study, data);
  await save(join(local, 'prefix-results.local.json'), data);
  for (const [agent, groups] of Object.entries(report.both.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2]);
}
