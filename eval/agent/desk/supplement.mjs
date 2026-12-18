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
import { readLedger } from '../workspace/run.mjs';
import { execute } from './transport.mjs';
import { readBlock, protocol, source } from './run.mjs';
import { parsePartial } from './partial.mjs';

// This supplement is specific to the archived interruption. An ordinary
// replication must use run.mjs instead, starting in an empty private directory.
export async function supplemental() {
  const study = await protocol();
  const raw = await source('supplement.json');
  const rules = JSON.parse(raw);
  if (study.planSha256 !== rules.original || rules.index !== 3 ||
      !same(rules.partial, { agent: 'claude', arm: 'baseline', repeat: 1 })) throw new Error('Wrong study.');
  for (const [path, digest] of Object.entries(rules.sources)) {
    if (sha256(await source(path)) !== digest) throw new Error('Changed supplement ' + path);
  }
  return { ...study, supplement: sha256(raw) };
}

const extra = join(local, 'desk-extra-1.jsonl');
const original = b => join(local, ['desk', b.agent, b.arm, b.repeat].join('-') + '.jsonl');
const path = b => b.agent === 'claude' && b.arm === 'baseline' && b.repeat === 1 ? extra : original(b);
const header = ({ planSha256 }, { agent, arm, repeat }) => ({ planSha256, agent, arm, repeat });

export const readPartial = async study => parsePartial(study, await readFile(original(study.blocks[3]), 'utf8'));

export async function paired(study, block) {
  if (path(block) !== extra) return readBlock(study, block);
  const lines = (await readFile(extra, 'utf8')).split('\n');
  if (lines.shift() !== JSON.stringify({ supplement: study.supplement })) throw new Error('Wrong replacement.');
  return readLedger(study, block, lines.join('\n'));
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
  await readPartial(study);
  await preflight(study);
  const { plan } = study;
  // An entire 24-project block is a single cache history. Resume only at a
  // verified boundary. Never replace or skip a partial or malformed block.
  let first = -1;
  for (const [index, block] of study.blocks.entries()) {
    try {
      await paired(study, block);
      if (first !== -1) throw new Error('Unexpected gap between completed blocks.');
    } catch (error) {
      if (index < 3 || error.code !== 'ENOENT') throw error;
      if (first === -1) first = index;
    }
  }
  if (first === -1) return console.log('All mixed project blocks are complete.');
  for (const block of study.blocks.slice(first)) {
    const { agent, arm, repeat } = block;
    version(study, agent);
    await withLocalServer(async endpoint => {
      if (!same(await localModel(plan.runtime.model, endpoint), plan.runtime)) throw new Error('Unexpected runtime.');
      await waitForCold(endpoint);
      const file = path(block);
      const line = row => JSON.stringify(row) + '\n';
      const note = file === extra ? line({ supplement: study.supplement }) : '';
      await writeFile(file, note + line(header(study, block)), { flag: 'wx', mode: 0o600 });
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
  const study = await supplemental();
  if (process.argv[2] === 'audit') {
    await readPartial(study);
    for (const block of study.blocks.slice(0, 3)) await readBlock(study, block);
    console.log(study.supplement, 'verified original three blocks and interrupted block prefix.');
  } else if (process.argv[2] === 'collect') await collect(study);
  else throw new Error('Use audit or collect.');
}
