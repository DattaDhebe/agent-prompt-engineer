import { isDeepStrictEqual as same } from 'node:util';
import { categories } from '../checked/diagnose.mjs';
import { verifyAttempts } from '../desk/account.mjs';
import { record as grade, validate } from '../desk/report.mjs';

const setups = ['baseline', 'short', 'optimized'];
const pending = trial => trial.status === 'unmetered';
const dense = rows => Array.isArray(rows) && Object.keys(rows).length === rows.length &&
  Object.keys(rows).every((key, i) => key === String(i));
const read = t => t.tools.some(a => a.ok && a.bytes > 0 && ['search', 'read_file'].includes(a.tool));

// Selection was frozen by the protocol. Use the expected source only to
// audit that selection. Neither path nor file contents enter public evidence.
function reference(item, arm, actual, published) {
  const path = arm === 'optimized' ? item.attachment : null;
  let local = null, audit = null;
  if (path !== null) {
    if (typeof path !== 'string' || !Object.hasOwn(item.files, path)) {
      throw new Error('Source outside the approved inventory.');
    }
    const bytes = Buffer.byteLength(item.files[path]);
    local = { path, bytes };
    audit = { correct: path === item.source, bytes };
  }
  if (!same(actual, published ? audit : local)) throw new Error('Mismatched source reference.');
  return audit;
}

// The frozen grader understands only tool lookups. Supply a read in its
// private copy when the local attachment alone satisfied the requirement.
function project(row, item, arm, published) {
  if (!item || row.id !== item.id) throw new Error('Unexpected attempt order.');
  if (pending(row)) {
    const { id, calls, problem } = row;
    const trial = { id, status: 'unmetered', calls };
    if (!categories.includes(problem) || !same(row, { ...trial, problem })) {
      throw new Error('Invalid provider failure record.');
    }
    return { trial };
  }
  if (!dense(row.tools)) throw new Error('Missing tool history.');
  const { reference: actual, ...trial } = row;
  const audit = reference(item, arm, actual, published);
  const supplied = item.workload !== 'code' && !item.inline && audit?.correct && audit.bytes > 0 && !read(row);
  if (supplied) trial.tools = [...row.tools, { tool: 'read_file', ok: true, bytes: audit.bytes }];
  return { trial, audit, supplied };
}

function prepare(study, blocks, published) {
  if (!dense(blocks) || blocks.length !== study.blocks.length) throw new Error('Missing blocks.');
  const items = new Map(study.items.map(item => [item.id, item]));
  const projected = blocks.map((b, i) => {
    const { arm, schedule } = study.blocks[i];
    if (!setups.includes(arm) || !dense(b.trials) || b.trials.length !== schedule.length) {
      throw new Error('Wrong setup or attempt count.');
    }
    return b.trials.map((t, j) => project(t, items.get(schedule[j].id), arm, published));
  });
  const clean = blocks.map((b, i) => ({ ...b, trials: projected[i].map(p => p.trial) }));
  const reduced = study.blocks.map((b, i) => ({
    ...b, schedule: b.schedule.filter((_, j) => !pending(clean[i].trials[j])),
  }));
  const completed = clean.map(b => ({ ...b, trials: b.trials.filter(t => !pending(t)) }));
  return { projected, clean, reduced: { ...study, blocks: reduced }, completed };
}

export async function record(study, runs, panel) {
  const { reduced, completed, projected } = prepare(study, runs, false);
  const data = await grade(reduced, completed, panel);
  for (const [i, block] of data.blocks.entries()) {
    let next = 0;
    block.trials = runs[i].trials.map((t, j) => pending(t) ? structuredClone(t) :
      { ...block.trials[next++], tools: structuredClone(t.tools), reference: projected[i][j].audit });
  }
  verify(study, data);
  return data;
}

function activity(total, { trial, audit, supplied }) {
  if (!Object.hasOwn(total, 'initialInput')) {
    Object.assign(total, { initialInput: 0, attached: 0, sourceBytes: 0, wrongSource: 0 });
  }
  const first = trial.calls[0];
  if (!first) total.initialInput = null;
  else if (total.initialInput !== null) total.initialInput += first.input + first.cacheRead + first.cacheWrite;
  if (!audit) return;
  total.attached++;
  total.sourceBytes += audit.bytes;
  if (!audit.correct) total.wrongSource++;
  if (supplied) {
    // Only the grader saw this read. The source is already metered as input.
    total.tools--;
    total.toolCounts.read_file--;
    total.bytes -= audit.bytes;
    total.modelReads--;
  }
}

// Reuse measured sessions and their votes. Compact review indices only
// after validating the complete three-arm evidence.
function compare(study, data, clean, projected, left, right) {
  const blocks = [], schedule = [], reviews = [], indices = new Map();
  const selected = [];
  for (const [i, b] of clean.entries()) {
    if (b.arm !== left && b.arm !== right) continue;
    const arm = b.arm === left ? 'baseline' : 'optimized';
    selected.push({ agent: b.agent, repeat: b.repeat, arm, rows: projected[i] });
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
  const wrong = new Set();
  for (const { agent, arm, repeat, rows } of selected) {
    for (const row of rows) {
      const item = study.items.find(t => t.id === row.trial.id);
      if (row.audit?.correct === false) wrong.add(agent);
      for (const band of Object.values(report.results)) {
        const group = band[agent][item.workload];
        activity(group[arm], row);
        activity(group.byRepeat[repeat - 1][arm], row);
      }
    }
  }
  for (const agent of wrong) {
    report.qualifies[agent] = false;
    for (const band of Object.values(report.results)) {
      for (const group of Object.values(band[agent])) {
        for (const row of [group, ...group.byRepeat]) {
          row.meetsTarget = false;
          row.reasons.push('This agent attached an incorrect source during the study.');
        }
      }
    }
  }
  return report;
}

export function verify(study, data) {
  const { projected, clean, reduced, completed } = prepare(study, data.blocks, true);
  validate(reduced, { ...data, blocks: completed });
  return {
    combined: compare(study, data, clean, projected, 'baseline', 'optimized'),
    role: compare(study, data, clean, projected, 'baseline', 'short'),
    attachment: compare(study, data, clean, projected, 'short', 'optimized'),
  };
}
