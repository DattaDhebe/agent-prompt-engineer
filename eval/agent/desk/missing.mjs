import { isDeepStrictEqual as same } from 'node:util';
import { validate } from './report.mjs';

const keys = ['input', 'output', 'cacheRead', 'cacheWrite'];
// The second interruption happened after two output-limited calls. No
// counters from the next call could be verified. Preserve the actual prefix.
const knownTail = [
  { input: 1030, output: 53, cacheRead: 22, cacheWrite: 0, extraCost: 0 },
  { input: 52, output: 68, cacheRead: 1083, cacheWrite: 0, extraCost: 0 },
  { input: 73, output: 768, cacheRead: 1173, cacheWrite: 0, extraCost: 0 },
  { input: 60, output: 768, cacheRead: 2013, cacheWrite: 0, extraCost: 0 },
];

function original(study, index) {
  const block = study.blocks[index];
  if (!Number.isInteger(index) || index < 5 || index > 11 || block?.schedule.length !== 24 ||
      index === 5 && (block.agent !== 'claude' || block.arm !== 'optimized' || block.repeat !== 2 ||
        block.schedule[15].id !== 'desk-code-06')) throw new Error('Unexpected interruption schedule.');
  return block;
}

// Only the completed tasks have private responses and can receive grades.
export function prefixStudy(study, index, length) {
  const block = original(study, index);
  if (!Number.isInteger(length) || length < 0 || length >= block.schedule.length ||
      index === 5 && length !== 15) throw new Error('Invalid interruption boundary.');
  return { ...study, blocks: [{ ...block, schedule: block.schedule.slice(0, length) }] };
}

function usage(study, index, trials, pending) {
  const { plan } = study;
  const { id } = original(study, index).schedule[trials.length];
  if (!Array.isArray(pending?.calls) || pending.calls.length >= plan.limit ||
      !same(pending, { id, calls: [...pending.calls] }) ||
      index === 5 && !same(pending.calls, knownTail)) throw new Error('Unexpected pending trial.');
  const calls = trials.flatMap(t => t.calls).concat(pending.calls);
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const c of calls) {
    if (!c || !same(Object.keys(c).sort(), ['cacheRead', 'cacheWrite', 'extraCost', 'input', 'output']) ||
        !keys.every(k => Number.isSafeInteger(c[k]) && c[k] >= 0) || c.extraCost !== 0 || !c.output ||
        !(c.input + c.cacheRead + c.cacheWrite) || c.input + c.cacheRead + c.cacheWrite + c.output >= plan.context) {
      throw new Error('Invalid known charge.');
    }
    for (const k of keys) totals[k] += c[k];
  }
  if (index === 5 && (calls.length !== 38 ||
      !same(totals, { input: 18543, output: 5611, cacheRead: 30870, cacheWrite: 0 }))) {
    throw new Error('Known usage changed.');
  }
  const rates = plan.rates;
  const cost = prices => keys.reduce((sum, k) => sum + totals[k] * prices[k], 0) / 1e6;
  return { ...totals, calls: calls.length, unknownCalls: 1, incomplete: 1,
    knownCost: cost(rates), knownFullCost: cost({ ...rates, cacheRead: rates.input, cacheWrite: rates.input }) };
}

export function parsePrefix(study, index, raw) {
  const { agent, arm, repeat, schedule } = original(study, index);
  if (!raw.endsWith('\n')) throw new Error('Truncated ledger line.');
  let rows;
  try { rows = raw.slice(0, -1).split('\n').map(line => JSON.parse(line)); }
  catch { throw new Error('Malformed interrupted ledger.'); }
  if (!same(rows.shift(), { planSha256: study.planSha256, agent, arm, repeat })) throw new Error('Wrong block.');
  const trials = [];
  for (const { id } of schedule) {
    if (!same(rows.shift(), { start: id })) throw new Error('Missing or unexpected task start.');
    const calls = [];
    while (rows[0]?.charge) {
      const row = rows.shift();
      if (!same(row, { charge: row.charge })) throw new Error('Unexpected charge fields.');
      calls.push(row.charge);
    }
    if (!rows.length) {
      prefixStudy(study, index, trials.length);
      const pending = { id, calls };
      usage(study, index, trials, pending);
      return { trials, pending };
    }
    const row = rows.shift();
    if (!calls.length || calls.length > study.plan.limit || row?.id !== id || typeof row.answer !== 'string' ||
        !Array.isArray(row.tools) || !['complete', 'limit', 'exit'].includes(row.status) ||
        row.status === 'limit' && calls.length !== study.plan.limit ||
        !same(Object.keys(row).sort(), ['answer', 'id', 'status', 'tools'])) throw new Error('Malformed trial.');
    trials.push({ ...row, calls });
  }
  throw new Error('No pending task.');
}

export function checkPrefix(study, index, { pending, ...data }) {
  validate(prefixStudy(study, index, data.blocks?.[0]?.trials?.length), data);
  const [{ trials }] = data.blocks;
  const workloads = Object.fromEntries(study.plan.workloads.map(k => [k, { attempts: 0, first: 0 }]));
  for (const trial of trials) {
    const group = workloads[study.items.find(item => item.id === trial.id).workload];
    group.attempts++;
    if (trial.pass) group.first++;
  }
  return { attempts: trials.length, first: trials.filter(t => t.pass).length, workloads,
    ...usage(study, index, trials, pending) };
}
