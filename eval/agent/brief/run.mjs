import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { standaloneTopic as briefTopic } from '../../../profiles/standalone.mjs';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { protocol as original, expectedHeader } from '../prefix/run.mjs';
import { withProject } from '../prefix/probe.mjs';
import { blockRun, usage } from './client.mjs';

export const source = path => readText(new URL(path, import.meta.url));
const file = ({ agent, arm, repeat }) => join(local, 'brief-' + agent + '-' + arm + '-' + repeat + '.jsonl');

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  const prior = await original();
  for (const [name, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed input ' + name);
  }
  const sets = ['code.json', 'exact.json', 'writing.json'];
  const items = (await Promise.all(sets.map(async name => JSON.parse(await source(name))))).flat();
  const panel = JSON.parse(await source('../../../test/fixtures/standalone-intent.json'));
  const plan = { ...prior.plan, tasksPerWorkload: 8, suiteSha256: sha256(JSON.stringify(items)) };
  const all = [...items, ...panel];
  if (items.length !== 32 || panel.length !== 72 || panel.filter(t => t.workload === null).length !== 40 ||
      new Set(all.map(t => t.request)).size !== all.length || all.some(t => !t.request.trim() ||
        t.request === plan.warmup || prior.items.some(p => p.request === t.request))) throw new Error('Invalid suite.');
  const groups = plan.workloads.map(w => items.filter(t => t.workload === w));
  const intent = {};
  for (const [i, workload] of plan.workloads.entries()) {
    const tasks = groups[i];
    const eligible = panel.filter(t => t.workload === workload);
    if (eligible.length !== 8 || tasks.length !== 8 ||
        tasks.some((t, n) => t.id !== 'brief-' + workload + '-0' + (n + 1) ||
          (workload === 'code' ? !(t.tests?.length >= 8) :
            workload === 'writing' ? t.rubric?.length !== 4 :
              workload === 'classification' ? typeof t.expected !== 'string' :
                !t.expected || typeof t.expected !== 'object' || Array.isArray(t.expected)))) throw new Error('Invalid tasks.');
    const picked = t => briefTopic(t.request) === workload;
    intent[workload] = {
      eligible: eligible.length, recognized: eligible.filter(picked).length,
      other: panel.length - eligible.length, falseSelections: panel.filter(t => t.workload !== workload && picked(t)).length,
      selected: tasks.filter(picked).length, wrong: items.filter(t => t.workload !== workload && picked(t)).length,
    };
  }
  const blocks = prior.blocks.map(({ agent, arm, repeat }) => {
    const schedule = [{ id: 'warmup', request: plan.warmup }];
    for (let i = 0; i < plan.tasksPerWorkload; i++) {
      for (let w = 0; w < groups.length; w++) {
        const { id, request } = groups[(w + repeat - 1) % groups.length][(i + repeat - 1) % plan.tasksPerWorkload];
        schedule.push({ id, request });
      }
    }
    return { agent, arm, repeat, schedule };
  });
  return { ...prior, plan, items, blocks, intent, planSha256: sha256(raw) };
}

export function selected(block, index) {
  return block.arm === 'optimized' ? briefTopic(block.schedule[index].request) : null;
}

function check(study, block, row, i) {
  const { agent, repeat } = block;
  const { toolsHash, developerParts } = study.tools[agent];
  if (row.id !== block.schedule[i].id || row.repeat !== repeat || row.topic !== selected(block, i) ||
      !isDeepStrictEqual(row.runtime, study.plan.runtime) || row.call.guide !== study.guide ||
      row.call.tools !== toolsHash || row.call.topic !== null || (row.call.developerParts ?? 0) !== developerParts ||
      typeof row.answer !== 'string') throw new Error('Unexpected role or trial.');
  usage(agent, row, !i, row.topic);
}

export async function readBlock(study, block) {
  const [header, ...rows] = (await readText(file(block))).trimEnd().split('\n').map(line => JSON.parse(line));
  if (!isDeepStrictEqual(header, expectedHeader(study, block)) ||
      !isDeepStrictEqual(rows.pop(), { complete: study.planSha256 }) || rows.length !== block.schedule.length) {
    throw new Error('Incomplete block. Preserve and account for interrupted calls.');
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
        continue;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await blockRun(study, block, cwd, async ask => {
        const path = file(block);
        await writeFile(path, JSON.stringify(expectedHeader(study, block)) + '\n', { flag: 'wx', mode: 0o600 });
        for (const [i, { id, request }] of block.schedule.entries()) {
          const row = { id, repeat, ...await ask(request) };
          await appendFile(path, JSON.stringify(row) + '\n');
          check(study, block, row, i);
          console.log(agent, arm, repeat, i, row.topic, row.input, row.cacheRead, row.output);
        }
        await appendFile(path, JSON.stringify({ complete: study.planSha256 }) + '\n');
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  if (process.argv[2] === 'collect') await collect(study);
  else if (process.argv[2] === 'audit') console.log(study.intent);
  else throw new Error('Choose audit or collect.');
}
