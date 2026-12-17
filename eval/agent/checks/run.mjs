import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { withProject } from '../prefix/probe.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { protocol as previous } from '../common/run.mjs';
import { validateUsage } from '../common/client.mjs';
import { runBlock } from './client.mjs';
import { select } from './select.mjs';
import { panel, training } from './train.mjs';

export const source = name => readText(new URL(name, import.meta.url));
const path = b => join(local, ['checks', b.agent, b.arm, b.repeat].join('-') + '.jsonl');

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  for (const [name, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed study input ' + name);
  }
  const prior = await previous();
  const files = ['code.json', 'exact.json', 'writing.json'];
  const items = (await Promise.all(files.map(async f => JSON.parse(await source(f))))).flat();
  const plan = { ...prior.plan, tasksPerWorkload: 6, suiteSha256: sha256(JSON.stringify(items)) };
  const other = [...(await training()).flat(), ...await panel('constraint-panel'),
    ...JSON.parse(await source('../solo/tasks.json')), ...JSON.parse(await source('../brief/code.json')),
    ...JSON.parse(await source('../brief/writing.json')), ...JSON.parse(await source('../brief/exact.json'))];
  const existing = new Set([...prior.items, ...other].map(t => t.request));
  const groups = plan.workloads.map(w => items.filter(t => t.workload === w));
  if (items.length !== 24 || new Set(items.map(t => t.request)).size !== 24 ||
      groups.some((group, index) => group.length !== 6 || group.some((t, i) =>
        t.id !== 'checks-' + plan.workloads[index] + '-0' + (i + 1) ||
        !t.request.trim() || t.request.trim() !== t.request || t.request === plan.warmup || existing.has(t.request) ||
        (index === 0 ? !(t.tests?.length >= 8) : index === 3 ? t.rubric?.length !== 4 :
          index === 1 ? !t.expected || typeof t.expected !== 'object' || Array.isArray(t.expected) :
            typeof t.expected !== 'string' || !t.expected.trim())))) throw new Error('Invalid independent suite.');
  const blocks = prior.blocks.map(({ agent, arm, repeat }) => {
    const schedule = [{ id: 'warmup', request: plan.warmup }];
    for (let i = 0; i < plan.tasksPerWorkload; i++) {
      for (let j = 0; j < groups.length; j++) {
        const group = groups[(j + repeat - 1) % groups.length];
        const { id, request } = group[(i + repeat - 1) % group.length];
        schedule.push({ id, request });
      }
    }
    return { agent, arm, repeat, schedule };
  });
  const { choose, original, learned, enabled } = await select();
  if (choose(plan.warmup) || !enabled.length) throw new Error('No usable checks or warmup changed.');
  const choices = Object.fromEntries(items.map(t => [t.id, choose(t.request)]));
  const wrong = items.filter(t => choices[t.id] && choices[t.id] !== t.workload).length;
  const counts = Object.fromEntries(plan.workloads.map(id => [id, items.filter(t => choices[t.id] === id).length]));
  if (!Object.values(counts).some(Boolean)) throw new Error('No selected tasks.');
  return { choose, choices, audit: { original, learned, enabled, counts, wrong }, plan, planSha256: sha256(raw), tools: prior.tools, guide: prior.guide, items, blocks };
}

function check(study, b, row, i) {
  const { agent, repeat, arm } = b;
  const { toolsHash, developerParts } = study.tools[agent];
  const { call } = row;
  if (row.id !== b.schedule[i].id || row.repeat !== repeat || typeof row.answer !== 'string' ||
      !isDeepStrictEqual(row.runtime, study.plan.runtime) || call.guide !== study.guide || call.topic !== null ||
      call.tools !== toolsHash || (call.developerParts ?? 0) !== developerParts ||
      row.check !== (arm === 'optimized' ? study.choose(b.schedule[i].request) : null) ||
      row.fixedPath !== (arm === 'optimized' && agent === 'codex') ||
      call.compact !== (arm === 'optimized')) throw new Error('Mismatched trial or changed client.');
  validateUsage(agent, row, !i, call.compact);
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
          console.log(b.agent, b.arm, b.repeat, i, row.input, row.cacheRead, row.output);
        }
        await appendFile(file, JSON.stringify({ complete: study.planSha256 }) + '\n');
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  if (process.argv[2] === 'collect') await collect(study);
  else if (process.argv[2] === 'audit') console.log(study.planSha256, study.audit, study.items.length, 'unique requests',
    study.items.flatMap(t => t.tests ?? []).length, 'code checks', study.blocks.length, 'blocks');
  else throw new Error('Use audit or collect.');
}
