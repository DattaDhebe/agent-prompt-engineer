// Preserve all observed usage and grades. Only complete paired rounds
// contribute to diagnostic comparisons. A missing call disqualifies a client.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { record, reviewPanel } from '../prefix/report.mjs';
import { validate } from '../common/report.mjs';
import { withWarmups } from '../common/prices.mjs';
import { originalPartial } from './remaining.mjs';
import { protocol, source, readBlock } from './run.mjs';
import { verify as fullComparison } from './report.mjs';

// Freeze the observed boundary, including the attempted task with unknown
// usage. It never becomes a zero-cost row or a replacement inference.
const stops = [
  { agent: 'claude', arm: 'baseline', repeat: 1, completed: 11, id: 'checks-writing-03',
    reason: 'client-exit-1', usage: null },
];
const failure = b => stops.find(s => s.agent === b.agent && s.arm === b.arm && s.repeat === b.repeat);

function validateAll(study, evidence) {
  const { interrupted, ...data } = structuredClone(evidence);
  if (!isDeepStrictEqual(interrupted, stops)) throw new Error('Unexpected interruption record.');
  const blocks = study.blocks.map((b, i) => {
    const block = data.blocks[i];
    const stop = failure(b);
    const active = b.arm === 'optimized';
    if (block.fixedPath !== (b.agent === 'codex' && active)) throw new Error('Unexpected path policy.');
    delete block.fixedPath;
    const schedule = stop ? b.schedule.slice(0, stop.completed + 1) : b.schedule;
    if (stop && b.schedule[schedule.length]?.id !== stop.id) throw new Error('Unexpected missing request.');
    for (const [j, row] of block.trials.entries()) {
      const expected = active ? study.choices[schedule[j + 1].id] : null;
      if (row.check !== expected) throw new Error('Unexpected verification reminder.');
      delete row.check;
    }
    return { ...b, schedule };
  });
  validate({ ...study, blocks }, data);
}

// The original scorer expects contiguous repeat and review indices. Project
// the completed pairs without changing any measured charges or answers.
export function paired(study, evidence, agent) {
  const omitted = stops.filter(s => s.agent === agent).map(s => s.repeat);
  const rounds = Array.from({ length: study.plan.repeats }, (_, i) => i + 1).filter(n => !omitted.includes(n));
  if (!rounds.length) throw new Error('No complete pair.');
  const select = blocks => structuredClone(blocks.filter(b => b.agent === agent && rounds.includes(b.repeat)))
    .map(b => ({ ...b, repeat: rounds.indexOf(b.repeat) + 1 }));
  const blocks = select(evidence.blocks);
  const reviews = [];
  const indices = new Map();
  for (const block of blocks) {
    for (const trial of block.trials) {
      trial.repeat = block.repeat;
      if (trial.review === undefined) continue;
      if (!indices.has(trial.review)) {
        indices.set(trial.review, reviews.length);
        reviews.push(evidence.reviews[trial.review]);
      }
      trial.review = indices.get(trial.review);
    }
  }
  const plan = { ...study.plan, repeats: rounds.length, agents: { [agent]: study.plan.agents[agent] } };
  return { rounds, study: { ...study, plan, blocks: select(study.blocks) }, data: { blocks, reviews } };
}

export function verify(study, evidence) {
  validateAll(study, evidence);
  const results = { observed: {}, cold: {} };
  const qualifies = {}, warmups = {}, rounds = {};
  for (const agent of Object.keys(study.plan.agents)) {
    const pair = paired(study, evidence, agent);
    const comparison = withWarmups(fullComparison(pair.study, pair.data), pair.data);
    const incomplete = pair.rounds.length !== study.plan.repeats;
    qualifies[agent] = !incomplete && comparison.qualifies[agent];
    warmups[agent] = comparison.warmups[agent];
    rounds[agent] = pair.rounds;
    for (const mode of Object.keys(results)) {
      results[mode][agent] = comparison.results[mode][agent];
      if (incomplete) for (const report of Object.values(results[mode][agent])) {
        report.interruption = true;
        report.inconclusive = true;
        report.meetsTarget = false;
        report.reasons.unshift('A client failure left total usage unknown. Only complete paired rounds are shown.');
      }
    }
  }
  return { results, qualifies, warmups, rounds, audit: study.audit, interrupted: evidence.interrupted };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

export async function observations(study) {
  return Promise.all(study.blocks.map(b => failure(b) ? originalPartial(study) : readBlock(study, b)));
}

async function main(action) {
  if (action === 'verify') return console.log(JSON.stringify(await published(), null, 2));
  if (!['blind', 'score'].includes(action)) throw new Error('Use blind, score or verify.');
  const study = await protocol();
  const runs = await observations(study);
  const original = blind(study.items, runs);
  const forms = [1, 2, 3].map(i => join(local, 'checks-review-' + i + '.local.json'));
  const save = (path, data) => writeFile(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (action === 'blind') {
    for (const path of forms) await save(path, original);
    return console.log('Distinct writing answers to review', original.length);
  }
  const reviews = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await record(study, runs, reviewPanel(original, reviews));
  for (const [i, b] of data.blocks.entries()) {
    delete b.attribution;
    b.compact = runs[i].warmup.call.compact;
    b.fixedPath = runs[i].warmup.fixedPath;
    for (const [j, trial] of b.trials.entries()) trial.check = runs[i].trials[j].check;
  }
  data.interrupted = stops;
  const { qualifies } = verify(study, data);
  await save(join(local, 'checks-results.local.json'), data);
  console.log('Qualified clients', qualifies);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
