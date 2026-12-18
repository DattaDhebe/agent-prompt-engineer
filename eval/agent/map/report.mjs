import { isDeepStrictEqual as same } from 'node:util';
import { categories } from '../checked/diagnose.mjs';
import { verifyAttempts } from '../desk/account.mjs';
import { record as grade, validate } from '../desk/report.mjs';

const setups = ['baseline', 'map', 'optimized'];
const pending = trial => trial.status === 'unmetered';
const required = item => item.workload !== 'code' && !item.inline;
const dense = rows => Array.isArray(rows) && Object.keys(rows).length === rows.length &&
  Object.keys(rows).every((key, i) => key === String(i));
const read = action => action.ok === true && ['read_file', 'search'].includes(action.tool) &&
  Number.isSafeInteger(action.bytes) && action.bytes > 0;

function project(row, item) {
  if (!item || row.id !== item.id || Array.isArray(row)) throw new Error('Unexpected attempt order.');
  if (pending(row)) {
    const { id, calls, problem } = row;
    const trial = { id, status: 'unmetered', calls };
    if (!categories.includes(problem) || !same(row, { ...trial, problem })) {
      throw new Error('Invalid provider failure record.');
    }
    return trial;
  }
  const { consulted, ...trial } = row;
  if (!dense(trial.tools) || !Object.hasOwn(row, 'consulted') || typeof consulted !== 'boolean' ||
      consulted && (item.inline || !trial.tools.some(read))) throw new Error('Invalid source consultation.');

  // The frozen grader credits any nonempty lookup. In its private copy,
  // unrelated reads return zero qualifying bytes. Keep the actual calls,
  // action kinds, success flags, grades and reviewer decisions intact.
  if (required(item) && !consulted) {
    trial.tools = trial.tools.map(a => read(a) && !Array.isArray(a) ? { ...a, bytes: 0 } : a);
  }
  return trial;
}

function prepare(study, blocks) {
  if (!dense(blocks) || blocks.length !== study.blocks.length) throw new Error('Missing blocks.');
  const items = new Map(study.items.map(item => [item.id, item]));
  const clean = blocks.map((b, i) => {
    const { arm, schedule } = study.blocks[i];
    if (!setups.includes(arm) || !dense(b.trials) || b.trials.length !== schedule.length) {
      throw new Error('Wrong setup or attempt count.');
    }
    return { ...b, trials: b.trials.map((t, j) => project(t, items.get(schedule[j].id))) };
  });
  const reduced = study.blocks.map((b, i) => ({
    ...b, schedule: b.schedule.filter((_, j) => !pending(clean[i].trials[j])),
  }));
  const completed = clean.map(b => ({ ...b, trials: b.trials.filter(t => !pending(t)) }));
  return { items, clean, reduced: { ...study, blocks: reduced }, completed };
}

export async function record(study, runs, panel) {
  const { reduced, completed } = prepare(study, runs);
  const data = await grade(reduced, completed, panel);
  for (const [i, block] of data.blocks.entries()) {
    let next = 0;
    block.trials = runs[i].trials.map(t => pending(t) ? structuredClone(t) :
      { ...block.trials[next++], tools: structuredClone(t.tools), consulted: t.consulted });
  }
  verify(study, data);
  return data;
}

function activity(total, item, trial) {
  if (!Object.hasOwn(total, 'initialInput')) {
    Object.assign(total, { initialInput: 0, consulted: 0, required: 0, missedSource: 0 });
  }
  const first = trial.calls[0];
  if (!first) total.initialInput = null;
  else if (total.initialInput !== null) total.initialInput += first.input + first.cacheRead + first.cacheWrite;
  if (trial.consulted) total.consulted++;
  if (!required(item)) return;
  total.required++;
  if (trial.consulted) return;
  total.missedSource++;
  if (pending(trial)) return;

  // Count every actual lookup, including reads of the wrong file. The
  // session counters change once even if several reads were masked.
  const reads = trial.tools.filter(read);
  if (!reads.length) return;
  total.modelReads++;
  total.noLookup--;
  for (const action of reads) total.bytes += action.bytes;
  if (!Number.isSafeInteger(total.bytes)) throw new Error('Tool bytes exceed the safe integer range.');
}

// Only compact vote indices after validating ownership across all arms.
function compare(study, data, { items, clean }, left, right) {
  const blocks = [], schedule = [], reviews = [], indices = new Map();
  const selected = [];
  for (const [i, b] of clean.entries()) {
    if (b.arm !== left && b.arm !== right) continue;
    const arm = b.arm === left ? 'baseline' : 'optimized';
    selected.push({ ...data.blocks[i], arm });
    schedule.push({ ...study.blocks[i], arm });
    const trials = b.trials.map(t => {
      if (t.review === undefined) return t;
      if (!indices.has(t.review)) {
        indices.set(t.review, reviews.length);
        reviews.push(data.reviews[t.review]);
      }
      return { ...t, review: indices.get(t.review) };
    });
    blocks.push({ ...b, arm, trials });
  }
  const report = verifyAttempts({ ...study, blocks: schedule }, { blocks, reviews });
  for (const band of Object.values(report.results)) {
    for (const { agent, arm, repeat, trials } of selected) {
      for (const trial of trials) {
        const item = items.get(trial.id);
        const group = band[agent][item.workload];
        activity(group[arm], item, trial);
        activity(group.byRepeat[repeat - 1][arm], item, trial);
      }
    }
  }
  return report;
}

export function verify(study, data) {
  const prepared = prepare(study, data.blocks);
  validate(prepared.reduced, { ...data, blocks: prepared.completed });
  return {
    combined: compare(study, data, prepared, 'baseline', 'optimized'),
    map: compare(study, data, prepared, 'baseline', 'map'),
    role: compare(study, data, prepared, 'map', 'optimized'),
  };
}
