import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { needsSource } from '../../../profiles/file-cue.mjs';
import { readText, sha256 } from '../../run.mjs';
import { executable } from '../runtime.mjs';
import { local } from '../collect.mjs';
import { checkTurn, verifyHooks } from './activation.mjs';

const topics = ['extraction', 'classification', 'writing', 'lookup'];
const read = file => readText(new URL(file, import.meta.url));
export function inspect(items) {
  if (!Array.isArray(items) || items.length !== 72 || new Set(items.map(t => t.request)).size !== items.length) {
    throw new Error('Expected 72 distinct file requests and controls.');
  }
  const counts = Object.fromEntries([...topics, 'controls'].map(k => [k, { count: 0, cued: 0, unchanged: 0 }]));
  const selected = items.map(({ request, topic, ...extra }) => {
    if (typeof request !== 'string' || !request.trim() || request.length > 2048 || Object.keys(extra).length ||
        !(topic === null || topics.includes(topic))) throw new Error('Unexpected file example.');
    const row = counts[topic ?? 'controls'];
    const cue = needsSource(request);
    row.count++;
    row[cue ? 'cued' : 'unchanged']++;
    return cue;
  });
  if (topics.some(k => counts[k].count !== 8) || counts.controls.count !== 40) {
    throw new Error('Unbalanced examples.');
  }
  const eligible = counts.controls.cued === 0 && topics.every(k => counts[k].cued >= 4);
  return { counts, eligible, selected };
}

export async function protocol() {
  const raw = await read('plan.json');
  const plan = JSON.parse(raw);
  for (const [name, hash] of Object.entries(plan.sources)) {
    if (sha256(await read(name)) !== hash) throw new Error('Unexpected file audit source ' + name);
  }
  const items = JSON.parse(await read('../../../test/fixtures/file-intent.json'));
  return { plan, digest: sha256(raw), items, ...inspect(items) };
}

const ledger = join(local, 'file-cue.local.json');
async function collect(study) {
  const agents = Object.keys(study.plan.agents);
  for (const agent of agents) {
    const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
    if (version !== study.plan.agents[agent]) throw new Error('Unexpected client version.');
  }
  await verifyHooks();
  await mkdir(local, { recursive: true });
  await writeFile(ledger, JSON.stringify({ plan: study.digest }) + '\n', { mode: 0o600, flag: 'wx' });
  for (const agent of agents) {
    for (const [index, item] of study.items.entries()) {
      const cued = await checkTurn(agent, item.request);
      await appendFile(ledger, JSON.stringify({ agent, index, cued }) + '\n');
      if ((index + 1) % 12 === 0) console.log(agent, index + 1, 'initial packets checked.');
    }
  }
}

export function verify(study, rows) {
  const expected = [{ plan: study.digest }, ...Object.keys(study.plan.agents).flatMap(agent =>
    study.selected.map((cued, index) => ({ agent, index, cued })))];
  if (!same(rows, expected)) throw new Error('Incomplete or mismatched hook observations.');
  return { counts: study.counts, eligible: study.eligible, sessions: rows.length - 1 };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await read('observations.json')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  const mode = process.argv[2];
  if (mode === 'collect') await collect(study);
  else if (mode === 'record') {
    const rows = (await readText(ledger)).trimEnd().split('\n').map(row => JSON.parse(row));
    verify(study, rows);
    await writeFile(new URL('observations.json', import.meta.url),
      '[\n  ' + rows.map(r => JSON.stringify(r)).join(',\n  ') + '\n]\n', { flag: 'wx' });
  } else if (mode === 'verify') console.log('Verified', (await published()).sessions, 'native hook observations.');
  else if (mode !== 'audit') throw new Error('Use audit, collect, record or verify.');
  console.log(study.digest);
  console.table(study.counts);
  console.log('Eligible for a separate inference comparison', study.eligible);
}
