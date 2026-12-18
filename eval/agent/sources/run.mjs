import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { withLocalServer, waitForCold } from '../context/cold.mjs';
import { localModel } from '../route/native.mjs';
import { mock } from '../workspace/mock.mjs';
import { protocol as previous } from '../workspace/run.mjs';
import { execute, checkAttachment, example, snapshot } from './adapter.mjs';

export const source = file => readText(new URL(file, import.meta.url));
export async function protocol() {
  const raw = await source('plan.json');
  const plan = JSON.parse(raw);
  for (const [file, digest] of Object.entries(plan.sources)) {
    if (sha256(await source(file)) !== digest) throw new Error('Changed study source ' + file);
  }
  const items = (await Promise.all(['code.json', 'exact.json', 'writing.json']
    .map(async name => JSON.parse(await source(name))))).flat();
  const parent = await previous();
  for (const key of ['agents', 'rates', 'workloads', 'uses', 'runtime', 'toolHashes', 'repeats', 'context', 'limit']) {
    if (!same(plan[key], parent.plan[key])) throw new Error('Changed comparison settings.');
  }
  const prior = [...parent.items, ...JSON.parse(await source('../locator/development.json')), example];
  const groups = plan.workloads.map(w => items.filter(item => item.workload === w));
  if (items.length !== 16 || new Set(items.map(t => t.request)).size !== 16 ||
      groups.some((group, i) => group.length !== 4 || group.some((t, j) =>
        t.id !== 'sources-' + plan.workloads[i] + '-0' + (j + 1) || prior.some(other => t.request === other.request)))) {
    throw new Error('Invalid source fixtures.');
  }
  const blocks = parent.blocks.map(block => ({
    ...block,
    schedule: block.schedule.map(old => {
      const { id, request } = items.find(t => t.id === old.id.replace(/^workspace-/, 'sources-'));
      return { id, request };
    }),
  }));
  return { plan, planSha256: sha256(raw), items, blocks };
}

const path = b => join(local, ['sources', b.agent, b.arm, b.repeat].join('-') + '.jsonl');
const header = ({ planSha256 }, { agent, arm, repeat }) => ({ planSha256, agent, arm, repeat });

export function readLedger(study, block, raw) {
  if (!raw.endsWith('\n')) throw new Error('Incomplete source ledger.');
  let rows;
  try { rows = raw.trimEnd().split('\n').map(line => JSON.parse(line)); }
  catch { throw new Error('Malformed source ledger.'); }
  if (!same(rows.shift(), header(study, block))) throw new Error('Wrong block.');
  const trials = [];
  for (const { id } of block.schedule) {
    if (!same(rows.shift(), { start: id })) throw new Error('Incomplete source sequence.');
    const calls = [];
    while (rows[0]?.charge) calls.push(rows.shift().charge);
    const row = rows.shift();
    if (!calls.length || calls.length > study.plan.limit || row?.id !== id || typeof row.answer !== 'string' ||
        !Array.isArray(row.tools) || !['complete', 'exit', 'limit'].includes(row.status) ||
        !same(Object.keys(row).sort(), ['answer', 'id', 'reference', 'status', 'tools'])) throw new Error('Malformed trial.');
    trials.push({ ...row, calls });
  }
  if (!same(rows, [{ complete: study.planSha256 }])) throw new Error('Missing block footer.');
  return { trials };
}

export const readBlock = async (study, block) =>
  readLedger(study, block, await readFile(path(block), 'utf8'));

function version({ plan }, agent) {
  const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (plan.agents[agent] !== actual) throw new Error('Unexpected client version.');
}

async function preflight(study) {
  for (const agent of Object.keys(study.plan.agents)) {
    version(study, agent);
    const digest = await mock(agent, 'baseline');
    if (digest !== study.plan.toolHashes[agent]) throw new Error('Changed tool inventory or client settings.');
    await checkAttachment(agent, study.plan);
    console.log('Verified', agent, 'original request, attachment, tool dispatch and continuation.');
  }
}

async function collect(study) {
  await preflight(study);
  await mkdir(local, { recursive: true });
  const { plan } = study;
  // An entire 16-project block is a single cache history. Resume only at a
  // verified boundary. Never replace or skip a partial or malformed block.
  let first = -1;
  for (const [index, block] of study.blocks.entries()) {
    try {
      await readBlock(study, block);
      if (first !== -1) throw new Error('Unexpected gap between completed blocks.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (first === -1) first = index;
    }
  }
  if (first === -1) return console.log('All source blocks are complete.');
  for (const block of study.blocks.slice(first)) {
    const { agent, arm, repeat } = block;
    version(study, agent);
    await withLocalServer(async endpoint => {
      if (!same(await localModel(plan.runtime.model, endpoint), plan.runtime)) throw new Error('Unexpected runtime.');
      await waitForCold(endpoint);
      const file = path(block);
      const line = row => JSON.stringify(row) + '\n';
      await writeFile(file, line(header(study, block)), { flag: 'wx', mode: 0o600 });
      const append = row => appendFile(file, line(row));
      for (const { id } of block.schedule) {
        const item = study.items.find(t => t.id === id);
        await append({ start: id });
        const { calls, ...row } = await execute({ endpoint, agent, arm, item, plan,
          onCharge: charge => append({ charge }) });
        await append(row);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(10000) });
        const models = (await state.json()).models;
        if (!state.ok || models?.length !== 1 || models[0].digest !== plan.runtime.digest ||
            models[0].context_length !== plan.context) throw new Error('Model or context changed.');
        console.log(agent, arm, repeat, id, row.status, 'calls', calls.length, 'actions', row.tools.length);
      }
      await append({ complete: study.planSha256 });
    }, { context: plan.context, warm: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  if (process.argv[2] === 'mock') await preflight(study);
  else if (process.argv[2] === 'collect') await collect(study);
  else if (process.argv[2] === 'audit') {
    for (const item of study.items) await snapshot(item);
    console.log(study.planSha256, study.items.length, 'tasks',
    study.blocks.length, 'blocks', study.items.length * study.blocks.length, 'sessions');
  } else throw new Error('Use audit, mock or collect.');
}
