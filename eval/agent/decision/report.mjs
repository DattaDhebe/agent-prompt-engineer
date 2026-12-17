import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { readCalls } from '../mixed/report.mjs';
import { compareWorkloads, measure } from '../report.mjs';
import { audit, file, protocol } from './run.mjs';

const arms = ['baseline', 'optimized'];
const usage = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const json = value => JSON.stringify(value, null, 2) + '\n';

function fields(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())) throw new Error('Unexpected report fields.');
}

function validate(frozen, agent, run) {
  fields(run, ['setup', 'trials']);
  fields(run.setup, usage);
  validateUsage(agent, run.setup, true);
  if (!Array.isArray(run.trials) || run.trials.length !== frozen.schedule.length - 1) {
    throw new Error('Incomplete trials.');
  }
  for (const [index, row] of run.trials.entries()) {
    fields(row, ['id', 'repeat', ...usage, 'first', 'success']);
    validateUsage(agent, row, false);
    const task = frozen.schedule[index + 1];
    if (row.id !== task.id || row.repeat !== task.repeat ||
        typeof row.first !== 'boolean' || row.first !== row.success) throw new Error('Unmatched single attempt.');
  }
}

// All paired attempts count towards cost and overall accuracy. Variation on
// unchanged requests must never conceal a loss on those actually rewritten.
function changes(study, { baseline, optimized }) {
  let matched = 0, gained = 0, lost = 0, selectedGains = 0, selectedLosses = 0;
  const delta = Array(study.baseline.plan.repeats).fill(0);
  for (const [index, before] of baseline.trials.entries()) {
    const after = optimized.trials[index];
    const change = Number(after.first) - Number(before.first);
    if (change > 0) gained++;
    if (change < 0) lost++;
    if (study.baseline.schedule[index + 1].request !== study.optimized.schedule[index + 1].request) {
      matched++;
      if (change > 0) selectedGains++;
      if (change < 0) selectedLosses++;
      delta[before.repeat - 1] += change;
    }
  }
  return { matched, gained, lost, selectedGains, selectedLosses, declined: delta.some(n => n < 0) };
}

export async function verify(study, data) {
  fields(data, ['planSha256', 'agents']);
  fields(data.agents, Object.keys(study.baseline.plan.agents));
  if (data.planSha256 !== study.planSha256) throw new Error('Different protocol.');
  const intent = await audit();
  const results = { observed: {}, cold: {} };
  for (const [agent, record] of Object.entries(data.agents)) {
    fields(record, ['toolsHash', 'developerParts', ...arms]);
    if (typeof record.toolsHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.toolsHash) ||
        record.developerParts !== (agent === 'codex' ? 3 : 0)) throw new Error('Unexpected client configuration.');
    for (const arm of arms) validate(study[arm], agent, record[arm]);
    const { baseline, optimized } = record;
    const { declined, ...stats } = changes(study, record);
    for (const [name, view] of Object.entries(results)) {
      const reports = compareWorkloads(study.baseline, { baseline, optimized }, name === 'cold');
      const report = reports.classification;
      Object.assign(report, stats);
      if (intent.falseSelections) report.reasons.push('A separate language test found a false selection.');
      if (!stats.matched) report.reasons.push('No request changed.');
      else if (stats.selectedGains <= stats.selectedLosses) report.reasons.push('No net accuracy gain on selected requests.');
      if (declined) report.reasons.push('First-attempt accuracy declined on selected requests in at least one repeat.');
      if (report.reasons.length) report.meetsTarget = false;
      view[agent] = reports;
    }
  }
  return { intent, results };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await readText(new URL('results.json', import.meta.url))));
}

async function main() {
  const action = process.argv[2];
  if (action === 'verify') return console.log(json(await published()));
  if (action !== 'score') throw new Error('Use report.mjs score|verify');
  const study = await protocol();
  const data = { planSha256: study.planSha256, agents: {} };
  for (const agent of Object.keys(study.baseline.plan.agents)) {
    for (const arm of arms) {
      const run = await readCalls(study[arm], agent, file(agent, arm));
      const { toolsHash } = run;
      const developerParts = run.warmup.call.developerParts ?? 0;
      const record = data.agents[agent] ??= { toolsHash, developerParts };
      if (toolsHash !== record.toolsHash || developerParts !== record.developerParts) {
        throw new Error('Different tools or instructions across arms.');
      }
      // The shared collector also computes delivery alternatives. Grade only
      // the raw reply and export only the verified usage and pass flags.
      record[arm] = await measure(study.baseline.items, run, []);
    }
  }
  const { results } = await verify(study, data);
  await writeFile(join(local, 'decision-results.local.json'), json(data), { flag: 'wx', mode: 0o600 });
  for (const [agent, { classification: r }] of Object.entries(results.observed)) {
    console.log(agent, r.baseline.first, r.optimized.first, r.matched, r.gained, r.lost, r.savings, r.meetsTarget);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
