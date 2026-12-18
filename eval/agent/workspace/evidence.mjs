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

const forms = [1, 2, 3].map(n => join(local, 'workspace-review-' + n + '.local.json'));
const planDigest = 'a6b44d4bf09d328cb2dd0647164f3679869ab91bcf2b7fd7c388218620c628e2';

async function frozen() {
  const study = await protocol();
  if (study.planSha256 !== planDigest) throw new Error('Expected the frozen project comparison.');
  return study;
}

export async function published() {
  const study = await frozen();
  const data = JSON.parse(await source('evidence.json'));
  const report = verify(study, data);
  // Descriptive diagnostics only. The frozen verifier is the sole source
  // of grades, prices, eligibility and decisions.
  for (const price of Object.values(report.results)) {
    for (const [agent, groups] of Object.entries(price)) {
      for (const [workload, group] of Object.entries(groups)) {
        const ids = new Set(study.items.filter(t => t.workload === workload).map(t => t.id));
        for (const view of [group, ...group.byRepeat]) {
          for (const arm of ['baseline', 'optimized']) {
            const trials = data.blocks.filter(b => b.agent === agent && b.arm === arm &&
              (!view.repeat || view.repeat === b.repeat)).flatMap(b => b.trials.filter(t => ids.has(t.id)));
            const sessions = check => trials.filter(t => t.tools.some(check)).length;
            view[arm].noLookup = trials.length - sessions(t => t.ok && t.bytes > 0 &&
              ['read_file', 'search'].includes(t.tool));
            view[arm].edited = sessions(t => t.ok && t.tool === 'write_file');
          }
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
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in workspace results or reviews.');
    throw error;
  }
}
