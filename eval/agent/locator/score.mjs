import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { reviewPanel } from '../prefix/report.mjs';
import { record, verify } from '../workspace/report.mjs';
import { development, read, log } from './probe.mjs';

const forms = [1, 2, 3].map(n => join(local, 'locator-review-' + n + '.local.json'));
export function unpack({ planSha256, blocks, plan }, content) {
  let rows;
  try { rows = content.trimEnd().split('\n').map(line => JSON.parse(line)); }
  catch { throw new Error('Invalid ledger JSON.'); }
  if (!content.endsWith('\n') || !same(rows.shift(), { planSha256 }) ||
      !same(rows.pop(), { complete: planSha256 })) throw new Error('Incomplete or different probe.');
  const runs = blocks.map(({ agent, arm, schedule }) => {
    if (!same(rows.shift(), { agent, arm })) throw new Error('Wrong probe block.');
    return { trials: schedule.map(({ id }) => {
      if (!same(rows.shift(), { start: id })) throw new Error('Wrong development task.');
      const calls = [];
      while (rows[0]?.charge) calls.push(rows.shift().charge);
      const row = rows.shift();
      if (row?.id !== id || !calls.length || calls.length > plan.limit) throw new Error('Missing probe charges.');
      return { ...row, calls };
    }) };
  });
  if (rows.length) throw new Error('Unexpected ledger entries.');
  return runs;
}

export async function published() {
  const study = await development();
  const data = JSON.parse(await read('evidence.json'));
  const { results, qualifies } = verify(study, data);
  if (Object.values(qualifies).some(Boolean)) throw new Error('A single development run cannot qualify.');
  return results;
}

async function main(action) {
  if (action === 'verify') {
    const results = await published();
    for (const [agent, groups] of Object.entries(results.observed)) {
      for (const arm of ['baseline', 'optimized']) {
        const rows = Object.values(groups).map(g => g[arm]);
        const total = k => rows.reduce((s, t) => s + t[k], 0);
        const tokens = total('input') + total('cacheRead') + total('cacheWrite') + total('output');
        console.log(agent, arm, 'passes by workload', rows.map(t => t.first).join('/'), 'calls', total('calls'),
          'actions', total('tools'), 'tokens', tokens, 'spend', total('variableCost').toFixed(6));
      }
    }
    return;
  }
  if (!['blind', 'record'].includes(action)) throw new Error('Choose blind, record or verify.');
  const study = await development();
  const runs = unpack(study, await readText(log));
  const original = blind(study.items, runs);
  if (action === 'blind') {
    for (const path of forms) await writeFile(path, JSON.stringify(original, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    return console.log(original.length, 'distinct writing answers to review.');
  }
  const completed = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await record(study, runs, reviewPanel(original, completed));
  verify(study, data);
  const lines = data.blocks.map(({ trials, ...b }) => JSON.stringify(b).slice(0, -1) +
    ',"trials":[\n      ' + trials.map(t => JSON.stringify(t)).join(',\n      ') + '\n    ]}');
  const result = '{\n  "blocks": [\n    ' + lines.join(',\n    ') + '\n  ],\n  "reviews": ' +
    JSON.stringify(data.reviews) + '\n}\n';
  if (!same(JSON.parse(result), data)) throw new Error('Serialization failed.');
  await writeFile(new URL('evidence.json', import.meta.url), result, { flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv[2]); } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Invalid probe JSON.');
    throw error;
  }
}
