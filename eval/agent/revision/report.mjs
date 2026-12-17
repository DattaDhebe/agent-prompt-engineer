import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { rawJSON } from '../../../profiles/raw-json.mjs';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { compare } from '../brief/report.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { reviewPanel, majority, record, price } from '../prefix/report.mjs';
import { validateUsage } from '../common/client.mjs';
import { stable, shortened } from './client.mjs';
import { source, protocol, readBlock } from './run.mjs';

const units = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'revision-review-' + i + '.local.json'));

function fields(row, keys) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !isDeepStrictEqual(Object.keys(row).sort(), [...keys].sort())) throw new Error('Unexpected public fields.');
}

export function validate(study, data) {
  fields(data, ['blocks', 'reviews']);
  if (!Array.isArray(data.blocks) || data.blocks.length !== study.blocks.length || !Array.isArray(data.reviews)) {
    throw new Error('Incomplete comparison.');
  }
  const seen = new Map();
  const votes = data.reviews.map(majority);
  for (const [i, block] of study.blocks.entries()) {
    const { setup, trials, compact, start, ...header } = data.blocks[i];
    const { agent } = block;
    const { toolsHash, developerParts } = study.tools[agent];
    if (compact !== shortened(block) || !isDeepStrictEqual(header, {
      ...expectedHeader(study, block), toolsHash, developerParts,
      modelDigest: study.models[block.arm].digest, stable: stable(block),
    }) ||
        !Array.isArray(trials) || trials.length !== block.schedule.length - 1) throw new Error('Unmatched block.');
    if (!['client', 'verified'].includes(start) || (start === 'verified' && agent !== 'codex')) {
      throw new Error('Unknown warmup status.');
    }
    fields(setup, units);
    if (setup.extraCost !== 0) throw new Error('Unknown warmup charge.');
    validateUsage(agent, setup, true, shortened(block));
    for (const [j, row] of trials.entries()) {
      const { id, request } = block.schedule[j + 1];
      const { workload } = study.items.find(t => t.id === id);
      const writing = workload === 'writing';
      fields(row, ['id', 'repeat', 'status', ...units, 'first', 'success', 'changed', 'delivered',
        ...(writing ? ['review', 'checks'] : [])]);
      const unknown = row.status === 'unknown-exit';
      if (!['client', 'verified', 'metered-exit', 'unknown-exit'].includes(row.status) ||
          (['verified', 'metered-exit'].includes(row.status) && agent !== 'codex') ||
          (row.status.endsWith('exit') && (row.first || row.delivered || row.changed)) ||
          (unknown && !units.every(key => row[key] === null))) throw new Error('Invalid turn status.');
      if ((!unknown && row.extraCost !== 0) || row.id !== id || row.repeat !== block.repeat ||
          [row.first, row.success, row.changed, row.delivered].some(t => typeof t !== 'boolean') ||
          row.first !== row.success || (!row.changed && row.success !== row.delivered) ||
          (row.changed && (row.success || !rawJSON(request) || workload !== 'extraction'))) {
        throw new Error('Mismatched turn, selection or grade.');
      }
      if (!unknown) validateUsage(agent, row, false, shortened(block));
      if (writing) {
        const { review, checks } = row;
        if (!Number.isSafeInteger(review) || review < 0 || review >= votes.length ||
            checks !== votes[review] || row.success !== (checks === '1111') ||
            (seen.has(review) && seen.get(review) !== id)) throw new Error('Inconsistent writing grade.');
        seen.set(review, id);
      }
    }
  }
  if (seen.size !== votes.length) throw new Error('Unmatched reviews.');
}

