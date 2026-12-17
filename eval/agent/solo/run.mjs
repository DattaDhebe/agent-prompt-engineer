import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readText, sha256 } from '../../run.mjs';
import { standaloneTopic } from '../../../profiles/standalone.mjs';
import { local } from '../collect.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { withProject } from '../prefix/probe.mjs';
import { record } from '../prefix/report.mjs';
import { blockRun, usage } from '../brief/client.mjs';
import { protocol as mixed, selected } from '../brief/run.mjs';
import { verify } from '../brief/report.mjs';

const source = path => readText(new URL(path, import.meta.url));
const path = block => join(local, 'solo-' + block.arm + '-' + block.repeat + '.jsonl');
const agent = 'codex';

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  for (const [name, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed study input ' + name);
  }
  const prior = await mixed();
  const initial = verify(prior, JSON.parse(await source('../brief/results.json')));
  if (!Object.values(initial.results).every(view => view[agent].code.meetsTarget)) throw new Error('Original check failed.');
  const panel = JSON.parse(await source('../../../test/fixtures/solo-intent.json'));
  const items = JSON.parse(await source('tasks.json'));
  const all = [...items, ...panel];
  if (items.length !== 12 || items.some((t, i) => t.workload !== 'code' || !Array.isArray(t.tests) ||
      t.tests.length < 8 || t.id !== 'solo-' + String(i + 1).padStart(2, '0')) ||
      all.some(t => !t.request?.trim() || prior.items.some(u => u.request === t.request) ||
        t.request === prior.plan.warmup) || new Set(all.map(t => t.request)).size !== all.length ||
      panel.length !== 45 || panel.filter(t => t.eligible === true).length !== 15 ||
      panel.filter(t => t.eligible === false).length !== 30) throw new Error('Invalid independent cases.');
  const picksCode = t => standaloneTopic(t.request) === 'code';
  const wrong = items.filter(t => ![null, 'code'].includes(standaloneTopic(t.request))).length;
  // The pinned runner supports all four roles. Refuse to measure a different
  // role even once in this single-workload test.
  if (wrong) throw new Error('A different role would activate.');
  const intent = { code: { eligible: 15, recognized: panel.filter(t => t.eligible && picksCode(t)).length,
    other: 30, falseSelections: panel.filter(t => !t.eligible && picksCode(t)).length,
    selected: items.filter(picksCode).length, wrong } };
  const plan = { ...prior.plan, workloads: ['code'], tasksPerWorkload: items.length,
    agents: { codex: prior.plan.agents.codex }, suiteSha256: spec.sources['tasks.json'] };
  const blocks = prior.blocks.filter(b => b.agent === agent).map(({ arm, repeat }) => {
    const schedule = [{ id: 'warmup', request: plan.warmup }];
    for (let i = 0; i < items.length; i++) {
      const { id, request } = items[(i + repeat - 1) % items.length];
      schedule.push({ id, request });
    }
    return { agent, arm, repeat, schedule };
  });
  return { ...prior, plan, planSha256: sha256(raw), blocks, items, intent };
}

function check(study, block, row, index) {
  const { toolsHash, developerParts } = study.tools[agent];
  if (row.id !== block.schedule[index].id || row.repeat !== block.repeat || row.topic !== selected(block, index) ||
      !isDeepStrictEqual(row.runtime, study.plan.runtime) || row.call.guide !== study.guide ||
      row.call.tools !== toolsHash || row.call.topic !== null || row.call.developerParts !== developerParts ||
      typeof row.answer !== 'string') throw new Error('Mismatched role, client or trial.');
  usage(agent, row, index === 0, row.topic);
}

async function readBlock(study, block) {
  const [head, ...rows] = (await readText(path(block))).trimEnd().split('\n').map(line => JSON.parse(line));
  if (!isDeepStrictEqual(head, expectedHeader(study, block)) ||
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
      try {
        await readBlock(study, block);
        continue;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await blockRun(study, block, cwd, async ask => {
        const file = path(block);
        await writeFile(file, JSON.stringify(expectedHeader(study, block)) + '\n', { flag: 'wx', mode: 0o600 });
        for (const [i, { id, request }] of block.schedule.entries()) {
          const row = { id, repeat: block.repeat, ...await ask(request) };
          await appendFile(file, JSON.stringify(row) + '\n');
          check(study, block, row, i);
          console.log(block.arm, block.repeat, i, row.topic, row.input, row.cacheRead, row.output);
        }
        await appendFile(file, JSON.stringify({ complete: study.planSha256 }) + '\n');
      });
    }
  });
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

async function main(action) {
  if (action === 'verify') return console.log(JSON.stringify(await published(), null, 2));
  const study = await protocol();
  if (action === 'audit') return console.log(study.intent);
  if (action === 'collect') return collect(study);
  if (action !== 'score') throw new Error('Use audit, collect, score or verify.');
  const runs = await Promise.all(study.blocks.map(b => readBlock(study, b)));
  const data = await record(study, runs, []);
  for (const [i, b] of data.blocks.entries()) {
    delete b.attribution;
    for (const [j, t] of b.trials.entries()) t.topic = runs[i].trials[j].topic;
  }
  const { results } = verify(study, data);
  await writeFile(join(local, 'solo-results.local.json'), JSON.stringify(data, null, 2) + '\n',
    { flag: 'wx', mode: 0o600 });
  for (const [mode, view] of Object.entries(results)) {
    const r = view.codex.code;
    console.log(mode, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
