import { isDeepStrictEqual as same } from 'node:util';
import { record as grade, validate } from '../desk/report.mjs';
import { verifyAttempts } from '../desk/account.mjs';
import { categories } from './diagnose.mjs';

const setups = ['baseline', 'short', 'optimized'];
const pending = trial => trial.status === 'unmetered';
const dense = rows => Array.isArray(rows) && Object.keys(rows).length === rows.length &&
  Object.keys(rows).every((key, i) => key === String(i));

// The frozen grader expects ordinary tool entries. Check the one new field
// before removing it from the grading copy, keeping actual response bytes.
function plainTrial(row, arm, id) {
  if (row.id !== id) throw new Error('Unexpected attempt order.');
  if (pending(row)) {
    const { calls, problem } = row;
    if (!categories.includes(problem) || !same(row, { id, status: 'unmetered', calls, problem })) {
      throw new Error('Invalid provider failure record.');
    }
    return { id, status: 'unmetered', calls };
  }
  if (!dense(row.tools)) throw new Error('Missing tool history.');
  const tools = row.tools.map(action => {
    const expected = arm === 'optimized' && action.tool === 'write_file' && action.ok === true;
    if (expected !== Object.hasOwn(action, 'checked')) throw new Error('Unexpected automatic check.');
    if (!expected) return action;
    const { checked, ...plain } = action;
    if (!['pass', 'fail', 'unavailable'].includes(checked) || !plain.bytes) {
      throw new Error('Invalid automatic check outcome.');
    }
    return plain;
  });
  return { ...row, tools };
}

function prepare(study, blocks) {
  if (!dense(blocks) || blocks.length !== study.blocks.length) throw new Error('Missing blocks.');
  const clean = blocks.map((b, i) => {
    const { arm, schedule } = study.blocks[i];
    if (!setups.includes(arm) || !dense(b.trials) || b.trials.length !== schedule.length) {
      throw new Error('Wrong setup or attempt count.');
    }
    return { ...b, trials: b.trials.map((t, j) => plainTrial(t, arm, schedule[j].id)) };
  });
  const reduced = study.blocks.map((b, i) => ({
    ...b, schedule: b.schedule.filter((_, j) => !pending(clean[i].trials[j])),
  }));
  const completed = clean.map(b => ({ ...b, trials: b.trials.filter(t => !pending(t)) }));
  return { clean, reduced: { ...study, blocks: reduced }, completed };
}

export async function record(study, runs, panel) {
  const { reduced, completed } = prepare(study, runs);
  const data = await grade(reduced, completed, panel);
  for (const [i, block] of data.blocks.entries()) {
    let next = 0;
    block.trials = runs[i].trials.map(t => pending(t) ? structuredClone(t) :
      { ...block.trials[next++], tools: structuredClone(t.tools) });
  }
  verify(study, data);
  return data;
}

// Each pair reuses the same measured sessions and anonymous votes. Compact
// review indices only after validating the complete three-arm evidence.
function compare(study, data, clean, left, right) {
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
      for (const t of trials) {
        const group = band[agent][study.items.find(item => item.id === t.id).workload];
        for (const row of [group, group.byRepeat[repeat - 1]]) {
          const total = row[arm];
          if (!Object.hasOwn(total, 'initialInput')) {
            Object.assign(total, { initialInput: 0, autoPass: 0, autoFail: 0, unavailable: 0 });
          }
          const first = t.calls[0];
          if (!first) total.initialInput = null;
          else if (total.initialInput !== null) total.initialInput += first.input + first.cacheRead + first.cacheWrite;
          for (const action of t.tools ?? []) {
            if (action.checked === 'pass') total.autoPass++;
            if (action.checked === 'fail') total.autoFail++;
            if (action.checked === 'unavailable') total.unavailable++;
          }
        }
      }
    }
    for (const [agent, groups] of Object.entries(band)) {
      for (const group of Object.values(groups)) {
        if (!group.optimized.unavailable && !group.baseline.unavailable) continue;
        report.qualifies[agent] = false;
        for (const row of [group, ...group.byRepeat]) {
          row.meetsTarget = false;
          row.inconclusive = true;
          row.reasons.push('An automatic check was unavailable in this workload.');
        }
      }
    }
  }
  return report;
}

export function verify(study, data) {
  const { clean, reduced, completed } = prepare(study, data.blocks);
  validate(reduced, { ...data, blocks: completed });
  return {
    combined: compare(study, data, clean, 'baseline', 'optimized'),
    role: compare(study, data, clean, 'baseline', 'short'),
    feedback: compare(study, data, clean, 'short', 'optimized'),
  };
}
