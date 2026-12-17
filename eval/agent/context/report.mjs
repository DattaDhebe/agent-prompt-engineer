import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { chooseGuide } from '../../../profiles/context.mjs';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind, compareWorkloads, measure } from '../report.mjs';
import { contextSize, loadTrials, sections, study } from './run.mjs';

const arms = ['baseline', 'optimized'];
const keys = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = obj => JSON.stringify(obj, null, 2) + '\n';

function fields(obj, names) {
  if (!isDeepStrictEqual(Object.keys(obj).sort(), [...names].sort())) throw new Error('Unexpected fields.');
}

function usage(row, limit) {
  if (row.cacheRead !== 0 || row.cacheWrite !== 0 || row.extraCost !== 0 || row.input <= 0 || row.output <= 0 ||
      row.input + row.output >= limit) throw new Error('Expected a complete cold-cache trial.');
}

// Rebuild the public chart only from allowlisted numeric results. Recompute
// selection using the unlabelled request before consulting the grading metadata.
export function evaluate(frozen, records, { chargeCalibration = false } = {}) {
  fields(records, ['planSha256', 'agents']);
  if (records.planSha256 !== frozen.planSha256) throw new Error('Mismatched protocol.');
  const { plan, items, guide, schedule } = frozen;
  fields(records.agents, Object.keys(plan.agents));
  const results = {};
  for (const [agent, record] of Object.entries(records.agents)) {
    fields(record, ['toolsHash', 'arms']);
    if (typeof record.toolsHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.toolsHash)) {
      throw new Error('Missing tool evidence.');
    }
    fields(record.arms, arms);
    for (const arm of arms) {
      const series = record.arms[arm];
      fields(series, ['setup', 'trials']);
      fields(series.setup, keys);
      usage(series.setup, contextSize(plan, agent));
      const expected = schedule.filter(row => row.agent === agent && row.arm === arm && row.repeat);
      if (series.trials.length !== expected.length) throw new Error('Incomplete series.');
      for (const [i, row] of series.trials.entries()) {
        const { id, repeat, request } = expected[i];
        const selected = chooseGuide(guide.trimEnd(), request, sections(plan, arm, request)).topic;
        if (row.id !== id || row.repeat !== repeat || row.route !== selected || row.success !== row.first) {
          throw new Error('Unexpected trial, route or retry.');
        }
        const writing = items.find(t => t.id === id).workload === 'writing';
        fields(row, ['id', 'repeat', 'route', 'first', 'success', ...keys, ...(writing ? ['checks'] : [])]);
        usage(row, contextSize(plan, agent));
      }
    }
    const groups = compareWorkloads(frozen, record.arms);
    if (chargeCalibration) {
      // A new project pays for both sets of calibration calls. Compare with
      // simply doing the work on the full guide without any calibration.
      const usage = Object.values(record.arms).flatMap(run => [run.setup, ...run.trials]);
      const zero = Object.fromEntries(keys.map(k => [k, 0]));
      const total = Object.fromEntries(keys.map(k => [k, usage.reduce((sum, row) => sum + row[k], 0)]));
      const deployed = compareWorkloads(frozen, {
        baseline: { ...record.arms.baseline, setup: zero },
        optimized: { ...record.arms.optimized, setup: total },
      });
      for (const key of plan.workloads) {
        if (!groups[key].meetsTarget) {
          deployed[key].meetsTarget = false;
          deployed[key].reasons.push('The paired trial did not meet the target.');
        }
        groups[key] = deployed[key];
      }
    }
    for (const [name, report] of Object.entries(groups)) {
      const ids = items.filter(item => item.workload === name).map(item => item.id);
      const trials = record.arms.optimized.trials.filter(row => ids.includes(row.id));
      report.selected = trials.filter(t => t.route === name).length;
      report.misrouted = trials.filter(t => t.route && t.route !== name).length;
      const unrelated = record.arms.optimized.trials.some(t => t.route === name && !ids.includes(t.id));
      if (unrelated || report.misrouted || !report.selected) {
        report.meetsTarget = false;
        report.reasons.push(unrelated || report.misrouted ? 'A request used the wrong section.' : 'No reference was omitted.');
      }
    }
    results[agent] = groups;
  }
  return results;
}

export async function report(action, frozen, directory = local) {
  if (!['blind', 'score'].includes(action)) throw new Error('Choose blind or score.');
  const { rows, tools } = await loadTrials(frozen, directory);
  if (rows.length !== frozen.schedule.length) throw new Error('Collection is incomplete.');
  const runs = [];
  for (const agent of Object.keys(frozen.plan.agents)) {
    for (const arm of arms) {
      const [warmup, ...trials] = rows.filter(t => t.agent === agent && t.arm === arm);
      runs.push({ agent, arm, warmup, trials: trials.map(r => ({ ...r, route: r.call.topic })) });
    }
  }
  const form = join(directory, 'context-review.local.json');
  const initial = blind(frozen.items, runs);
  if (action === 'blind') {
    await writeFile(form, json(initial), { flag: 'wx', mode: 0o600 });
    console.log(initial.length, 'distinct writing responses to review.');
    return;
  }
  const reviews = initial.length ? JSON.parse(await readText(form)) : [];
  if (!isDeepStrictEqual(reviews.map(r => ({ ...r, checks: '' })), initial)) {
    throw new Error('Only checks can change.');
  }
  const records = { planSha256: frozen.planSha256, agents: {} };
  for (const run of runs) {
    const record = records.agents[run.agent] ??= { toolsHash: tools[run.agent], arms: {} };
    record.arms[run.arm] = await measure(frozen.items, run, reviews);
  }
  const reports = evaluate(frozen, records, { chargeCalibration: frozen.plan.private === true });
  for (const [agent, groups] of Object.entries(reports)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.selected, r.baseline.first, r.optimized.first, r.savings,
        r.meetsTarget ? 'pass' : r.reasons.join(' '));
    }
  }
  await writeFile(join(directory, 'context-measurements.local.json'), json(records), { mode: 0o600 });
  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  study().then(frozen => report(process.argv[2], frozen))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
