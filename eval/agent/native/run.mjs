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
import { example } from '../steady/mock.mjs';
import { checkStable } from './probe.mjs';
import { withFixture } from './fixture.mjs';
import { protocol as steady } from '../steady/run.mjs';
import { protocol as guided } from '../guided/run.mjs';
import { protocol as linked } from '../linked/run.mjs';
import { inspectSelection, selectTask } from './audit.mjs';
import { protocol as checked, readLedger } from '../checked/run.mjs';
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
  for (const key of ['agents', 'toolHashes', 'rates', 'runtime', 'context', 'limit', 'uses', 'workloads']) {
    if (!same(parent.plan[key], plan[key])) throw new Error('Changed client or measurement settings.');
  }
  const desk = await mixed();
  const recent = await checked();
  const examples = JSON.parse(await source('../../../test/fixtures/native-intent.json'));
  if (plan.repeats !== 4 || plan.temperature !== 0 || plan.output !== outputLimit) throw new Error('Unexpected output limit.');
  const past = new Set([example, ...(await guided()).items, ...(await linked()).items, ...examples, ...(await steady()).items, ...recent.items, ...desk.items, ...parent.items, ...previous.items,
    ...JSON.parse(await source('../locator/development.json'))].map(item => item.request));
  const groups = plan.workloads.map(w => items.filter(item => item.workload === w));
  if (items.length !== 16 || new Set(items.map(t => t.request)).size !== 16 ||
      groups.some((group, i) => group.length !== 4 || group.some((t, j) =>
        t.id !== 'native-' + plan.workloads[i] + '-0' + (j + 1) || past.has(t.request) ||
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
      const order = ['baseline', 'optimized'];
      if (agent === 'claude') order.reverse();
      const arms = r % 2 ? order.reverse() : order;
      for (const arm of arms) blocks.push({ agent, arm, repeat: r + 1, schedule });
    }
  }
  const schedule = items.map(item => ({ ...item, selected: selectTask(item.request) }));
  return { plan, planSha256: sha256(raw), items: schedule, blocks, selection: inspectSelection(examples) };
}

const path = b => join(local, ['native', b.agent, b.arm, b.repeat].join('-') + '.jsonl');
const header = ({ planSha256 }, { agent, arm, repeat }) => ({ planSha256, agent, arm, repeat });

export const readBlock = async (study, block) =>
  readLedger(study, block, await readFile(path(block), 'utf8'));

function version({ plan }, agent) {
  const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (plan.agents[agent] !== actual) throw new Error('Unexpected client version.');
}

async function preflight(study, open) {
  for (const agent of Object.keys(study.plan.agents)) {
    version(study, agent);
    for (const arm of ['baseline', 'optimized']) {
      if (selectTask(example.request) !== 'code') throw new Error('Unexpected probe selection.');
      await checkStable(open, agent, arm, study.plan.toolHashes[agent]);
      console.log('Verified', agent, arm, 'matched first inputs and two save, fail, repair, pass sequences.');
    }
  }
}

async function collect(study, open) {
  await preflight(study, open);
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
  if (first === -1) return console.log('All native blocks are complete.');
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
          const { calls, ...row } = await execute({ open, endpoint, agent, arm, item, plan,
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
  if (process.argv[2] === 'mock') await withFixture(open => preflight(study, open));
  else if (process.argv[2] === 'collect') await withFixture(open => collect(study, open));
  else if (process.argv[2] === 'audit') {
    console.log(study.planSha256, study.items.length, 'tasks', study.blocks.length, 'blocks',
      study.items.length * study.blocks.length, 'sessions');
    console.table(study.selection.tally);
    console.log('Audit eligible', study.selection.eligible);
  }
  else throw new Error('Use audit, mock or collect.');
}
