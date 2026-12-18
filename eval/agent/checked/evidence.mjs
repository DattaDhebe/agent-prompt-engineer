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

const forms = [1, 2, 3].map(n => join(local, 'checked-review-' + n + '.local.json'));
const planDigest = '168991df3026bd41a011b9331ae0c5a7f6c5e71a0dc3a9a3f8ce8a73185e0c6e';

async function frozen() {
  const study = await protocol();
  if (study.planSha256 !== planDigest) throw new Error('Expected the frozen save check comparison.');
  return study;
}

// Descriptive only. Keep the frozen scoring and qualification rules intact.
// A failed first check can lead to multiple rewrites in one attempt.
export function saveOutcomes(trials) {
  const sessions = trials.map(row => ({
    row, writes: row.tools?.filter(a => a.tool === 'write_file' && a.ok),
  }));
  const failed = sessions.filter(t => t.writes?.[0]?.checked === 'fail');
  const revised = failed.filter(t => t.writes.length > 1);
  const green = sessions.filter(t => t.writes?.at(-1)?.checked === 'pass');
  return {
    missing: sessions.filter(t => !t.writes).length,
    failedFirst: failed.length,
    revised: revised.length,
    recovered: revised.filter(t => t.row.pass).length,
    lastPublicPass: green.length,
    accepted: green.filter(t => t.row.pass).length,
  };
}

function summarize(study, data) {
  const reports = verify(study, data);
  const ids = new Set(study.items.filter(t => t.workload === 'code').map(t => t.id));
  for (const agent of Object.keys(study.plan.agents)) {
    const blocks = data.blocks.filter(b => b.agent === agent && b.arm === 'optimized');
    for (const { results } of [reports.combined, reports.feedback]) {
      for (const band of Object.values(results)) {
        const code = band[agent].code;
        for (const group of [code, ...code.byRepeat]) {
          const attempts = blocks.filter(b => group === code || b.repeat === group.repeat)
            .flatMap(b => b.trials.filter(t => ids.has(t.id)));
          group.optimized.saves = saveOutcomes(attempts);
        }
      }
    }
  }
  return reports;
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
    for (const [name, { results, qualifies }] of Object.entries(study)) {
      console.log(name, 'qualification', qualifies);
      for (const [agent, workloads] of Object.entries(results.observed)) {
        if (name === 'combined') console.log(agent, 'save outcomes', workloads.code.optimized.saves);
        for (const [key, group] of Object.entries(workloads)) {
          const { baseline: a, optimized: b, savings, inconclusive } = group;
          console.log(agent, key, 'first passes', a.first, b.first, 'of', a.attempts,
            'metered calls', a.calls, b.calls, 'unverified', a.unknownCalls, b.unknownCalls,
            'savings', percent(savings), 'full input', percent(results.cold[agent][key].savings),
            inconclusive ? 'inconclusive' : '');
        }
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
    await writeFile(join(local, 'checked-replication.local.json'), JSON.stringify({ data, reports }) + '\n',
      { flag: 'wx', mode: 0o600 });
    console.log('Stored replication privately. Primary qualification', reports.combined.qualifies);
    return;
  }
  const text = format(data);
  if (!same(JSON.parse(text), data)) throw new Error('Lossy evidence serialization.');
  await writeFile(new URL('evidence.json', import.meta.url), text, { flag: 'wx' });
  console.log('Recorded', data.blocks.length, 'blocks.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv[2]); } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in automatic check results or reviews.');
    throw error;
  }
}
