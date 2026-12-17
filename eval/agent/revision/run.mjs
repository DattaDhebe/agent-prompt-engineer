import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { withProject } from '../prefix/probe.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { protocol as previous } from '../general/run.mjs';
import { validateUsage } from '../common/client.mjs';
import { runBlock, stable, shortened, probe } from './client.mjs';
import { feedback } from './feedback.mjs';

export const source = name => readText(new URL(name, import.meta.url));
const path = b => join(local, ['revision', b.agent, b.arm, b.repeat].join('-') + '.jsonl');

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  for (const [name, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed study input ' + name);
  }
  // No access to the new requests or rubric during revision.
  const revisions = await feedback();
  const { plan, items, models, blocks: original, tools, guide } = await previous();
  const setups = { ...models, revised: models.compact };
  const arms = Object.keys(setups);
  const blocks = [];
  for (const b of original.filter(t => t.arm === 'small')) {
    for (let i = 0; i < arms.length; i++) {
      blocks.push({ ...b, arm: arms[(i + b.repeat - 1) % arms.length] });
    }
  }
  if (blocks.length !== 18 || !isDeepStrictEqual(revisions, spec.revisions) ||
      !isDeepStrictEqual(setups.small, setups.compact)) throw new Error('Unexpected revision or setup.');
  return { items, plan, planSha256: sha256(raw), blocks, tools, models: setups, guide, revisions };
}

function check(study, b, row, i) {
  const { agent, repeat, arm } = b;
  const { toolsHash, developerParts } = study.tools[agent];
  const { call } = row;
  if (row.id !== b.schedule[i].id || row.repeat !== repeat || typeof row.answer !== 'string' ||
      !isDeepStrictEqual(row.runtime, study.models[arm]) || call.guide !== study.guide || call.topic !== null ||
      call.tools !== toolsHash || (call.developerParts ?? 0) !== developerParts ||
      row.stable !== stable(b) || call.compact !== shortened(b)) {
    throw new Error('Mismatched trial or changed client.');
  }
  if (!['verified', 'client', 'metered-exit', 'unknown-exit'].includes(row.status) ||
      (['verified', 'metered-exit'].includes(row.status) && agent !== 'codex') ||
      (row.status.endsWith('exit') && (!i || row.answer !== ''))) throw new Error('Invalid call status.');
  if (row.status === 'unknown-exit') {
    if (['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'].some(k => k in row)) {
      throw new Error('Unmetered request cannot have a price.');
    }
  } else validateUsage(agent, row, !i, shortened(b));
}

export async function readBlock(study, b) {
  const [header, ...rows] = (await readText(path(b))).trimEnd().split('\n').map(line => JSON.parse(line));
  if (!isDeepStrictEqual(header, expectedHeader(study, b)) ||
      !isDeepStrictEqual(rows.pop(), { complete: study.planSha256 }) || rows.length !== b.schedule.length) {
    throw new Error('Incomplete block. Preserve all calls and account for the interruption.');
  }
  rows.forEach((row, i) => check(study, b, row, i));
  const [warmup, ...trials] = rows;
  return { warmup, trials };
}

async function collect(study) {
  await mkdir(local, { recursive: true });
  await withProject(async cwd => {
    for (const b of study.blocks) {
      try {
        await readBlock(study, b);
        continue;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await runBlock(study, b, cwd, async ask => {
        const file = path(b);
        await writeFile(file, JSON.stringify(expectedHeader(study, b)) + '\n', { flag: 'wx', mode: 0o600 });
        for (const [i, { id, request }] of b.schedule.entries()) {
          const row = { id, repeat: b.repeat, ...await ask(request) };
          await appendFile(file, JSON.stringify(row) + '\n');
          check(study, b, row, i);
          console.log(b.agent, b.arm, b.repeat, i, row.status, row.input, row.cacheRead, row.output);
        }
        await appendFile(file, JSON.stringify({ complete: study.planSha256 }) + '\n');
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  if (process.argv[2] === 'collect') await collect(study);
  else if (['mock', 'probe'].includes(process.argv[2])) await probe(study, process.argv[2] === 'mock');
  else if (process.argv[2] === 'audit') console.log(study.planSha256, study.items.length, 'unique requests',
    study.items.flatMap(t => t.tests ?? []).length, 'code checks', study.blocks.length, 'blocks');
  else throw new Error('Use audit, mock, probe or collect.');
}