function pair(study, data, before, after) {
  const { items, plan } = study;
  const results = { observed: {}, cold: {} };
  for (const mode of Object.keys(results)) {
    const rates = { ...plan.rates };
    if (mode === 'cold') rates.cacheRead = rates.cacheWrite = rates.input;
    for (const agent of Object.keys(plan.agents)) {
      const rows = [];
      const costs = Array.from({ length: plan.repeats }, () => ({}));
      for (const block of data.blocks.filter(b => b.agent === agent && [before, after].includes(b.arm))) {
        const { repeat, setup, trials } = block;
        const arm = block.arm === before ? 'baseline' : 'optimized';
        costs[repeat - 1][arm] = price(setup, rates);
        for (const t of trials) rows.push({ ...t, arm, topic: arm === 'optimized' ? after : null, first: t.delivered, success: t.delivered });
      }
      results[mode][agent] = Object.fromEntries(plan.workloads.map(key => {
        const ids = items.filter(t => t.workload === key).map(t => t.id);
        const relevant = rows.filter(t => ids.includes(t.id));
        const missing = relevant.some(t => t.status === 'unknown-exit');
        if (missing) return [key, unpriced(relevant, costs)];
        const report = compare({ ids, uses: plan.uses, repeats: plan.repeats, rates },
          relevant, costs);
        return [key, report];
      }));
    }
  }
  return results;
}

// Never impute zero cost or drop a failed request. Keep paired pass counts
// available even if one missing charge prevents a price comparison.
function unpriced(rows, costs) {
  function summary(group) {
    const run = arm => {
      const attempts = group.filter(t => t.arm === arm);
      const first = attempts.filter(t => t.first).length;
      return { attempts: attempts.length, first, success: first, firstAccuracy: first / attempts.length,
        eventualAccuracy: first / attempts.length, costPerSuccess: null };
    };
    return { baseline: run('baseline'), optimized: run('optimized'), savings: null, meetsTarget: false,
      interruption: true, inconclusive: true, reasons: ['Unknown usage on a failed attempt. No paired price estimate.'] };
  }
  return { ...summary(rows), byRepeat: costs.map((_, i) => ({
    ...summary(rows.filter(t => t.repeat === i + 1)), repeat: i + 1,
  })) };
}

export function verify(study, data) {
  validate(study, data);
  const results = pair(study, data, 'small', 'revised');
  const prior = pair(study, data, 'small', 'compact');
  const change = pair(study, data, 'compact', 'revised');
  const qualifies = {}, metering = {};
  for (const agent of Object.keys(study.plan.agents)) {
    const rows = data.blocks.filter(b => b.agent === agent).flatMap(b => b.trials);
    metering[agent] = Object.fromEntries(['client', 'verified', 'metered-exit', 'unknown-exit'].map(status =>
      [status, rows.filter(t => t.status === status).length]));
    qualifies[agent] = !metering[agent]['unknown-exit'] && Object.values(results).every(view =>
      Object.values(view[agent]).every(r => r.meetsTarget && !r.inconclusive));
  }
  return { results, prior, change, metering, qualifies, revisions: study.revisions };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

async function main(action) {
  if (action === 'verify') return console.log(json(await published()));
  if (!['blind', 'score'].includes(action)) throw new Error('Use blind, score or verify.');
  const study = await protocol();
  const runs = await Promise.all(study.blocks.map(b => readBlock(study, b)));
  const original = blind(study.items, runs);
  const save = (path, data) => writeFile(path, json(data), { flag: 'wx', mode: 0o600 });
  if (action === 'blind') {
    for (const path of forms) await save(path, original);
    return console.log('Distinct writing answers to review', original.length);
  }
  const reviews = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await record(study, runs, reviewPanel(original, reviews));
  for (const [index, b] of data.blocks.entries()) {
    delete b.attribution;
    const { warmup } = runs[index];
    b.start = warmup.status;
    for (const [j, t] of b.trials.entries()) {
      t.status = runs[index].trials[j].status;
      if (t.status === 'unknown-exit') for (const k of units) t[k] = null;
    }
    b.compact = warmup.call.compact;
    b.stable = warmup.stable;
    b.modelDigest = warmup.runtime.digest;
  }
  const { results } = verify(study, data);
  await save(join(local, 'revision-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
