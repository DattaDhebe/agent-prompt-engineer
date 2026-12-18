// One-off supplement to the stopped collection. The original six private
// files stay read-only. This command cannot start a fresh experiment.
import { execFileSync } from 'node:child_process';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { withLocalServer, waitForCold } from '../context/cold.mjs';
import { localModel } from '../route/native.mjs';
import { readLedger } from '../named/run.mjs';
import { protocol, readBlock } from './run.mjs';
import { mock } from './mock.mjs';
import { execute } from './transport.mjs';

const expectedDigest = '398f0a4b9b3d4b1eb06823c7028bd37941f6bbf9b9e36d09cd4e0b59102e8da3';
const interrupted = 5;
const name = b => [b.agent, b.arm, b.repeat].join('-') + '.jsonl';
const original = b => join(local, 'linked-' + name(b));
const path = b => join(local, 'linked-supplement-' + name(b));
const header = ({ planSha256 }, { agent, arm, repeat }) => ({ planSha256, agent, arm, repeat });
const line = row => JSON.stringify(row) + '\n';

export function interruptedPrefix(study, raw) {
  const b = study.blocks[interrupted];
  const id = b.schedule[0].id;
  if (study.planSha256 !== expectedDigest || name(b) !== 'claude-baseline-1.jsonl' ||
      id !== 'linked-code-01' || !raw.endsWith('\n') ||
      !same(raw.trimEnd().split('\n').map(s => JSON.parse(s)), [
        header(study, b), { start: id },
        { charge: { input: 2044, output: 58, cacheRead: 0, cacheWrite: 0, extraCost: 0 } },
        { charge: { input: 53, output: 74, cacheRead: 2080, cacheWrite: 0, extraCost: 0 } },
      ])) throw new Error('Unexpected interruption. No supplement permitted.');
  // A timeout prevented a verified final response. This is an explicit
  // supplemental classification. It is never appended to the original log.
  return raw + line({ id, status: 'unmetered', problem: 'no-final' });
}

async function verifyBoundary(study) {
  for (const block of study.blocks.slice(0, interrupted)) await readBlock(study, block);
  const prefix = interruptedPrefix(study, await readFile(original(study.blocks[interrupted]), 'utf8'));
  for (const block of study.blocks.slice(interrupted + 1)) {
    try { await readFile(original(block)); } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    throw new Error('Additional primary block already exists.');
  }
  return prefix;
}

export async function supplementalBlock(study, block) {
  const index = study.blocks.indexOf(block);
  if (index < 0 || study.planSha256 !== expectedDigest) throw new Error('Unexpected protocol.');
  if (index < interrupted) return readBlock(study, block);
  const raw = await readFile(path(block), 'utf8');
  if (index === interrupted && !raw.startsWith(await verifyBoundary(study))) {
    throw new Error('Original interruption changed.');
  }
  return readLedger(study, block, raw);
}

// The only timeout signal inside execute is the local inference request.
// Stop that cache segment on timeout and retain every confirmed charge.
export async function attempt(params, invoke = execute) {
  const charges = [];
  try {
    return await invoke({ ...params, onCharge: async charge => {
      await params.onCharge(charge);
      charges.push(charge);
    } });
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'TimeoutError' ||
        charges.length >= params.plan.limit) throw error;
    return { id: params.item.id, status: 'unmetered', problem: 'no-final', calls: charges };
  }
}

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
  const prefix = await verifyBoundary(study);
  await preflight(study);
  const { plan } = study;
  // Resume only on complete supplemental boundaries. Never start a task twice.
  let first = -1;
  for (const [index, block] of study.blocks.entries()) {
    if (index < interrupted) continue;
    try {
      await supplementalBlock(study, block);
      if (first !== -1) throw new Error('Unexpected gap between completed blocks.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (first === -1) first = index;
    }
  }
  if (first === -1) return console.log('All supplemental blocks are complete.');
  for (const block of study.blocks.slice(first)) {
    const { agent, arm, repeat } = block;
    version(study, agent);
    const file = path(block);
    const firstSegment = block === study.blocks[interrupted];
    await writeFile(file, firstSegment ? prefix : line(header(study, block)), { flag: 'wx', mode: 0o600 });
    const append = row => appendFile(file, line(row));
    let cursor = firstSegment ? 1 : 0;
    while (cursor < block.schedule.length) {
      await withLocalServer(async endpoint => {
        if (!same(await localModel(plan.runtime.model, endpoint), plan.runtime)) throw new Error('Unexpected runtime.');
        await waitForCold(endpoint);
        while (cursor < block.schedule.length) {
          const { id } = block.schedule[cursor++];
          const item = study.items.find(t => t.id === id);
          await append({ start: id });
          const { calls, ...row } = await attempt({ endpoint, agent, arm, item, plan,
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
  if (process.argv[2] === 'collect') await collect(study);
  else if (process.argv[2] === 'audit') {
    await verifyBoundary(study);
    console.log('Confirmed 80 completed and 1 interrupted. 207 unstarted sessions.');
  } else throw new Error('Use audit or collect.');
}
