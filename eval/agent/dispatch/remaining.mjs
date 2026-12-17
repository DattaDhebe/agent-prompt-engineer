import { appendFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { withProject } from '../prefix/probe.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { validateUsage } from '../common/client.mjs';
import { runBlock, selection } from './client.mjs';
import { protocol, readBlock } from './run.mjs';

const name = b => ['dispatch', b.agent, b.arm, b.repeat].join('-') + '.jsonl';
const path = b => join(local, name(b));

// Apply the frozen row checks even when a complete block is unavailable.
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

// Never retry a task or reconstruct the interrupted cache.
export async function originalPartial(study, stop = {
  agent: 'codex', arm: 'compact', repeat: 2, completed: 8, id: 'dispatch-extraction-04',
}) {
  const b = study.blocks.find(b => b.agent === stop.agent && b.arm === stop.arm && b.repeat === stop.repeat);
  if (!b || b.schedule[stop.completed + 1]?.id !== stop.id) throw new Error('Unexpected interruption boundary.');
  const [header, ...rows] = (await readText(path(b))).trimEnd().split('\n').map(line => JSON.parse(line));
  if (rows.length !== stop.completed + 1 || !isDeepStrictEqual(header, expectedHeader(study, b))) {
    throw new Error('Unexpected interruption boundary.');
  }
  rows.forEach((row, i) => check(study, b, row, i));
  const [warmup, ...trials] = rows;
  return { warmup, trials };
}

async function remaining() {
  const study = await protocol();
  const existing = (await readdir(local)).filter(f => /^dispatch-.*\.jsonl$/.test(f)).sort();
  if (!isDeepStrictEqual(existing, study.blocks.slice(0, 7).map(name).sort())) {
    throw new Error('Expected only the seven original blocks. Never replace an attempt.');
  }
  for (const b of study.blocks.slice(0, 6)) await readBlock(study, b);
  await originalPartial(study);
  await withProject(async cwd => {
    for (const b of study.blocks.slice(7)) {
      await runBlock(study, b, cwd, async ask => {
        const file = path(b);
        await writeFile(file, JSON.stringify(expectedHeader(study, b)) + '\n', { flag: 'wx', mode: 0o600 });
        for (const [i, { id, request }] of b.schedule.entries()) {
          let response;
          try {
            response = await ask(request);
          } catch (error) {
            // Preserve any additional interrupted trial. Only an isolated CLI
            // exit can be contained here. Layout or usage errors stop the run.
            if (!i || error.message !== b.agent + ' failed (1).') throw error;
            console.log(b.agent, b.arm, b.repeat, i, 'client exited 1, usage unknown');
            return;
          }
          const row = { id, repeat: b.repeat, ...response };
          await appendFile(file, JSON.stringify(row) + '\n');
          check(study, b, row, i);
          console.log(b.agent, b.arm, b.repeat, i, row.input, row.cacheRead, row.output);
        }
        await appendFile(file, JSON.stringify({ complete: study.planSha256 }) + '\n');
        await readBlock(study, b);
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'remaining') throw new Error('Use remaining only after the specified interruption.');
  await remaining();
}
