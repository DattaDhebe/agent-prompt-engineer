// Account for the observed stop without treating an unfinished run as a
// complete comparison. The frozen collector and full verifier stay unchanged.
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { score } from '../score.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { price, record } from '../prefix/report.mjs';
import { validate } from '../brief/report.mjs';
import { protocol } from './run.mjs';

const file = new URL('interrupted.json', import.meta.url);
// The CLI reported a timeout before the first candidate warmup was recorded.
// A header alone cannot tell us whether inference ran, or how much it used.
const stop = study => ({ ...expectedHeader(study, study.blocks[1]),
  stage: 'warmup', reason: 'client-timeout', usage: null });

export function verifyInterruption(study, data) {
  const { blocks, plan, intent, items } = study;
  if (!isDeepStrictEqual(Object.keys(data).sort(), ['baseline', 'interrupted']) ||
      !isDeepStrictEqual(data.interrupted, stop(study)) ||
      blocks[0].arm !== 'baseline' || blocks[1].arm !== 'optimized') throw new Error('Unexpected interruption.');
  const { baseline } = data;
  validate({ ...study, blocks: [blocks[0]] }, { blocks: [baseline], reviews: [] });
  const results = {};
  const rows = baseline.trials.map(row => ({ ...row, arm: baseline.arm }));
  for (const mode of ['observed', 'cold']) {
    const rates = { ...plan.rates };
    if (mode === 'cold') rates.cacheRead = rates.cacheWrite = rates.input;
    const setup = { baseline: price(baseline.setup, rates), optimized: 0 };
    // The scorer accepts baseline-only data. The unused second setup field
    // is required by its schema and never contributes to any estimate.
    const report = score({ ids: items.map(t => t.id), uses: plan.uses, repeats: 1, rates, setup }, rows);
    report.reasons.push('Candidate warmup timed out. Usage unknown.');
    if (intent.code.falseSelections) report.reasons.push('Role selection failed a check.');
    results[mode] = { codex: { code: report } };
  }
  return { results, intent, planned: blocks.reduce((n, b) => n + b.schedule.length - 1, 0),
    completed: rows.length, interrupted: data.interrupted };
}

export async function published() {
  return verifyInterruption(await protocol(), JSON.parse(await readText(file)));
}

async function grade() {
  const study = await protocol();
  const [first, next] = study.blocks;
  const name = b => 'solo-' + b.arm + '-' + b.repeat + '.jsonl';
  const files = (await readdir(local)).filter(n => /^solo-.*\.jsonl$/.test(n)).sort();
  if (!isDeepStrictEqual(files, [name(first), name(next)])) throw new Error('Unexpected run files.');
  const read = async b => (await readText(join(local, name(b)))).trimEnd().split('\n').map(line => JSON.parse(line));
  const [header, ...rows] = await read(first);
  if (!isDeepStrictEqual(header, expectedHeader(study, first)) ||
      !isDeepStrictEqual(rows.pop(), { complete: study.planSha256 }) || rows.length !== first.schedule.length ||
      !isDeepStrictEqual(await read(next), [expectedHeader(study, next)])) throw new Error('Unexpected run boundaries.');
  const { toolsHash, developerParts } = study.tools.codex;
  for (const [i, row] of rows.entries()) {
    if (row.id !== first.schedule[i].id || row.repeat !== first.repeat || row.topic !== null ||
        !isDeepStrictEqual(row.runtime, study.plan.runtime) || row.call.guide !== study.guide ||
        row.call.tools !== toolsHash || row.call.topic !== null || row.call.developerParts !== developerParts ||
        typeof row.answer !== 'string') throw new Error('Unexpected baseline row.');
  }
  const [warmup, ...trials] = rows;
  const { blocks: [baseline] } = await record(study, [{ warmup, trials }], []);
  delete baseline.attribution;
  for (const trial of baseline.trials) trial.topic = null;
  const data = { baseline, interrupted: stop(study) };
  verifyInterruption(study, data);
  await writeFile(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'grade') await grade();
  else if (process.argv[2] !== 'verify') throw new Error('Use grade or verify.');
  const { results, completed, planned, intent } = await published();
  console.log(completed, 'of', planned, 'attempts. Unmetered warmup. No savings estimate.', intent);
  for (const [mode, view] of Object.entries(results)) console.log(mode, view.codex.code.baseline);
}
