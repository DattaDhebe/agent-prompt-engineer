import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { reviewPanel } from '../prefix/report.mjs';
import { protocol, readBlock, source } from './run.mjs';
import { record, verify } from './report.mjs';

const forms = [1, 2, 3].map(n => join(local, 'sources-review-' + n + '.local.json'));
const planDigest = '6fb38c62a4a1ba9ced17f619f44376db1e150a54bde6505f50900eacee2d4275';

async function frozen() {
  const study = await protocol();
  if (study.planSha256 !== planDigest) throw new Error('Expected the frozen approved file comparison.');
  return study;
}

export async function published() {
  const study = await frozen();
  const data = JSON.parse(await source('evidence.json'));
  const report = verify(study, data);
  // Descriptive only. Distinguish answer quality from the additional
  // evidence-of-access requirement. Never change the frozen pass decision.
  for (const { agent, arm, repeat, trials } of data.blocks) {
    for (const trial of trials) {
      const { workload } = study.items.find(t => t.id === trial.id);
      const correct = Number(trial.status === 'complete' && trial.grade);
      for (const band of Object.values(report.results)) {
        const group = band[agent][workload];
        for (const totals of [group[arm], group.byRepeat[repeat - 1][arm]]) {
          totals.correct = (totals.correct ?? 0) + correct;
        }
      }
    }
  }
  return report;
}

function format({ blocks, reviews }) {
  const rows = blocks.map(({ trials, ...header }) => {
    const lines = trials.map(t => JSON.stringify(t)).join(',\n      ');
    return JSON.stringify(header).slice(0, -1) + ',"trials":[\n      ' + lines + '\n    ]}';
  });
  return '{\n  "blocks": [\n    ' + rows.join(',\n    ') + '\n  ],\n  "reviews": ' +
    JSON.stringify(reviews) + '\n}\n';
}

async function main(action) {
  if (action === 'verify') {
    const { qualifies, results } = await published();
    for (const [agent, workloads] of Object.entries(results.observed)) {
      for (const [key, group] of Object.entries(workloads)) {
        const { baseline: a, optimized: b, savings, inconclusive } = group;
        const percent = n => n === null ? 'undefined' : (n * 100).toFixed(1) + '%';
        console.log(agent, key, 'first passes', a.first, b.first, 'of', a.attempts,
          'calls', a.calls, b.calls, 'savings', percent(savings),
          'full input', percent(results.cold[agent][key].savings), inconclusive ? 'inconclusive' : '');
      }
    }
    console.log('All workloads and both prices passed', qualifies);
    return;
  }
  if (!['blind', 'record'].includes(action)) throw new Error('Use blind, record or verify.');
  const study = await frozen();
  const runs = await Promise.all(study.blocks.map(b => readBlock(study, b)));
  const original = blind(study.items, runs);
  if (action === 'blind') {
    for (const path of forms) {
      await writeFile(path, JSON.stringify(original, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    }
    console.log(original.length, 'distinct writing responses ready for independent reviews.');
    return;
  }
  const votes = await Promise.all(forms.map(async f => JSON.parse(await readText(f))));
  const data = await record(study, runs, reviewPanel(original, votes));
  verify(study, data);
  const text = format(data);
  if (!same(JSON.parse(text), data)) throw new Error('Lossy evidence serialization.');
  await writeFile(new URL('evidence.json', import.meta.url), text, { flag: 'wx' });
  console.log('Recorded', data.blocks.length, 'blocks.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv[2]); } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in source results or reviews.');
    throw error;
  }
}
