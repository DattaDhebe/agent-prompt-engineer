import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { reviewPanel, record } from '../prefix/report.mjs';
import { verify } from '../revision/report.mjs';
import { source, protocol, readBlock } from './run.mjs';

export { verify };

const units = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'lean-review-' + i + '.local.json'));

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
  await save(join(local, 'lean-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
