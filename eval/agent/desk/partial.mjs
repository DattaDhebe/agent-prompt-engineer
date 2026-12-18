import { isDeepStrictEqual as same } from 'node:util';
import { validate } from './report.mjs';

// This is a reader for one historical interruption. It never adds a completion
// marker or supplies an estimated charge, answer or grade for the missing turn.
const finished = 20;
const interrupted = 'desk-code-06';
const keys = ['input', 'output', 'cacheRead', 'cacheWrite'];
const known = { input: 43838, output: 3997, cacheRead: 35904, cacheWrite: 0 };
const tail = [
  { input: 1998, output: 51, cacheRead: 21, cacheWrite: 0, extraCost: 0 },
  { input: 52, output: 59, cacheRead: 2048, cacheWrite: 0, extraCost: 0 },
];

export function subset(study) {
  const block = study.blocks[3];
  if (block?.agent !== 'claude' || block.arm !== 'baseline' || block.repeat !== 1 ||
      block.schedule.length !== 24 || block.schedule[finished].id !== interrupted) {
    throw new Error('Unexpected interruption schedule.');
  }
  return { ...study, blocks: [{ ...block, schedule: block.schedule.slice(0, finished) }] };
}

function charges(plan, trials, pending) {
  if (!same(pending, { id: interrupted, calls: tail })) throw new Error('Unexpected pending trial.');
  const calls = trials.flatMap(t => t.calls).concat(pending.calls);
  if (calls.length !== 37) throw new Error('Unexpected number of known charges.');
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const c of calls) {
    if (!same(Object.keys(c).sort(), ['cacheRead', 'cacheWrite', 'extraCost', 'input', 'output']) ||
        !keys.every(k => Number.isSafeInteger(c[k]) && c[k] >= 0) || c.extraCost !== 0 || !c.output ||
        !(c.input + c.cacheRead + c.cacheWrite) || c.input + c.cacheRead + c.cacheWrite + c.output >= plan.context) {
      throw new Error('Invalid charge in interrupted block.');
    }
    for (const key of keys) totals[key] += c[key];
  }
  if (!same(totals, known)) throw new Error('Known usage changed.');
  const rates = plan.rates;
  const cost = prices => keys.reduce((sum, k) => sum + totals[k] * prices[k], 0) / 1e6;
  return { ...totals, calls: calls.length, unknownCalls: 1, incomplete: 1,
    knownCost: cost(rates), knownFullCost: cost({ ...rates, cacheRead: rates.input, cacheWrite: rates.input }) };
}

export function parsePartial(study, raw) {
  const [{ agent, arm, repeat, schedule }] = subset(study).blocks;
  if (!raw.endsWith('\n')) throw new Error('Truncated ledger line.');
  let rows;
  try { rows = raw.slice(0, -1).split('\n').map(line => JSON.parse(line)); }
  catch { throw new Error('Malformed interrupted ledger.'); }
  if (!same(rows.shift(), { planSha256: study.planSha256, agent, arm, repeat })) throw new Error('Wrong block.');
  const readCalls = id => {
    if (!same(rows.shift(), { start: id })) throw new Error('Unexpected task in interrupted block.');
    const calls = [];
    while (rows[0]?.charge) {
      const row = rows.shift();
      if (!same(row, { charge: row.charge })) throw new Error('Unexpected charge fields.');
      calls.push(row.charge);
    }
    return calls;
  };
  const trials = schedule.map(({ id }) => {
    const calls = readCalls(id);
    const row = rows.shift();
    if (!calls.length || calls.length > study.plan.limit || row?.id !== id || typeof row.answer !== 'string' ||
        !Array.isArray(row.tools) || !['complete', 'limit', 'exit'].includes(row.status) ||
        !same(Object.keys(row).sort(), ['answer', 'id', 'status', 'tools'])) throw new Error('Malformed trial.');
    return { ...row, calls };
  });
  const pending = { id: interrupted, calls: readCalls(interrupted) };
  if (rows.length) throw new Error('Unexpected data after interruption.');
  charges(study.plan, trials, pending);
  return { trials, pending };
}

export function checkPartial(study, { pending, ...data }) {
  validate(subset(study), data);
  const [{ trials }] = data.blocks;
  const workloads = Object.fromEntries(study.plan.workloads.map(k => [k, { attempts: 0, first: 0 }]));
  for (const trial of trials) {
    const group = workloads[study.items.find(item => item.id === trial.id).workload];
    group.attempts++;
    if (trial.pass) group.first++;
  }
  return { attempts: trials.length, first: trials.filter(t => t.pass).length, workloads,
    ...charges(study.plan, trials, pending) };
}
