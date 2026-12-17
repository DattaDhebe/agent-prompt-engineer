import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { assess } from '../report.mjs';
import { withProject } from '../prefix/probe.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { protocol as prior } from '../lean/run.mjs';
import { role, runBlock, mock } from './client.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';

export const source = name => readText(new URL(name, import.meta.url));
const path = b => join(local, ['retry', b.agent, b.arm, b.repeat].join('-') + '.jsonl');
export const units = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];

export async function protocol() {
  const raw = await source('plan.json');
  for (const [name, hash] of Object.entries(JSON.parse(raw).sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed study input ' + name);
  }
  const previous = await prior();
  const { guide, models, tools } = previous;
  const files = ['code.json', 'exact.json', 'writing.json'];
  const cases = async folder => (await Promise.all(files.map(async f =>
    JSON.parse(await source(folder + f))))).flat();
  const items = await cases('');
  const plan = { ...previous.plan, suiteSha256: sha256(JSON.stringify(items)) };
  const old = new Set([...previous.items, ...await cases('../general/'), ...await cases('../dispatch/')]
    .map(t => t.request));
  const groups = plan.workloads.map(w => items.filter(t => t.workload === w));
  if (items.length !== 24 || new Set(items.map(t => t.request)).size !== 24 ||
      groups.some((group, i) => group.length !== 6 || group.some((t, j) =>
        t.id !== 'retry-' + plan.workloads[i] + '-0' + (j + 1) || !t.request.trim() ||
        t.request.trim() !== t.request || /[\r\n]/.test(t.request) || old.has(t.request) ||
        t.request === plan.warmup || (i === 0 ? !(t.tests?.length >= 10) : i === 3 ?
          t.rubric?.length !== 4 : i === 1 ? !t.expected || typeof t.expected !== 'object' ||
          Array.isArray(t.expected) : !t.expected?.trim())))) throw new Error('Invalid retry suite.');
  const blocks = [];
  for (let r = 0; r < plan.repeats; r++) {
    const schedule = [];
    for (let i = 0; i < 24; i++) {
      const { id, request } = groups[(i + r) % 4][(Math.floor(i / 4) + r) % 6];
      schedule.push({ id, request });
    }
    for (const agent of r % 2 ? ['claude', 'codex'] : ['codex', 'claude']) {
      const arms = ['baseline', 'optimized'];
      if ((agent === 'claude') !== !!(r % 2)) arms.reverse();
      for (const arm of arms) blocks.push({ agent, arm, repeat: r + 1, schedule });
    }
  }
  return { items, plan, planSha256: sha256(raw), blocks, tools, models, guide };
}

export function checkUsage(agent, row, step, compact) {
  const exit = row.status.endsWith('exit');
  if (!['client', 'verified', 'metered-exit', 'unknown-exit'].includes(row.status) ||
      (agent !== 'codex' && ['verified', 'metered-exit'].includes(row.status)) || (!step && exit)) {
    throw new Error('Invalid client status.');
  }
  if (row.status === 'unknown-exit') {
    if (units.some(k => row[k] !== null)) throw new Error('Unexpected price for missing usage.');
    return;
  }
  // Repeating an identical prompt may have a full prefix hit. Zero fresh
  // tokens never excuses missing total input or a non-cold warmup.
  const input = row.input + row.cacheRead;
  const threshold = agent === 'codex' ? (compact ? 1000 : 4096) : (compact ? 300 : 1000);
  if (units.some(k => !Number.isSafeInteger(row[k]) || row[k] < 0) || !row.output ||
      input < threshold || input + row.output >= codexContext || row.extraCost || row.cacheWrite ||
      (!step && row.cacheRead !== 0)) throw new Error('Invalid usage.');
}

export const usage = row => Object.fromEntries(units.map(k => [k, row[k] ?? null]));

function check(study, b, row, id, attempt) {
  const { agent, arm } = b;
  const { toolsHash, developerParts } = study.tools[agent];
  const { call } = row;
  const compact = role(arm, attempt) === 'compact';
  if (row.id !== id || row.attempt !== attempt || typeof row.answer !== 'string' ||
      !equal(row.runtime, study.models.small) || call.guide !== study.guide || call.topic !== null ||
      call.tools !== toolsHash || (call.developerParts ?? 0) !== developerParts ||
      call.compact !== compact || (row.status.endsWith('exit') && row.answer !== '')) {
    throw new Error('Unexpected role, client or request.');
  }
  checkUsage(agent, { ...usage(row), status: row.status }, attempt, compact);
}

export async function readBlock(study, b) {
  const [header, warmup, ...trials] = (await readText(path(b))).trimEnd().split('\n').map(s => JSON.parse(s));
  if (!equal(header, expectedHeader(study, b)) || !equal(trials.pop(), { complete: study.planSha256 })) {
    throw new Error('Incomplete retry block. Preserve the interruption.');
  }
  check(study, b, warmup, 'warmup', 0);
  let i = 0;
  for (const { id } of b.schedule) {
    let n = 0;
    while (trials[i]?.id === id) check(study, b, trials[i++], id, ++n);
    if (!n) throw new Error('Missing task.');
  }
  if (i !== trials.length) throw new Error('Unexpected trials.');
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
        const trial = async (id, request, attempt) => {
          const row = { id, attempt, ...await ask(request, attempt) };
          await appendFile(file, JSON.stringify(row) + '\n');
          check(study, b, row, id, attempt);
          console.log(b.agent, b.arm, b.repeat, id, attempt, row.status, row.input, row.cacheRead, row.output);
          return row;
        };
        await trial('warmup', study.plan.warmup, 0);
        for (const { id, request } of b.schedule) {
          const item = study.items.find(t => t.id === id);
          for (let attempt = 1; attempt <= 3; attempt++) {
            const row = await trial(id, request, attempt);
            // No answer or grader feedback enters the next client. Writing
            // receives three samples for later blinded grading in both arms.
            if (item.workload !== 'writing' && (await assess(item, row.answer)).success) break;
          }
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
  else if (process.argv[2] === 'audit') console.log(study.planSha256, study.items.length, 'tasks',
    study.items.flatMap(t => t.tests ?? []).length, 'repair checks', study.blocks.length, 'blocks');
  else throw new Error('Use audit, mock or collect.');
}
