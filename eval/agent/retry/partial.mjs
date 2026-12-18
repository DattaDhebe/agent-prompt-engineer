import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { assess } from '../report.mjs';
import { majority, price } from '../prefix/report.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { role } from './client.mjs';
import { checkUsage, units, usage } from './run.mjs';

// This is the one interrupted original block. It cannot be resumed, paired
// with a later block or given a total price from the last known meter reading.
const interrupted = {
  agent: 'codex', arm: 'baseline', repeat: 3, position: 20, scheduled: 24,
  attempt: 2, workload: 'extraction', subsequentCharge: null,
};
const measured = 53;
const original = '515401e41533ae0ebb98450df1dc4761e767e689fd153cf31b5f097e0e721719';
const { agent, arm, repeat, position, attempt } = interrupted;

function block(study) {
  const b = study.blocks.find(t => t.agent === agent && t.arm === arm && t.repeat === repeat);
  if (study.planSha256 !== original || b?.schedule.length !== interrupted.scheduled ||
      b.schedule[position - 1].id !== 'retry-extraction-01') {
    throw new Error('Expected the original interrupted schedule.');
  }
  return b;
}

function fields(row, keys) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !same(Object.keys(row).sort(), [...keys].sort())) throw new Error('Unexpected partial record fields.');
}

function checkRow(study, row, id, step) {
  fields(row, ['id', 'attempt', 'answer', 'status', 'runtime', 'call', ...units]);
  const { toolsHash, developerParts } = study.tools[agent];
  const compact = role(arm, step) === 'compact';
  const call = { tools: toolsHash, developerParts, topic: null, guide: study.guide, compact };
  if (row.id !== id || row.attempt !== step || typeof row.answer !== 'string' ||
      !same(row.runtime, study.models.small) || !same(row.call, call) ||
      row.status === 'unknown-exit' || (row.status === 'metered-exit' && row.answer !== '')) {
    throw new Error('Unexpected partial trial, runtime or meter.');
  }
  checkUsage(agent, row, step, compact);
}

function charges(row, rates) {
  const cold = { ...rates, cacheRead: rates.input, cacheWrite: rates.input };
  return { observed: price(row, rates), cold: price(row, cold) };
}

// Recheck the stopping point before blinding, then again when grading the
// reviewed answers. Writing always occupies three slots, even after a pass.
async function inspect(study, { warmup, trials }, panel) {
  const { schedule } = block(study);
  checkRow(study, warmup, 'warmup', 0);
  if (!Array.isArray(trials) || trials.length !== measured) throw new Error('Unexpected partial call count.');
  const groups = study.plan.workloads.map(workload => ({
    workload, started: 0, finished: 0, first: 0, passed: 0, calls: 0,
    ...Object.fromEntries(units.map(key => [key, 0])),
  }));
  let index = 0;
  for (const [i, { id }] of schedule.slice(0, position).entries()) {
    const item = study.items.find(t => t.id === id);
    const group = groups.find(g => g.workload === item.workload);
    const writing = item.workload === 'writing';
    const last = i + 1 === position;
    group.started++;
    if (!last) group.finished++;
    let passed = false;
    for (let step = 1; step <= (last ? attempt : 3); step++) {
      const row = trials[index++];
      checkRow(study, row, id, step);
      group.calls++;
      for (const key of units) group[key] += row[key];
      if (writing && !panel) continue;
      // The shared writing grader includes the private review key in errors.
      const { success } = await assess(item, row.answer, panel).catch(error => {
        if (writing) throw new Error('Missing or duplicate partial writing review.');
        throw error;
      });
      if (!success) continue;
      if (last || !row.answer.trim()) throw new Error('Unexpected pass in interrupted run.');
      if (step === 1) group.first++;
      passed = true;
      if (!writing) break;
    }
    if (passed) group.passed++;
  }
  if (index !== trials.length) throw new Error('Extra partial trials.');
  return groups;
}

export async function parsePartial(study, text) {
  let rows;
  try {
    rows = text.trimEnd().split('\n').map(line => JSON.parse(line));
  } catch {
    // JSON parser diagnostics can include fragments of private replies.
    throw new Error('Malformed partial log.');
  }
  const [header, warmup, ...trials] = rows;
  if (!same(header, expectedHeader(study, block(study)))) throw new Error('Unexpected partial header.');
  const run = { warmup, trials };
  await inspect(study, run);
  return run;
}

export async function readPartial(study) {
  return parsePartial(study, await readText(join(local, 'retry-codex-baseline-3.jsonl')));
}

export async function recordPartial(study, run, panel) {
  if (!Array.isArray(panel) || panel.some(row => row.checks !== majority(row.votes))) {
    throw new Error('Missing or inconsistent blind review panel.');
  }
  const groups = await inspect(study, run, panel);
  const priced = row => ({ ...row, ...charges(row, study.plan.rates) });
  const data = { interrupted: { ...interrupted }, warmup: priced(usage(run.warmup)), workloads: groups.map(priced) };
  validatePartial(study, data);
  return data;
}

export function validatePartial(study, data) {
  fields(data, ['interrupted', 'warmup', 'workloads']);
  const { warmup, workloads } = data;
  if (!same(data.interrupted, interrupted) || !Array.isArray(workloads) || Object.keys(workloads).length !== workloads.length ||
      workloads.length !== study.plan.workloads.length) throw new Error('Unexpected interruption or workloads.');
  const costs = [...units, 'observed', 'cold'];
  function checkCharges(row) {
    const { observed, cold } = charges(row, study.plan.rates);
    if (row.observed !== observed || row.cold !== cold) throw new Error('Incorrect partial charge.');
  }
  fields(warmup, costs);
  checkUsage(agent, { ...warmup, status: 'client' }, 0, false);
  checkCharges(warmup);
  const prefix = block(study).schedule.slice(0, position).map(({ id }) => study.items.find(t => t.id === id).workload);
  let total = 0;
  for (const [i, workload] of study.plan.workloads.entries()) {
    const row = workloads[i];
    const counts = ['started', 'finished', 'first', 'passed', 'calls'];
    fields(row, ['workload', ...counts, ...costs]);
    const { started, finished, first, passed, calls, input, output, cacheRead } = row;
    const partial = workload === interrupted.workload;
    if (row.workload !== workload || [...counts, ...units].some(k => !Number.isSafeInteger(row[k]) || row[k] < 0) ||
        started !== prefix.filter(w => w === workload).length || finished !== started - Number(partial) ||
        first > passed || passed > finished) throw new Error('Invalid partial workload counts.');
    // For non-writing tasks a later pass consumes two or three calls. A
    // completed failure consumes exactly three. The open task has two misses.
    const max = 3 * finished - 2 * first + (partial ? attempt : 0);
    if (workload === 'writing' ? calls !== 3 * finished : calls < max - (passed - first) || calls > max) {
      throw new Error('Invalid partial stopping totals.');
    }
    if (input + cacheRead < 4096 * calls || output < calls || input + cacheRead + output > (codexContext - 1) * calls ||
        row.extraCost || row.cacheWrite) throw new Error('Invalid partial token totals.');
    checkCharges(row);
    total += calls;
  }
  if (total !== measured) throw new Error('Unexpected partial call count.');
}
