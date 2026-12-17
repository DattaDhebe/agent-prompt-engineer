import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { compare } from '../brief/report.mjs';
import { reviewPanel, record, price } from '../prefix/report.mjs';
import { validate } from '../route/report.mjs';
import { source, protocol, readBlock } from './run.mjs';

const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'confirm-review-' + i + '.local.json'));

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
        const { repeat, setup, trials } = block;
        const arm = block.arm === 'small' ? 'baseline' : 'optimized';
        costs[repeat - 1][arm] = price(setup, rates);
        for (const t of trials) rows.push({ ...t, arm, topic: arm === 'optimized' ? 'compact' : null, first: t.delivered, success: t.delivered });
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
  for (const [index, b] of data.blocks.entries()) {
    delete b.attribution;
    const { warmup } = runs[index];
    b.compact = warmup.call.compact;
    b.stable = warmup.stable;
    b.modelDigest = warmup.runtime.digest;
  }
  const { results } = verify(study, data);
  await save(join(local, 'confirm-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
