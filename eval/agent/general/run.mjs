import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { withProject } from '../prefix/probe.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { protocol as previous } from '../dispatch/run.mjs';
import { validateUsage } from '../common/client.mjs';
import { runBlock, mock, selection } from '../dispatch/client.mjs';
import { screen } from './screen.mjs';

export const source = name => readText(new URL(name, import.meta.url));
const path = b => join(local, ['general', b.agent, b.arm, b.repeat].join('-') + '.jsonl');

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  for (const [name, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed study input ' + name);
  }
  const prior = await previous();
  const files = ['code.json', 'exact.json', 'writing.json'];
  const items = (await Promise.all(files.map(async f => JSON.parse(await source(f))))).flat();
  const { models } = prior;
  const plan = { ...prior.plan, suiteSha256: sha256(JSON.stringify(items)) };
  const { choose, audit, examples } = await screen();
  const suites = ['confirm', 'route', 'checks', 'common', 'brief'];
  const other = (await Promise.all(suites.flatMap(id => files.map(async name =>
    JSON.parse(await source('../' + id + '/' + name)))))).flat();
  const existing = new Set([...prior.items, ...other, ...examples, ...JSON.parse(await source('../solo/tasks.json'))].map(t => t.request));
  const groups = plan.workloads.map(w => items.filter(t => t.workload === w));
  if (items.length !== 32 || new Set(items.map(t => t.request)).size !== 32 ||
      groups.some((group, index) => group.length !== 8 || group.some((t, i) =>
        t.id !== 'general-' + plan.workloads[index] + '-0' + (i + 1) ||
        !t.request.trim() || t.request.trim() !== t.request || t.request === plan.warmup || existing.has(t.request) ||
        (index === 0 ? !(t.tests?.length >= 8) : index === 3 ? t.rubric?.length !== 4 :
          index === 1 ? !t.expected || typeof t.expected !== 'object' || Array.isArray(t.expected) :
            typeof t.expected !== 'string' || !t.expected.trim())))) throw new Error('Invalid independent suite.');
  // Replay the earlier balanced schedule with new cases of the same type.
  if (choose(plan.warmup)) throw new Error('Unexpected warmup change.');
  const byID = new Map(items.map(t => [t.id, t]));
  const blocks = prior.blocks.map(({ schedule, ...block }) => ({
    ...block,
    schedule: schedule.map(({ id, request }, i) => {
      if (!i) return { id, request };
      const item = byID.get(id.replace(/^dispatch-/, 'general-'));
      return { id: item.id, request: item.request };
    }),
  }));
  const selected = items.map(t => ({ ...t, pick: choose(t.request) }));
  audit.selected = Object.fromEntries(plan.workloads.map(w => [w, selected.filter(t => t.workload === w && t.pick === w).length]));
  audit.wrong = selected.filter(t => t.pick && t.pick !== t.workload).length;
  return { choose, audit, models, plan, planSha256: sha256(raw), tools: prior.tools, guide: prior.guide, items, blocks };
}

function check(study, b, row, i) {
  const { agent, repeat, arm } = b;
  const { toolsHash, developerParts } = study.tools[agent];
  const { call } = row;
  const topic = selection(study, b, b.schedule[i].request);
  if (row.id !== b.schedule[i].id || row.repeat !== repeat || typeof row.answer !== 'string' ||
      !isDeepStrictEqual(row.runtime, study.models[arm]) || call.guide !== study.guide || call.topic !== null ||
      call.tools !== toolsHash || (call.developerParts ?? 0) !== developerParts ||
      row.extraCost !== 0 || row.topic !== topic || row.stable !== (agent === 'codex' && !!topic) ||
      call.compact !== !!topic) {
    throw new Error('Mismatched trial or changed client.');
  }
  validateUsage(agent, row, !i, !!topic);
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

// Gate before starting either client, opening a local model or creating
// trial files. A fully disabled selector can only re-run the baseline.
export function preflight(study) {
  if (!study.audit.enabled.length || !Object.values(study.audit.selected).some(Boolean)) {
    throw new Error('No eligible task changes. Keep standard instructions and skip inference.');
  }
}

async function collect(study) {
  preflight(study);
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
  else if (process.argv[2] === 'mock') await mock(study);
  else if (process.argv[2] === 'audit') console.log(study.planSha256, study.audit, study.items.length, 'unique requests',
    study.items.flatMap(t => t.tests ?? []).length, 'code checks', study.blocks.length, 'blocks');
  else throw new Error('Use audit, mock or collect.');
}
