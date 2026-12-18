import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { reviewPanel } from '../prefix/report.mjs';
import { readBlock, source } from './run.mjs';
import { readPartial } from './supplement.mjs';
import { recovery, assembled } from './finish.mjs';
import { checkPrefix } from './missing.mjs';
import { verifyAttempts } from './account.mjs';
import { interrupted } from './decision.mjs';
import { subset, checkPartial } from './partial.mjs';
import { record, verify } from './report.mjs';

const formsFor = prefix => [1, 2, 3].map(n => join(local, prefix + '-review-' + n + '.local.json'));
const planDigest = '543690cb4e754bc4b58b1ba6dcd3af542b5ab15b013034a04d7a55b45be18e33';

async function frozen() {
  const study = await recovery();
  if (study.finish !== '1512cf51e2ef9812e153f4e7033c8cb0c2a68d2c46ed6b69603482912b6c1e2e') {
    throw new Error('Expected the published collection conditions.');
  }
  if (study.supplement !== '2a9c2e1a8eabb1653e6cc2464652e9618a8def951bc4379bbf88fcdac3835747') {
    throw new Error('Expected the frozen replacement rules.');
  }
  if (study.planSha256 !== planDigest) throw new Error('Expected the frozen short role comparison.');
  return study;
}

// The first 15 finished rows of Claude's second short block and the next
// task's known calls are already in the paired table. Validate that prefix
// without counting it again. Only its own writing votes may enter that check.
export function auditStop(study, data) {
  const { trials, ...header } = data.blocks[5];
  const row = trials[15];
  if (row.status !== 'unmetered') throw new Error('Missing interruption record.');
  const reviews = [];
  const indexes = new Map();
  const before = trials.slice(0, 15).map(t => {
    if (t.review === undefined) return t;
    if (!indexes.has(t.review)) {
      indexes.set(t.review, reviews.length);
      reviews.push(data.reviews[t.review]);
    }
    return { ...t, review: indexes.get(t.review) };
  });
  return checkPrefix(study, 5, { blocks: [{ ...header, trials: before }], reviews,
    pending: { id: row.id, calls: row.calls } });
}

export async function published() {
  const study = await frozen();
  const pairedText = await source('evidence.json');
  const separate = await source('partial.json');
  if (sha256(pairedText) !== 'eda4fb0d8dec6a882a17d90959c584e50396e74b3c99149b06cb9ce07e2aa14e' ||
      sha256(separate) !== '98bc2f349f5e100751499b8e8374f6416e5681f1de522ac58d081c1604994756') {
    throw new Error('Unexpected historical measurement or missing charge.');
  }
  const data = JSON.parse(pairedText);
  const { supplement, finish, ...prefix } = JSON.parse(separate);
  if (supplement !== study.supplement || finish !== study.finish) throw new Error('Invalid partial record provenance.');
  const report = interrupted(verifyAttempts(study, data));
  // All first calls in this sample were metered, even on tasks that stopped
  // later. Display this input diagnostic independently of the spending gate.
  for (const { agent, arm, repeat, trials } of data.blocks) {
    for (const trial of trials) {
      const first = trial.calls[0];
      if (!first) throw new Error('Cannot price the initial context.');
      const { workload } = study.items.find(t => t.id === trial.id);
      for (const band of Object.values(report.results)) {
        const group = band[agent][workload];
        for (const total of [group[arm], group.byRepeat[repeat - 1][arm]]) {
          total.initialInput = (total.initialInput ?? 0) + first.input + first.cacheRead + first.cacheWrite;
        }
      }
    }
  }
  return { ...report, partial: checkPartial(study, prefix),
    interruptedPrefix: auditStop(study, data) };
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
    const { qualifies, results, partial, interruptedPrefix } = await published();
    console.log('Interrupted Claude Code baseline, separate from the paired sample', partial);
    console.log('Interrupted short block prefix included in the paired table', interruptedPrefix);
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
  const fresh = ['replicate-blind', 'replicate-record'].includes(action);
  if (!fresh && !['blind', 'record'].includes(action)) throw new Error('Use verify, replicate-blind or replicate-record.');
  const forms = formsFor(fresh ? 'replication' : 'desk');
  const study = await frozen();
  const history = fresh ? await Promise.all(study.blocks.map(b => readBlock(study, b))) : await assembled(study);
  const complete = t => t.status !== 'unmetered';
  const runs = history.map(b => ({ trials: b.trials.filter(complete) }));
  const reduced = { ...study, blocks: study.blocks.map((b, i) => ({
    ...b, schedule: b.schedule.filter((_, j) => complete(history[i].trials[j])),
  })) };
  const partial = fresh ? null : await readPartial(study);
  const original = blind(study.items, fresh ? runs : [...runs, partial]);
  if (action === 'blind' || action === 'replicate-blind') {
    for (const path of forms) {
      await writeFile(path, JSON.stringify(original, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    }
    console.log(original.length, 'distinct writing responses ready for independent reviews.');
    return;
  }
  const votes = await Promise.all(forms.map(async f => JSON.parse(await readText(f))));
  const panel = reviewPanel(original, votes);
  if (fresh) {
    const data = await record(study, runs, panel);
    const result = verify(study, data);
    await writeFile(join(local, 'replication.local.json'), JSON.stringify({ data, result }) + '\n',
      { flag: 'wx', mode: 0o600 });
    console.log('New comparison stored privately. All workloads and both prices passed', result.qualifies);
    return;
  }
  const { trials, pending } = partial;
  const reviewsFor = rows => {
    const keys = new Set(blind(study.items, rows).map(r => r.key));
    return panel.filter(r => keys.has(r.key));
  };
  const data = await record(reduced, runs, reviewsFor(runs));
  for (const [i, { trials }] of history.entries()) {
    for (const [j, row] of trials.entries()) {
      if (!complete(row)) data.blocks[i].trials.splice(j, 0, row);
    }
  }
  const prefix = { ...await record(subset(study), [{ trials }], reviewsFor([{ trials }])), pending };
  checkPartial(study, prefix);
  verifyAttempts(study, data);
  auditStop(study, data);
  const text = format(data);
  if (!same(JSON.parse(text), data)) throw new Error('Lossy evidence serialization.');
  await writeFile(new URL('partial.json', import.meta.url), JSON.stringify({
    supplement: study.supplement, finish: study.finish, ...prefix,
  }, null, 2) + '\n', { flag: 'wx' });
  await writeFile(new URL('evidence.json', import.meta.url), text, { flag: 'wx' });
  console.log('Recorded', data.blocks.length, 'blocks.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv[2]); } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in short role results or reviews.');
    throw error;
  }
}
