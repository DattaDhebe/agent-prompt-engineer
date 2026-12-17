import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { withProject, withBlock } from '../prefix/probe.mjs';
import { attribution, expectedHeader, protocol as previous } from '../prefix/run.mjs';
import { record, verify } from '../prefix/report.mjs';
import { validateUsage } from '../delivery/run.mjs';

const source = path => readText(new URL(path, import.meta.url));
const file = ({ agent, arm, repeat }) => join(local, 'recheck-' + agent + '-' + arm + '-' + repeat + '.jsonl');

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  const prior = await previous();
  for (const [path, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(path)) !== hash) throw new Error('Changed input ' + path);
  }
  const items = JSON.parse(await source('tasks.json'));
  const known = new Set(prior.items.map(t => t.request));
  if (prior.planSha256 !== spec.prior || items.length !== 16 ||
      new Set(items.map(t => t.request)).size !== items.length || items.some((t, i) =>
        t.workload !== 'extraction' || !t.request?.trim() || known.has(t.request) || t.request === prior.plan.warmup ||
        t.id !== 'recheck-' + String(i + 1).padStart(2, '0') || !t.expected || Array.isArray(t.expected) ||
        typeof t.expected !== 'object' || !Object.keys(t.expected).length)) throw new Error('Unexpected replication set.');
  const plan = { ...prior.plan, tasksPerWorkload: items.length, workloads: ['extraction'],
    suiteSha256: spec.sources['tasks.json'] };
  const blocks = prior.blocks.map(({ agent, arm, repeat }) => {
    const schedule = [{ id: 'warmup', request: plan.warmup }];
    for (let i = 0; i < items.length; i++) {
      const { id, request } = items[(i + repeat - 1) % items.length];
      schedule.push({ id, request });
    }
    return { agent, arm, repeat, schedule };
  });
  return { ...prior, plan, items, blocks, planSha256: sha256(raw) };
}

function check(study, block, row, index) {
  const { agent, repeat } = block;
  const { toolsHash, developerParts } = study.tools[agent];
  if (row.id !== block.schedule[index].id || row.repeat !== repeat || row.attribution !== attribution(block) ||
      !isDeepStrictEqual(row.runtime, study.plan.runtime) || row.call.guide !== study.guide ||
      row.call.tools !== toolsHash || row.call.topic !== null || (row.call.developerParts ?? 0) !== developerParts ||
      typeof row.answer !== 'string') throw new Error('Unexpected client or trial.');
  validateUsage(agent, row, !index);
}

async function readRun(study, block) {
  const [header, ...rows] = (await readText(file(block))).trimEnd().split('\n').map(line => JSON.parse(line));
  if (!isDeepStrictEqual(header, expectedHeader(study, block)) ||
      !isDeepStrictEqual(rows.pop(), { complete: study.planSha256 }) || rows.length !== block.schedule.length) {
    throw new Error('Incomplete block. Preserve and account for all interrupted attempts.');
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
        await readRun(study, block);
        continue;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await withBlock(agent, arm, cwd, async ask => {
        const path = file(block);
        await writeFile(path, JSON.stringify(expectedHeader(study, block)) + '\n', { flag: 'wx', mode: 0o600 });
        for (const [i, { id, request }] of block.schedule.entries()) {
          const row = { id, repeat, ...await ask(request) };
          await appendFile(path, JSON.stringify(row) + '\n');
          check(study, block, row, i);
          console.log(agent, arm, repeat, i, row.input, row.cacheRead, row.output);
        }
        await appendFile(path, JSON.stringify({ complete: study.planSha256 }) + '\n');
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
  if (action === 'collect') return collect(study);
  if (action === 'audit') return console.log(study.blocks.length, 'blocks of', study.items.length, 'new tasks');
  if (action !== 'score') throw new Error('Use audit, collect, score or verify.');
  const runs = await Promise.all(study.blocks.map(b => readRun(study, b)));
  const data = await record(study, runs, []);
  const report = verify(study, data);
  await writeFile(join(local, 'recheck-results.local.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  for (const [agent, { extraction: r }] of Object.entries(report.both.observed)) {
    console.log(agent, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
