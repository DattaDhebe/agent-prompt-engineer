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
import { mock, example } from './mock.mjs';
import { categories } from '../checked/diagnose.mjs';
import { protocol as recent } from '../guided/run.mjs';
import { protocol as checked } from '../checked/run.mjs';
import { inspectSelection } from './audit.mjs';
import { selectNamed } from '../../../profiles/named-file.mjs';
import { protocol as original } from '../workspace/run.mjs';
import { protocol as mixed } from '../desk/run.mjs';
import { protocol as attachments } from '../sources/run.mjs';
import { execute, outputLimit } from './transport.mjs';

export const source = file => readText(new URL(file, import.meta.url));
export async function protocol() {
  const raw = await source('plan.json');
  const plan = JSON.parse(raw);
  for (const [file, digest] of Object.entries(plan.sources)) {
    if (sha256(await source(file)) !== digest) throw new Error('Changed study source ' + file);
  }
  const items = (await Promise.all(['code.json', 'exact.json', 'writing.json']
    .map(async name => JSON.parse(await source(name))))).flat();
  const parent = await original();
  const previous = await attachments();
  for (const key of ['agents', 'toolHashes', 'rates', 'runtime', 'context', 'limit', 'repeats', 'uses', 'workloads']) {
    if (!same(parent.plan[key], plan[key])) throw new Error('Changed client or measurement settings.');
  }
  const desk = await mixed();
  if (plan.output !== outputLimit) throw new Error('Unexpected output limit.');
  const controls = JSON.parse(await source('../../../test/fixtures/named-intent.json'));
  const past = new Set([example, ...controls, ...(await recent()).items, ...(await checked()).items, ...desk.items, ...parent.items, ...previous.items,
    ...JSON.parse(await source('../locator/development.json'))].map(item => item.request));
  const groups = plan.workloads.map(w => items.filter(item => item.workload === w));
  if (items.length !== 16 || new Set(items.map(t => t.request)).size !== 16 ||
      groups.some((group, i) => group.length !== 4 || group.some((t, j) =>
        t.id !== 'named-' + plan.workloads[i] + '-0' + (j + 1) || past.has(t.request) ||
        (t.workload === 'code' ? !t.file || !!t.inline : t.inline !== (j < 2) || !!t.file)))) {
    throw new Error('Invalid mixed project fixtures.');
  }
  const blocks = [];
  for (let r = 0; r < plan.repeats; r++) {
    const schedule = Array.from({ length: 16 }, (_, i) => {
      const { id, request } = groups[(i + r) % 4][(Math.floor(i / 4) + r) % 4];
      return { id, request };
    });
    for (const agent of r % 2 ? ['claude', 'codex'] : ['codex', 'claude']) {
      const order = ['baseline', 'short', 'optimized'];
      if (agent === 'claude') order.reverse();
      const arms = order.slice(r).concat(order.slice(0, r));
      for (const arm of arms) blocks.push({ agent, arm, repeat: r + 1, schedule });
    }
  }
  return { plan, planSha256: sha256(raw), blocks, selection: inspectSelection(controls),
    items: items.map(item => ({ ...item, attachment: selectNamed(item.request, Object.keys(item.files)) })) };
}

const path = b => join(local, ['named', b.agent, b.arm, b.repeat].join('-') + '.jsonl');
const header = ({ planSha256 }, { agent, arm, repeat }) => ({ planSha256, agent, arm, repeat });

export function readLedger(study, block, raw) {
  if (!raw.endsWith('\n')) throw new Error('Partial named file ledger.');
  const rows = raw.slice(0, -1).split('\n').map(s => JSON.parse(s));
  if (!same(rows.shift(), header(study, block))) throw new Error('Wrong block.');
  const trials = [];
  for (const { id } of block.schedule) {
    if (!same(rows.shift(), { start: id })) throw new Error('Missing task start.');
    const calls = [];
    while (rows[0]?.charge) {
      const { charge, ...extra } = rows.shift();
      if (Object.keys(extra).length) throw new Error('Unexpected charge fields.');
      calls.push(charge);
    }
    const row = rows.shift();
    if (row?.status === 'unmetered') {
      if (calls.length >= study.plan.limit || !categories.includes(row.problem) ||
          !same(row, { id, status: 'unmetered', problem: row.problem })) throw new Error('Invalid interrupted trial.');
    } else if (!calls.length || calls.length > study.plan.limit || row?.id !== id ||
        !['complete', 'exit', 'limit'].includes(row.status) || !Array.isArray(row.tools) ||
        typeof row.answer !== 'string' || !same(Object.keys(row).sort(), ['answer', 'id', 'reference', 'status', 'tools'])) {
      throw new Error('Incomplete trial.');
    }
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
    for (const arm of ['baseline', 'short', 'optimized']) {
      const digest = await mock(agent, arm);
      if (digest !== study.plan.toolHashes[agent]) throw new Error('Changed tool inventory or client settings.');
      console.log('Verified', agent, arm, 'role, project convention, original request and named document delivery.');
    }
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
  if (first === -1) return console.log('All named file blocks are complete.');
  for (const block of study.blocks.slice(first)) {
    const { agent, arm, repeat } = block;
    version(study, agent);
    const file = path(block);
    const line = row => JSON.stringify(row) + '\n';
    await writeFile(file, line(header(study, block)), { flag: 'wx', mode: 0o600 });
    const append = row => appendFile(file, line(row));
    let cursor = 0;
    while (cursor < block.schedule.length) {
      await withLocalServer(async endpoint => {
        if (!same(await localModel(plan.runtime.model, endpoint), plan.runtime)) throw new Error('Unexpected runtime.');
        await waitForCold(endpoint);
        while (cursor < block.schedule.length) {
          const { id } = block.schedule[cursor++];
          const item = study.items.find(t => t.id === id);
          await append({ start: id });
          const { calls, ...row } = await execute({ endpoint, agent, arm, item, plan,
            onCharge: charge => append({ charge }) });
          await append(row);
          console.log(agent, arm, repeat, id, row.status, 'calls', calls.length, row.problem ?? '');
          // Break the cache history on a rejected stream. No rerun and no
          // eligibility for the affected comparison. Keep every prior charge.
          if (row.status === 'unmetered') return;
          const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(10000) });
          const models = (await state.json()).models;
          if (!state.ok || models?.length !== 1 || models[0].digest !== plan.runtime.digest ||
              models[0].context_length !== plan.context) throw new Error('Model or context changed.');
        }
      }, { context: plan.context, warm: true });
    }
    await append({ complete: study.planSha256 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  if (process.argv[2] === 'mock') await preflight(study);
  else if (process.argv[2] === 'collect') await collect(study);
  else if (process.argv[2] === 'audit') console.log(study.planSha256, study.items.length, 'tasks',
    study.blocks.length, 'blocks', study.items.length * study.blocks.length, 'sessions', study.selection);
  else throw new Error('Use audit, mock or collect.');
}
