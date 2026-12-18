import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { assess } from '../report.mjs';
import { withProject } from '../prefix/probe.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { checkUsage, usage, source, readBlock as original, protocol } from './run.mjs';
import { role, runBlock } from './client.mjs';

const path = b => join(local, ['retry-supplement', b.agent, b.arm, b.repeat].join('-') + '.jsonl');

export async function supplement() {
  const study = await protocol();
  const raw = await source('supplement.json');
  const plan = JSON.parse(raw);
  if (study.planSha256 !== plan.original || sha256(await source('repeat.mjs')) !== plan.runner ||
      !equal(study.blocks.slice(8).map(b => [b.agent, b.arm, b.repeat]), plan.order)) {
    throw new Error('Changed protocol or supplemental order.');
  }
  return { ...study, blocks: study.blocks.slice(8), planSha256: sha256(raw) };
}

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
  const extra = await supplement();
  if (process.argv[2] === 'collect') {
    for (const b of study.blocks.slice(0, 8)) await original(study, b);
    await collect(extra);
  } else if (process.argv[2] === 'audit') console.log(extra.planSha256, extra.blocks.length, 'supplemental blocks');
  else throw new Error('Use audit or collect.');
}
