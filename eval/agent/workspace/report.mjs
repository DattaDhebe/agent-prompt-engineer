import { isDeepStrictEqual as same } from 'node:util';
import { gradeCode } from '../code-grade.mjs';
import { majority } from '../prefix/report.mjs';
import { assess, blind } from '../report.mjs';
import { score } from '../score.mjs';

const agents = ['codex', 'claude'];
const charges = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const tools = ['list_files', 'search', 'read_file', 'write_file', 'check', 'invalid'];
const statuses = ['complete', 'limit', 'exit'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const list = a => Array.isArray(a) && Object.keys(a).length === a.length &&
  Object.keys(a).every((k, i) => k === String(i));
const header = ({ plan, planSha256 }, { agent, arm, repeat }) => ({
  agent, arm, repeat, version: plan.agents[agent], planSha256,
  modelDigest: plan.runtime.digest, toolsHash: plan.toolHashes[agent],
});

function fields(row, keys) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !same(Object.keys(row).sort(), [...keys].sort())) throw new Error('Unexpected evidence fields.');
}

function credit(code, { status, grade, tools }) {
  // A correct guess without consulting the workspace does not show the
  // client read the project. A replacement pasted into chat is not an edit.
  return status === 'complete' && grade && tools.some(t => t.ok && t.bytes > 0 &&
    (code ? t.tool === 'write_file' : t.tool === 'search' || t.tool === 'read_file'));
}

async function correct(item, answer, panel) {
  if (item.workload !== 'code') return (await assess(item, answer, panel)).success;
  // The earlier chat grader accepts fenced replies. Here the saved file
  // itself must be executable and pass both the visible and hidden tests.
  return /^\s*function\s+solve\s*\([\s\S]*\}\s*;?\s*$/.test(answer) &&
    gradeCode(answer, [...item.publicTests, ...item.tests]);
}

export async function record(study, runs, panel) {
  if (!list(runs) || runs.length !== study.blocks.length) throw new Error('Missing study blocks.');
  const original = blind(study.items, runs);
  if (!list(panel) || !same(panel, original.map((row, i) => {
    const votes = panel[i]?.votes;
    return { ...row, votes, checks: majority(votes) };
  }))) throw new Error('Writing panel does not match the blinded answers.');
  const blocks = [];
  for (const [i, block] of study.blocks.entries()) {
    const trials = [];
    const rows = runs[i].trials;
    if (!list(rows) || rows.length !== block.schedule.length) throw new Error('Missing scheduled trials.');
    for (const [j, { id, request }] of block.schedule.entries()) {
      const row = rows[j];
      const item = study.items.find(t => t.id === id);
      if (row.id !== id || item?.request !== request || typeof row.answer !== 'string') {
        throw new Error('Unmatched workspace trial.');
      }
      const { answer, calls, tools, status } = row;
      const grade = await correct(item, answer, panel);
      const trial = { id, status, calls, tools, empty: !answer.trim(), grade };
      trial.pass = credit(item.workload === 'code', trial);
      if (item.workload === 'writing') {
        trial.review = panel.findIndex(r => r.request === request && r.answer === answer);
      }
      trials.push(trial);
    }
    blocks.push({ ...header(study, block), trials });
  }
  // Never export client output, file paths, tool arguments, or answer hashes.
  const data = { blocks, reviews: panel.map(row => row.votes) };
  validate(study, data);
  return data;
}

function validateActions(plan, code, { status, calls, tools: actions }) {
  if (!statuses.includes(status) || !list(calls) || !calls.length || calls.length > plan.limit ||
      (status === 'limit' && calls.length !== plan.limit) || !list(actions)) {
    throw new Error('Invalid completion or provider call count.');
  }
  for (const call of calls) {
    fields(call, charges);
    const input = call.input + call.cacheRead + call.cacheWrite;
    if (!charges.every(k => count(call[k])) || call.extraCost !== 0 || !input || !call.output ||
        input + call.output >= plan.context) throw new Error('Invalid workspace usage.');
  }
  // Parallel tool calls are possible. Tool bytes describe returned text,
  // which is already included in the input meter when read by the model.
  for (const action of actions) {
    fields(action, ['tool', 'ok', 'bytes']);
    const { tool, ok, bytes } = action;
    if (!tools.includes(tool) || typeof ok !== 'boolean' || !count(bytes) ||
        ok && (tool === 'invalid' || (!code && ['check', 'write_file'].includes(tool)))) {
      throw new Error('Invalid workspace tool event.');
    }
  }
}

