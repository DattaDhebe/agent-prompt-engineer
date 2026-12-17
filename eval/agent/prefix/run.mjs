import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { controls, defaultGuide, source, withBlock, withProject } from './probe.mjs';

export const file = ({ agent, arm, repeat }) => join(local, 'prefix-' + agent + '-' + arm + '-' + repeat + '.jsonl');

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  for (const [path, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(path)) !== hash) throw new Error('Changed input ' + path);
  }
  const plan = { ...await controls(), tasksPerWorkload: spec.tasksPerWorkload, suiteSha256: spec.sources['tasks.json'] };
  const items = JSON.parse(await source('tasks.json'));
  const groups = plan.workloads.map(w => items.filter(t => t.workload === w));
  if (groups.some(g => g.length !== 5) || items.length !== 20 || plan.tasksPerWorkload !== 5 ||
      new Set(items.map(t => t.id)).size !== items.length || new Set(items.map(t => t.request)).size !== items.length ||
      items.some(t => !t.id || t.id === 'warmup' || !t.request.trim() || t.request === plan.warmup)) {
    throw new Error('Expected 20 independent tasks.');
  }
  const blocks = [];
  for (let k = 0; k < plan.repeats; k++) {
    const schedule = [{ id: 'warmup', request: plan.warmup }];
    for (let i = 0; i < plan.tasksPerWorkload; i++) {
      for (let w = 0; w < groups.length; w++) {
        const { id, request } = groups[(w + k) % groups.length][(i + k) % plan.tasksPerWorkload];
        schedule.push({ id, request });
      }
    }
    for (const agent of k % 2 ? ['claude', 'codex'] : ['codex', 'claude']) {
      const arms = ['baseline', 'optimized'];
      if ((agent === 'claude') !== Boolean(k % 2)) arms.reverse();
      for (const arm of arms) blocks.push({ agent, arm, repeat: k + 1, schedule });
    }
  }
  const tools = JSON.parse(await source('../automatic/results.json')).agents;
  return { plan, items, blocks, guide: sha256((await defaultGuide()).trimEnd()), tools, planSha256: sha256(raw) };
}

export function expectedHeader(study, block) {
  const { agent, arm, repeat } = block;
  return { agent, arm, repeat, version: study.plan.agents[agent], planSha256: study.planSha256 };
}

export function attribution({ agent, arm }) {
  return agent === 'claude' ? arm === 'baseline' : null;
}

function check(study, block, row, i) {
  const { agent } = block;
  const reference = study.tools[agent];
  if (row.id !== block.schedule[i].id || row.repeat !== block.repeat || row.attribution !== attribution(block) ||
      !isDeepStrictEqual(row.runtime, study.plan.runtime) || row.call.guide !== study.guide ||
      row.call.tools !== reference.toolsHash || row.call.topic !== null ||
      (row.call.developerParts ?? 0) !== reference.developerParts || typeof row.answer !== 'string') {
    throw new Error('Mismatched trial.');
  }
  validateUsage(agent, row, !i);
}

export async function readBlock(study, block) {
  const [header, ...rows] = (await readText(file(block))).trimEnd().split('\n').map(line => JSON.parse(line));
  if (!isDeepStrictEqual(header, expectedHeader(study, block)) ||
      !isDeepStrictEqual(rows.pop(), { complete: study.planSha256 }) || rows.length !== block.schedule.length) {
    throw new Error('Incomplete block. Account for any interrupted calls before restarting.');
  }
  rows.forEach((row, i) => check(study, block, row, i));
  const [warmup, ...trials] = rows;
  return { warmup, trials };
}

async function collect(study) {
  await mkdir(local, { recursive: true });
  await withProject(async cwd => {
    for (const block of study.blocks) {
      const { agent, arm, repeat } = block;
      try {
        await readBlock(study, block);
        console.log('Verified completed block', agent, arm, repeat);
        continue;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await withBlock(agent, arm, cwd, async ask => {
        const path = file(block);
        await writeFile(path, JSON.stringify(expectedHeader(study, block)) + '\n', { flag: 'wx', mode: 0o600 });
        for (const [index, { id, request }] of block.schedule.entries()) {
          const row = { id, repeat, ...await ask(request) };
          await appendFile(path, JSON.stringify(row) + '\n');
          check(study, block, row, index);
          console.log(agent, arm, repeat, index, row.input, row.cacheRead, row.output);
        }
        await appendFile(path, JSON.stringify({ complete: study.planSha256 }) + '\n');
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  if (process.argv[2] === 'collect') await collect(study);
  else console.log('Blocks', study.blocks.length, 'unique tasks per block', study.items.length);
}
