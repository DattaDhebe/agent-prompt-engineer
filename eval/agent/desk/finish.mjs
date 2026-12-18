import { execFileSync } from 'node:child_process';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { withLocalServer, waitForCold } from '../context/cold.mjs';
import { localModel } from '../route/native.mjs';
import { mock } from './mock.mjs';
import { execute } from './transport.mjs';
import { source } from './run.mjs';
import { supplemental, paired, readPartial } from './supplement.mjs';
import { parsePrefix } from './missing.mjs';

const oldBlock = join(local, 'desk-claude-optimized-2.jsonl');
const file = i => join(local, 'desk-series-' + i + '.jsonl');
const line = data => JSON.stringify(data) + '\n';
const stopped = ({ id, calls }) => ({ id, calls, status: 'unmetered' });

export async function recovery() {
  const study = await supplemental();
  const raw = await source('finish.json');
  const rules = JSON.parse(raw);
  if (rules.supplement !== study.supplement) throw new Error('Wrong supplemental protocol.');
  for (const [name, digest] of Object.entries(rules.sources)) {
    if (sha256(await source(name)) !== digest) throw new Error('Changed collection source ' + name);
  }
  return { ...study, finish: sha256(raw) };
}

export async function prior(study) {
  await readPartial(study);
  const first = await Promise.all(study.blocks.slice(0, 5).map(b => paired(study, b)));
  const { trials, pending } = parsePrefix(study, 5, await readFile(oldBlock, 'utf8'));
  return [...first, { trials: [...trials, stopped(pending)] }];
}

const header = (study, index) => ({ finish: study.finish, index, offset: index === 5 ? 16 : 0 });

// No retry or replacement for an unmetered call. Keep its earlier charges,
// end the affected cache history and start only unseen tasks in a cold server.
export function readSeries(study, index, raw) {
  const h = header(study, index);
  if (!Number.isInteger(index) || index < 5 || index >= study.blocks.length ||
      !raw.endsWith('\n')) throw new Error('Incomplete recovery ledger.');
  const rows = raw.slice(0, -1).split('\n').map(s => JSON.parse(s));
  if (!same(rows.shift(), h)) throw new Error('Wrong recovery ledger.');
  const trials = [];
  for (const { id } of study.blocks[index].schedule.slice(h.offset)) {
    if (!same(rows.shift(), { start: id })) throw new Error('Missing task start.');
    const calls = [];
    while (rows[0]?.charge) {
      const { charge, ...extra } = rows.shift();
      if (Object.keys(extra).length) throw new Error('Unexpected charge data.');
      calls.push(charge);
    }
    const row = rows.shift();
    if (same(row, { unmetered: id })) {
      if (calls.length >= study.plan.limit) throw new Error('Unexpected missing call.');
      trials.push(stopped({ id, calls }));
    } else {
      if (!calls.length || calls.length > study.plan.limit || row?.id !== id || typeof row.answer !== 'string' ||
          !Array.isArray(row.tools) || !['complete', 'exit', 'limit'].includes(row.status) ||
          !same(Object.keys(row).sort(), ['answer', 'id', 'status', 'tools'])) throw new Error('Malformed trial.');
      trials.push({ ...row, calls });
    }
  }
  if (!same(rows, [{ complete: study.finish }])) throw new Error('Missing recovery footer.');
  return trials;
}

export async function assembled(study) {
  const runs = await prior(study);
  for (let i = 5; i < study.blocks.length; i++) {
    const trials = readSeries(study, i, await readFile(file(i), 'utf8'));
    if (i === 5) runs[i].trials.push(...trials);
    else runs.push({ trials });
  }
  return runs;
}

function version({ plan }, agent) {
  const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (plan.agents[agent] !== actual) throw new Error('Unexpected client version.');
}

async function preflight(study) {
  for (const agent of Object.keys(study.plan.agents)) {
    version(study, agent);
    for (const arm of ['baseline', 'optimized']) {
      const digest = await mock(agent, arm);
      if (digest !== study.plan.toolHashes[agent]) throw new Error('Changed tool inventory or client settings.');
      console.log('Verified', agent, arm, 'role, project convention, request, tool dispatch and continuation.');
    }
  }
}

async function collect(study) {
  await prior(study);
  await preflight(study);
  const { plan } = study;
  let first = null;
  for (let i = 5; i < study.blocks.length; i++) {
    try {
      readSeries(study, i, await readFile(file(i), 'utf8'));
      if (first !== null) throw new Error('Gap between completed blocks.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      first ??= i;
    }
  }
  if (first === null) return;
  for (let i = first; i < study.blocks.length; i++) {
    const { agent, arm, repeat, schedule } = study.blocks[i];
    version(study, agent);
    const h = header(study, i);
    const append = data => appendFile(file(i), line(data));
    await writeFile(file(i), line(h), { flag: 'wx', mode: 0o600 });
    let cursor = h.offset;
    while (cursor < schedule.length) {
      await withLocalServer(async endpoint => {
        if (!same(await localModel(plan.runtime.model, endpoint), plan.runtime)) throw new Error('Unexpected runtime.');
        await waitForCold(endpoint);
        while (cursor < schedule.length) {
          const { id } = schedule[cursor++];
          const item = study.items.find(t => t.id === id);
          await append({ start: id });
          let trial;
          try {
            trial = await execute({ endpoint, agent, arm, item, plan, onCharge: charge => append({ charge }) });
          } catch (error) {
            if (error.message !== 'Missing or inconsistent provider usage.' ||
                !error.stack?.includes('/workspace/meter.mjs')) throw error;
            await append({ unmetered: id });
            console.log(agent, arm, repeat, id, 'unknown usage, stopped block');
            return;
          }
          const { calls, ...row } = trial;
          await append(row);
          const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(10000) });
          const models = (await state.json()).models;
          if (!state.ok || models?.length !== 1 || models[0].digest !== plan.runtime.digest ||
              models[0].context_length !== plan.context) throw new Error('Model or context changed.');
          console.log(agent, arm, repeat, id, row.status, 'calls', calls.length, 'actions', row.tools.length);
        }
      }, { context: plan.context, warm: true });
    }
    await append({ complete: study.finish });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await recovery();
  if (process.argv[2] === 'audit') {
    const existing = (await prior(study)).flatMap(b => b.trials);
    console.log(study.finish, existing.length, 'already started in paired table,',
      study.blocks.flatMap(b => b.schedule).length - existing.length, 'unstarted');
  } else if (process.argv[2] === 'collect') await collect(study);
  else throw new Error('Use audit or collect.');
}
