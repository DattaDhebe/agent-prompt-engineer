import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { rawJSON } from '../../../profiles/raw-json.mjs';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { score } from '../score.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { reviewPanel, majority, record, price } from '../prefix/report.mjs';
import { usage } from './client.mjs';
import { source, protocol, readBlock, selected } from './run.mjs';

const units = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'brief-review-' + i + '.local.json'));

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
    const { setup, trials, ...header } = data.blocks[i];
    const { agent } = block;
    const { toolsHash, developerParts } = study.tools[agent];
    if (!isDeepStrictEqual(header, { ...expectedHeader(study, block), toolsHash, developerParts }) ||
        !Array.isArray(trials) || trials.length !== block.schedule.length - 1) throw new Error('Unmatched block.');
    fields(setup, units);
    usage(agent, setup, true, null);
    for (const [j, row] of trials.entries()) {
      const { id, request } = block.schedule[j + 1];
      const { workload } = study.items.find(t => t.id === id);
      const writing = workload === 'writing';
      fields(row, ['id', 'repeat', ...units, 'first', 'success', 'changed', 'delivered', 'topic',
        ...(writing ? ['review', 'checks'] : [])]);
      if (row.id !== id || row.repeat !== block.repeat || row.topic !== selected(block, j + 1) ||
          [row.first, row.success, row.changed, row.delivered].some(t => typeof t !== 'boolean') ||
          row.first !== row.success || (!row.changed && row.success !== row.delivered) ||
          (row.changed && (row.success || !rawJSON(request) || workload !== 'extraction'))) {
        throw new Error('Mismatched turn, selection or grade.');
      }
      usage(agent, row, false, row.topic);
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

export function compare(plan, rows, costs) {
  const setup = {};
  for (const arm of ['baseline', 'optimized']) {
    setup[arm] = costs.reduce((sum, pair) => sum + pair[arm], 0) / costs.length;
  }
  const pooled = score({ ...plan, setup }, rows);
  const byRepeat = costs.map((actual, i) => score({ ...plan, setup: actual }, rows).byRepeat[i]);
  const reasons = [];
  if (pooled.savings === null) reasons.push('Undefined cost per success.');
  else if (pooled.savings < 0.30) reasons.push('Savings below 30%.');
  if (pooled.optimized.first < pooled.baseline.first) reasons.push('First-attempt accuracy declined.');
  const pass = !reasons.length;
  for (const trial of byRepeat) {
    if (!trial.meetsTarget) reasons.push('Repeat ' + trial.repeat + ' · ' + trial.reasons.join(' '));
  }
  const inconclusive = pooled.savings === null || byRepeat.some(r => r.savings === null || r.meetsTarget !== pass);
  const pairs = rows.filter(t => t.arm === 'baseline').map(t =>
    [t, rows.find(u => u.arm === 'optimized' && u.id === t.id && u.repeat === t.repeat)]);
  return { ...pooled, byRepeat, reasons, inconclusive, meetsTarget: !reasons.length,
    activated: pairs.filter(([, b]) => b.topic !== null).length,
    gained: pairs.filter(([a, b]) => !a.first && b.first).length,
    lost: pairs.filter(([a, b]) => a.first && !b.first).length };
}

export function verify(study, data) {
  validate(study, data);
  const { items, plan, intent } = study;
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
        for (const t of trials) rows.push({ ...t, arm, first: t.delivered, success: t.delivered });
      }
      results[mode][agent] = Object.fromEntries(plan.workloads.map(key => {
        const ids = items.filter(t => t.workload === key).map(t => t.id);
        const report = compare({ ids, uses: plan.uses, repeats: plan.repeats, rates },
          rows.filter(t => ids.includes(t.id)), costs);
        const { selected, recognized, wrong, falseSelections } = intent[key];
        if (!selected || !recognized || wrong || falseSelections || report.activated !== selected * plan.repeats) {
          report.meetsTarget = false;
          report.reasons.push('Role selection failed a check.');
        }
        return [key, report];
      }));
    }
  }
  return { results, intent };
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
  for (const [i, b] of data.blocks.entries()) {
    delete b.attribution;
    for (const [j, t] of b.trials.entries()) t.topic = runs[i].trials[j].topic;
  }
  const { results } = verify(study, data);
  await save(join(local, 'brief-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
