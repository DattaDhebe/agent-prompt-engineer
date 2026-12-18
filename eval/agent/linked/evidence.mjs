import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { reviewPanel } from '../prefix/report.mjs';
import { protocol, readBlock, source } from './run.mjs';
import { record, verify } from '../named/report.mjs';
import { decision } from './audit.mjs';
import { supplementalBlock } from './supplement.mjs';

const forms = [1, 2, 3].map(n => join(local, 'linked-review-' + n + '.local.json'));
const planDigest = '398f0a4b9b3d4b1eb06823c7028bd37941f6bbf9b9e36d09cd4e0b59102e8da3';

async function frozen() {
  const study = await protocol();
  if (study.planSha256 !== planDigest) throw new Error('Expected the frozen linked document comparison.');
  return study;
}

function summarize(study, data) {
  const reports = decision(study, verify(study, data));
  // Count sessions, not actions. A client may read a supplied file again.
  // Delivery without another lookup does not establish a saved tool call.
  const items = new Map(study.items.map(item => [item.id, item]));
  const setup = { combined: ['baseline', 'optimized'], role: ['baseline', 'short'],
    attachment: ['short', 'optimized'] };
  for (const [name, { results }] of Object.entries(reports)) {
    for (const band of Object.values(results)) {
      for (const [agent, workloads] of Object.entries(band)) {
        for (const [workload, group] of Object.entries(workloads)) {
          for (const view of [group, ...group.byRepeat]) {
            for (const [i, arm] of ['baseline', 'optimized'].entries()) {
              view[arm].attachmentOnly = data.blocks.filter(b => b.agent === agent &&
                b.arm === setup[name][i] && (view === group || b.repeat === view.repeat))
                .flatMap(b => b.trials).filter(t => t.reference?.correct && items.get(t.id).workload === workload &&
                  !t.tools.some(a => a.ok && a.bytes > 0 && ['search', 'read_file'].includes(a.tool))).length;
            }
          }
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

// Descriptive only. Reveal no response text, file contents or answer hashes.
// Never repair an answer or alter the grade based on this breakdown.
export function diagnose(study, runs) {
  const items = study.items.filter(t => t.attachment && t.workload === 'extraction');
  const out = { attempts: 0, interrupted: 0, invalidJson: 0, otherShape: 0, wrongValues: 0, exact: 0 };
  for (const { trials } of runs) {
    for (const row of trials) {
      const item = items.find(t => t.id === row.id);
      if (!item) continue;
      out.attempts++;
      if (row.status !== 'complete') { out.interrupted++; continue; }
      let value;
      try { value = JSON.parse(row.answer); } catch { out.invalidJson++; continue; }
      if (same(value, item.expected)) { out.exact++; continue; }
      const keys = Object.keys(item.expected);
      if (value && typeof value === 'object' && !Array.isArray(value) &&
          Object.keys(value).length === keys.length && keys.every(key =>
            Object.hasOwn(value, key) && typeof value[key] === typeof item.expected[key])) out.wrongValues++;
      else out.otherShape++;
    }
  }
  return out;
}

async function main(action) {
  if (action === 'verify') {
    const study = await published();
    const percent = n => n === null ? 'undefined' : (n * 100).toFixed(1) + '%';
    for (const [name, { results, qualifies }] of Object.entries(study)) {
      console.log(name, 'qualification', qualifies);
      for (const [agent, workloads] of Object.entries(results.observed)) {
        if (name === 'combined' && agent === 'codex') console.log('Intent audit', study.combined.selection);
        for (const [key, group] of Object.entries(workloads)) {
          const { baseline: a, optimized: b, savings, inconclusive } = group;
          console.log(agent, key, 'first passes', a.first, b.first, 'of', a.attempts,
            'attached', b.attached, 'metered calls', a.calls, b.calls, 'unverified', a.unknownCalls, b.unknownCalls,
            'savings', percent(savings), 'full input', percent(results.cold[agent][key].savings),
            inconclusive ? 'inconclusive' : '');
        }
      }
    }
    return;
  }
  if (!['blind', 'record', 'replicate', 'diagnose'].includes(action)) {
    throw new Error('Use blind, record, replicate, diagnose or verify.');
  }
  const study = await frozen();
  const load = process.argv[3] === '--supplement' ? supplementalBlock : readBlock;
  const runs = await Promise.all(study.blocks.map(b => load(study, b)));
  if (action === 'diagnose') return console.log(diagnose(study, runs));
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
    await writeFile(join(local, 'linked-replication.local.json'), JSON.stringify({ data, reports }) + '\n',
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
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in linked document results or reviews.');
    throw error;
  }
}
