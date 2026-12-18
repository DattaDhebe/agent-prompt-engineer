import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { reviewPanel } from '../prefix/report.mjs';
import { protocol, readBlock, source } from './run.mjs';
import { record, verify } from '../guided/report.mjs';
import { decision } from './audit.mjs';

const forms = [1, 2, 3].map(n => join(local, 'native-review-' + n + '.local.json'));
const planDigest = '94c754dca5ce5e5525e6513d2502e65e1ea43945e6f74d5a710956f6300a3249';

async function frozen() {
  const study = await protocol();
  if (study.planSha256 !== planDigest) throw new Error('Expected the frozen native hook comparison.');
  return study;
}

function summarize(study, data) {
  const report = decision(study, verify(study, data));
  // Descriptive breakdown only. Group BOTH sides by what the selector
  // would do on the request. Do not use outcomes to define the groups.
  const items = new Map(study.items.map(t => [t.id, t]));
  for (const band of Object.values(report.results)) {
    for (const { agent, arm, repeat, trials } of data.blocks) {
      for (const trial of trials) {
        const { selected, workload } = items.get(trial.id);
        const group = band[agent][workload];
        const key = selected === null ? 'fallback' : 'selected';
        // Partition known spend by the session's final grade and call position.
        // The first call can contain a tool request. A later call is still part
        // of the same attempt and never adds another vote or another pass.
        const outcome = trial.pass ? 'passed' : 'failed';
        for (const row of [group, group.byRepeat[repeat - 1]]) {
          const spend = row[arm].spendByCall ??= {
            passed: { first: 0, later: 0 }, failed: { first: 0, later: 0 },
          };
          const stats = row[arm][key] ??= { attempts: 0, first: 0, tokens: 0, spend: 0, unknown: 0 };
          stats.attempts++;
          if (trial.pass) stats.first++;
          if (trial.status === 'unmetered') stats.unknown++;
          for (const [index, call] of trial.calls.entries()) {
            let charge = call.extraCost;
            for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) {
              stats.tokens += call[field];
              charge += call[field] * group.rates[field] / 1e6;
            }
            stats.spend += charge;
            spend[outcome][index ? 'later' : 'first'] += charge;
          }
        }
      }
    }
  }
  return report;
}

export async function published() {
  return summarize(await frozen(), JSON.parse(await source('evidence.json')));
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
    const study = await published();
    const percent = n => n === null ? 'undefined' : (n * 100).toFixed(1) + '%';
    const { results, qualifies, selection } = study;
    console.table(selection.tally);
    console.log('Eligible for deployment', qualifies);
    for (const [agent, workloads] of Object.entries(results.observed)) {
      for (const [key, group] of Object.entries(workloads)) {
        const { baseline: a, optimized: b, savings, inconclusive } = group;
        console.log(agent, key, 'first passes', a.first, b.first, 'of', a.attempts,
          'guided', b.guided, 'passed', b.guidedPassed, 'incorrect guides', b.wrong,
          'metered calls', a.calls, b.calls, 'unverified', a.unknownCalls, b.unknownCalls,
          'savings', percent(savings), 'full input', percent(results.cold[agent][key].savings),
          inconclusive ? 'inconclusive' : '');
      }
    }
    return;
  }
  if (!['blind', 'record', 'replicate'].includes(action)) throw new Error('Use blind, record, replicate or verify.');
  const study = await frozen();
  const runs = await Promise.all(study.blocks.map(b => readBlock(study, b)));
  const original = blind(study.items, runs.map(({ trials }) => ({
    trials: trials.filter(t => t.status !== 'unmetered'),
  })));
  if (action === 'blind') {
    for (const path of forms) {
      await writeFile(path, JSON.stringify(original, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    }
    console.log(original.length, 'distinct writing responses ready for independent reviews.');
    return;
  }
  const votes = await Promise.all(forms.map(async f => JSON.parse(await readText(f))));
  const data = await record(study, runs, reviewPanel(original, votes));
  const reports = summarize(study, data);
  if (action === 'replicate') {
    await writeFile(join(local, 'native-replication.local.json'), JSON.stringify({ data, reports }) + '\n',
      { flag: 'wx', mode: 0o600 });
    console.log('Stored replication privately. Qualification', reports.qualifies);
    return;
  }
  const text = format(data);
  if (!same(JSON.parse(text), data)) throw new Error('Lossy evidence serialization.');
  await writeFile(new URL('evidence.json', import.meta.url), text, { flag: 'wx' });
  console.log('Recorded', data.blocks.length, 'blocks.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv[2]); } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in guide results or reviews.');
    throw error;
  }
}
