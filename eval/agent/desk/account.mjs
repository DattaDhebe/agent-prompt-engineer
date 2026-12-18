import { isDeepStrictEqual as same } from 'node:util';
import { score } from '../score.mjs';
import { validate } from './report.mjs';

const charges = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const operations = ['list_files', 'search', 'read_file', 'write_file', 'check', 'invalid'];
const dense = a => Array.isArray(a) && Object.keys(a).length === a.length &&
  Object.keys(a).every((k, i) => k === String(i));
const pending = row => row.status === 'unmetered';

// Preserve the original schedule. Only completed records enter the frozen
// validator. An interrupted request has neither an answer nor a tool ledger.
function check(study, data) {
  if (!dense(data.blocks) || data.blocks.length !== study.blocks.length) throw new Error('Wrong block count.');
  const blocks = data.blocks.map(({ trials, ...header }, i) => {
    const { schedule } = study.blocks[i];
    if (!dense(trials) || trials.length !== schedule.length) throw new Error('Wrong attempt count.');
    trials.forEach((row, j) => {
      if (!pending(row)) return;
      const { calls } = row;
      if (!same(row, { id: schedule[j].id, status: 'unmetered', calls }) ||
          !dense(calls) || calls.length >= study.plan.limit) throw new Error('Invalid interrupted attempt.');
      for (const c of calls) {
        const input = c.input + c.cacheRead + c.cacheWrite;
        if (!same(Object.keys(c).sort(), [...charges].sort()) || Array.isArray(c) ||
            !charges.every(k => Number.isSafeInteger(c[k]) && c[k] >= 0) || c.extraCost !== 0 ||
            !input || !c.output || input + c.output >= study.plan.context) throw new Error('Invalid known charge.');
      }
    });
    return { ...header, trials: trials.filter(t => !pending(t)) };
  });
  const reduced = study.blocks.map((b, i) => ({
    ...b, schedule: b.schedule.filter((_, j) => !pending(data.blocks[i].trials[j])),
  }));
  validate({ ...study, blocks: reduced }, { ...data, blocks });
}

function activity(total, rows) {
  const complete = rows.filter(t => !pending(t));
  const actions = complete.flatMap(t => t.tools);
  const bytes = actions.reduce((sum, t) => sum + t.bytes, 0);
  if (!Number.isSafeInteger(bytes)) throw new Error('Tool bytes exceed the safe integer range.');
  const count = test => complete.filter(test).length;
  const read = t => t.tools.some(a => a.ok && a.bytes && ['search', 'read_file'].includes(a.tool));
  const statuses = ['complete', 'limit', 'exit', 'unmetered'];
  Object.assign(total, {
    calls: rows.reduce((n, t) => n + t.calls.length, 0), unknownCalls: rows.length - complete.length,
    statuses: Object.fromEntries(statuses.map(k => [k, rows.filter(t => t.status === k).length])),
    tools: actions.length, bytes, toolFailures: actions.filter(a => !a.ok).length,
    toolCounts: Object.fromEntries(operations.map(k => [k, actions.filter(a => a.tool === k).length])),
    modelReads: count(read), noLookup: count(t => !t.code && !t.inline && !read(t)),
    edited: count(t => t.tools.some(a => a.tool === 'write_file' && a.ok && a.bytes)),
    checked: count(t => t.tools.some(a => a.tool === 'check')),
    inline: rows.filter(t => t.inline).length, inlinePassed: count(t => t.inline && t.first),
    fileTasks: rows.filter(t => !t.inline).length, filePassed: count(t => !t.inline && t.first),
  });
  if (total.unknownCalls) {
    total.variableCostIsMinimum = true;
    total.costPerSuccess = total.projectedCost = null;
  }
}

// Use the original score function for the attempt denominator and known sums.
// Suppress any inference based on a partial bill before returning the result.
function compare({ repeats, uses }, ids, rates, rows, interrupted) {
  const report = score({ repeats, uses, ids, rates, setup: { baseline: 0, optimized: 0 } }, rows);
  for (const view of [report, ...report.byRepeat]) {
    for (const arm of ['baseline', 'optimized']) {
      activity(view[arm], rows.filter(r => r.arm === arm && (view === report || r.repeat === view.repeat)));
    }
    if (view !== report) view.inconclusive = view.savings === null;
    view.losses = {};
    for (const group of ['inline', 'file']) {
      const key = group + 'Passed';
      const lost = Math.max(0, view.baseline[key] - view.optimized[key]);
      view.losses[group] = lost;
      if (!lost) continue;
      const label = group === 'inline' ? 'inline' : 'file-dependent';
      view.meetsTarget = false;
      view.reasons.push('First passes declined on ' + label + ' tasks.');
      if (view !== report) report.reasons.push('Repeat ' + view.repeat + ' lost ' + label + ' first passes.');
    }
    if (view.baseline.unknownCalls || view.optimized.unknownCalls) {
      view.savings = null;
      view.reasons = view.reasons.filter(r => !['Savings below 30%.', 'Baseline cost is zero.',
        'Target decision varies across repeats.'].includes(r));
      view.reasons.push('An unverified provider charge leaves only a minimum known spend.');
    }
    if (view === report ? interrupted.size : interrupted.has(view.repeat)) {
      view.meetsTarget = false;
      view.inconclusive = true;
      view.reasons.push('A provider interruption broke the matched cache history for this repeat.');
    }
  }
  if (report.byRepeat.some(r => r.meetsTarget !== report.meetsTarget)) report.inconclusive = true;
  report.meetsTarget &&= report.byRepeat.every(r => r.meetsTarget);
  return report;
}

export function verifyAttempts(study, data) {
  check(study, data);
  const { plan, items } = study;
  const { rates } = plan;
  const results = { observed: {}, cold: {} };
  const qualifies = {};
  for (const agent of ['codex', 'claude']) {
    const rows = data.blocks.filter(b => b.agent === agent).flatMap(({ arm, repeat, trials }) =>
      trials.map(t => {
        const item = items.find(x => x.id === t.id);
        const usage = Object.fromEntries(charges.map(k => [k, t.calls.reduce((sum, c) => sum + c[k], 0)]));
        const first = !pending(t) && t.pass;
        return { ...t, arm, repeat, ...usage, first, success: first, inline: !!item.inline, code: item.workload === 'code' };
      }));
    const interrupted = new Set(rows.filter(pending).map(t => t.repeat));
    for (const [price, band] of Object.entries(results)) {
      const prices = price === 'observed' ? rates : { ...rates, cacheRead: rates.input, cacheWrite: rates.input };
      band[agent] = Object.fromEntries(plan.workloads.map(name => {
        const ids = items.filter(t => t.workload === name).map(t => t.id);
        return [name, compare(plan, ids, prices, rows.filter(t => ids.includes(t.id)), interrupted)];
      }));
    }
    qualifies[agent] = !interrupted.size && Object.values(results).every(band =>
      Object.values(band[agent]).every(g => g.meetsTarget && !g.inconclusive));
  }
  return { results, qualifies };
}