export function validate(study, data) {
  fields(data, ['blocks', 'reviews']);
  const { blocks, reviews } = data;
  if (!list(reviews) || !reviews.every(list) || !list(blocks) || blocks.length !== study.blocks.length) {
    throw new Error('Missing blocks or review votes.');
  }
  const votes = reviews.map(majority);
  const owners = new Map();
  for (const [i, block] of study.blocks.entries()) {
    const { trials, ...identity } = blocks[i];
    if (!same(header(study, block), identity) || !list(trials) || trials.length !== block.schedule.length) {
      throw new Error('Mismatched workspace block.');
    }
    for (const [j, trial] of trials.entries()) {
      const { id, grade, empty, pass, review } = trial;
      const item = study.items.find(t => t.id === id);
      if (!item || block.schedule[j].id !== id) throw new Error('Unexpected workspace trial.');
      const code = item.workload === 'code';
      const writing = item.workload === 'writing';
      fields(trial, ['id', 'status', 'calls', 'tools', 'empty', 'grade', 'pass', ...(writing ? ['review'] : [])]);
      validateActions(study.plan, code, trial);
      if (typeof empty !== 'boolean' || typeof grade !== 'boolean' || empty && grade || pass !== credit(code, trial)) {
        throw new Error('Inconsistent workspace result.');
      }
      if (writing) {
        if (!count(review) || review >= votes.length || (votes[review] === '1111') !== grade ||
            owners.has(review) && !same(owners.get(review), { id, empty })) throw new Error('Invalid writing review.');
        owners.set(review, { id, empty });
      }
    }
  }
  if (owners.size !== votes.length) throw new Error('Unused writing votes.');
}

function counts(keys, rows, field) {
  return Object.fromEntries(keys.map(k => [k, rows.filter(row => row[field] === k).length]));
}

function activity(rows) {
  const actions = rows.flatMap(row => row.tools);
  const bytes = actions.reduce((n, t) => n + t.bytes, 0);
  if (!count(bytes)) throw new Error('Tool bytes exceed the safe integer range.');
  return {
    calls: rows.reduce((n, row) => n + row.calls.length, 0), tools: actions.length, bytes,
    toolFailures: actions.filter(t => !t.ok).length, toolCounts: counts(tools, actions, 'tool'),
    statuses: counts(statuses, rows, 'status'),
  };
}

function compare({ repeats, uses }, ids, rates, rows) {
  // Installation is local and free. The model consumes the project rule
  // inside the measured input. Every tool turn belongs to one user attempt.
  const report = score({ repeats, uses, ids, rates, setup: { baseline: 0, optimized: 0 } }, rows);
  for (const section of [report, ...report.byRepeat]) {
    for (const arm of ['baseline', 'optimized']) {
      Object.assign(section[arm], activity(rows.filter(r => r.arm === arm &&
        (section === report || r.repeat === section.repeat))));
    }
    if (section !== report) section.inconclusive = section.savings === null;
  }
  return report;
}

function summarize({ plan, items }, blocks, rates) {
  return Object.fromEntries(agents.map(agent => {
    const rows = [];
    for (const { arm, repeat, trials } of blocks.filter(b => b.agent === agent)) {
      for (const { id, calls, tools, status, pass } of trials) {
        const usage = Object.fromEntries(charges.map(k => [k, calls.reduce((n, call) => n + call[k], 0)]));
        rows.push({ id, arm, repeat, ...usage, calls, tools, status, first: pass, success: pass });
      }
    }
    return [agent, Object.fromEntries(plan.workloads.map(workload => {
      const ids = items.filter(t => t.workload === workload).map(t => t.id);
      const report = compare(plan, ids, rates, rows.filter(row => ids.includes(row.id)));
      return [workload, report];
    }))];
  }));
}

export function verify(study, data) {
  validate(study, data);
  const rates = study.plan.rates;
  const cold = { ...rates, cacheRead: rates.input, cacheWrite: rates.input };
  const results = { observed: summarize(study, data.blocks, rates), cold: summarize(study, data.blocks, cold) };
  const qualifies = Object.fromEntries(agents.map(agent => [agent, Object.values(results).every(band =>
    Object.values(band[agent]).every(r => r.meetsTarget && !r.inconclusive))]));
  return { results, qualifies };
}
