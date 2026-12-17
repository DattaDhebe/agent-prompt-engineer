import { isDeepStrictEqual } from 'node:util';
import { validateUsage } from '../delivery/run.mjs';
import { compareWorkloads } from '../report.mjs';

const tokens = ['input', 'output', 'cacheRead', 'cacheWrite'];
const key = row => JSON.stringify([row.id, row.repeat]);

function fields(row, names) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !isDeepStrictEqual(Object.keys(row).sort(), [...names].sort())) throw new Error('Unexpected public fields.');
}

function usage(agent, call, setup = false) {
  fields(call, [...tokens, 'extraCost']);
  if (call.extraCost !== 0) throw new Error('Unexpected tool charges.');
  validateUsage(agent, call, setup);
}

// Only sums over a complete workload and repeat are meaningful. Allocate
// indivisible remainders in order so a shared call is always charged once.
function share(calls, size, i) {
  const result = { extraCost: 0 }; // validateUsage rejects nonzero tool fees.
  for (const name of tokens) {
    const total = calls[0][name];
    result[name] = Math.floor(total / size) + Number(i < total % size) + (calls[i + 1]?.[name] ?? 0);
  }
  return result;
}

function expand(study, agent, arm, run, workloads, stats, wrong) {
  fields(run, ['setup', 'groups']);
  usage(agent, run.setup, true);
  if (!Array.isArray(run.groups) || !run.groups.length || run.groups.length !== study[arm].length) {
    throw new Error('Incomplete group schedule.');
  }
  const trials = [];
  for (const [index, group] of run.groups.entries()) {
    fields(group, ['ids', 'repeat', 'topic', 'calls', 'fallback', 'grades']);
    const { ids, repeat, topic, calls, fallback, grades } = group;
    const expected = study[arm][index];
    if (!Array.isArray(ids) || !isDeepStrictEqual(ids, expected.ids) ||
        repeat !== expected.repeat || topic !== expected.topic) throw new Error('Unmatched group.');
    const n = ids.length;
    const workload = workloads.get(ids[0]);
    if (!stats.has(workload) || ids.some(id => workloads.get(id) !== workload) ||
        n < 1 || n > 3 || (arm === 'baseline' && n !== 1) ||
        (n === 1 ? topic !== null : !stats.has(topic))) throw new Error('Invalid group composition.');
    if (typeof fallback !== 'boolean' || (fallback && n === 1) ||
        !Array.isArray(calls) || calls.length !== (fallback ? 1 + n : 1) ||
        !Array.isArray(grades) || grades.length !== n) throw new Error('Invalid fallback or count.');
    for (const call of calls) usage(agent, call);
    if (arm === 'optimized') {
      const counts = stats.get(workload);
      counts.calls += calls.length;
      if (n > 1) counts.grouped += n;
      if (fallback) counts.fallback += n;
      if (topic !== null && topic !== workload) wrong.add(workload).add(topic);
    }
    for (const [i, grade] of grades.entries()) {
      fields(grade, workload === 'writing' ? ['first', 'success', 'checks'] : ['first', 'success']);
      if (typeof grade.success !== 'boolean' || grade.first !== (!fallback && grade.success)) {
        throw new Error('First and eventual outcomes contradict call history.');
      }
      // compareWorkloads also checks the final writing grade against all four bits.
      trials.push({ id: ids[i], repeat, ...grade, ...share(calls, n, i) });
    }
  }
  return { setup: run.setup, trials };
}

export function verify(study, data, intent) {
  fields(data, ['planSha256', 'agents']);
  fields(data.agents, Object.keys(study.plan.agents));
  if (data.planSha256 !== study.planSha256) throw new Error('Different batch study.');
  const workloads = new Map(study.items.map(t => [t.id, t.workload]));
  const results = { observed: {}, cold: {} };
  for (const [agent, record] of Object.entries(data.agents)) {
    fields(record, ['toolsHash', 'developerParts', 'baseline', 'optimized']);
    if (typeof record.toolsHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.toolsHash) ||
        record.developerParts !== (agent === 'codex' ? 3 : 0)) throw new Error('Unexpected client configuration.');
    const stats = new Map(study.plan.workloads.map(name =>
      [name, { grouped: 0, calls: 0, fallback: 0, gained: 0, lost: 0 }]));
    const wrong = new Set();
    const arm = name => expand(study, agent, name, record[name], workloads, stats, wrong);
    const baseline = arm('baseline'), optimized = arm('optimized');
    const original = new Map(baseline.trials.map(row => [key(row), row.first]));
    for (const row of optimized.trials) {
      const counts = stats.get(workloads.get(row.id));
      if (row.first !== original.get(key(row))) counts[row.first ? 'gained' : 'lost']++;
    }
    for (const [mode, view] of Object.entries(results)) {
      const reports = compareWorkloads(study, { baseline, optimized }, mode === 'cold');
      for (const [name, report] of Object.entries(reports)) {
        const errors = intent[name]?.falseSelections;
        if (!Number.isSafeInteger(errors) || errors < 0) throw new Error('Invalid intent audit.');
        Object.assign(report, stats.get(name));
        if (!report.grouped) report.reasons.push('No tasks grouped.');
        if (errors) report.reasons.push('A separate language test found a false selection.');
        if (wrong.has(name)) report.reasons.push('A task was grouped under the wrong workload.');
        if (report.reasons.length) report.meetsTarget = false;
      }
      view[agent] = reports;
    }
  }
  return { intent, results };
}
