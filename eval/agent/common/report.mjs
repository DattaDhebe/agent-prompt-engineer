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
import { validateUsage } from './client.mjs';
import { source, protocol, readBlock } from './run.mjs';

const units = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'common-review-' + i + '.local.json'));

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
    const { setup, trials, compact, ...header } = data.blocks[i];
    const { agent } = block;
    const { toolsHash, developerParts } = study.tools[agent];
    if (compact !== (block.arm === 'optimized') || !isDeepStrictEqual(header, { ...expectedHeader(study, block), toolsHash, developerParts }) ||
        !Array.isArray(trials) || trials.length !== block.schedule.length - 1) throw new Error('Unmatched block.');
    fields(setup, units);
    validateUsage(agent, setup, true, compact);
    for (const [j, row] of trials.entries()) {
      const { id, request } = block.schedule[j + 1];
      const { workload } = study.items.find(t => t.id === id);
      const writing = workload === 'writing';
      fields(row, ['id', 'repeat', ...units, 'first', 'success', 'changed', 'delivered',
        ...(writing ? ['review', 'checks'] : [])]);
      if (row.id !== id || row.repeat !== block.repeat ||
          [row.first, row.success, row.changed, row.delivered].some(t => typeof t !== 'boolean') ||
          row.first !== row.success || (!row.changed && row.success !== row.delivered) ||
          (row.changed && (row.success || !rawJSON(request) || workload !== 'extraction'))) {
        throw new Error('Mismatched turn, selection or grade.');
      }
      validateUsage(agent, row, false, compact);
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

export function verify(study, data) {
  validate(study, data);
  const { items, plan } = study;
  const results = { observed: {}, cold: {} };
  for (const mode of Object.keys(results)) {
    const rates = { ...plan.rates };
    if (mode === 'cold') rates.cacheRead = rates.cacheWrite = rates.input;
    for (const agent of Object.keys(plan.agents)) {
      const rows = [];
      const costs = Array.from({ length: plan.repeats }, () => ({}));
      for (const block of data.blocks.filter(b => b.agent === agent)) {
        const { arm, repeat, setup, trials } = block;
        costs[repeat - 1][arm] = price(setup, rates);
        for (const t of trials) rows.push({ ...t, arm, topic: arm === 'optimized' ? 'common' : null, first: t.delivered, success: t.delivered });
      }
      results[mode][agent] = Object.fromEntries(plan.workloads.map(key => {
        const ids = items.filter(t => t.workload === key).map(t => t.id);
        const report = compare({ ids, uses: plan.uses, repeats: plan.repeats, rates },
          rows.filter(t => ids.includes(t.id)), costs);
        return [key, report];
      }));
    }
  }
  const qualifies = Object.fromEntries(Object.keys(plan.agents).map(agent =>
    [agent, Object.values(results).every(view => Object.values(view[agent]).every(r => r.meetsTarget && !r.inconclusive))]));
  return { results, qualifies };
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
  for (const b of data.blocks) {
    delete b.attribution;
    b.compact = b.arm === 'optimized';
  }
  const { results } = verify(study, data);
  await save(join(local, 'common-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
