import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind, compareWorkloads, measure } from '../report.mjs';
import { readCalls, record, verify as verifyMixed } from '../mixed/report.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { cacheFile, controlFile, protocol } from './run.mjs';

const json = value => JSON.stringify(value, null, 2) + '\n';
const form = join(local, 'cache-review.local.json');
const units = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const fields = (value, keys) => {
  if (!isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())) throw new Error('Unexpected public field.');
};

// Claude shares the mixed baseline. Codex gets a separate control run with
// the same child-only Git transfer restrictions as its treatment arm.
export async function verify({ original, control, stable }, baseline, data) {
  await verifyMixed(original, baseline);
  fields(data, ['planSha256', 'baselineSha256', 'controlSha256', 'codexControl', 'agents']);
  if (data.planSha256 !== stable.planSha256 || data.baselineSha256 !== original.planSha256 ||
      data.controlSha256 !== control.planSha256) {
    throw new Error('Different study.');
  }
  fields(data.agents, Object.keys(stable.plan.agents));
  const results = { observed: {}, cold: {} };
  function validate(agent, run) {
    const reference = baseline.agents[agent];
    fields(run, ['toolsHash', 'developerParts', 'setup', 'trials']);
    if (run.toolsHash !== reference.toolsHash || run.developerParts !== reference.developerParts ||
        run.trials.length !== reference.trials.length) throw new Error('Unmatched client or schedule.');
    fields(run.setup, units);
    validateUsage(agent, run.setup, true);
    for (const [i, row] of run.trials.entries()) {
      const task = stable.schedule[i + 1];
      const writing = stable.items.find(t => t.id === task.id).workload === 'writing';
      fields(row, [...units, 'id', 'repeat', 'first', 'success', ...(writing ? ['checks'] : [])]);
      validateUsage(agent, row, false);
      if (task.id !== row.id || task.repeat !== row.repeat || row.first !== row.success) throw new Error('Unmatched trial.');
    }
  }
  validate('codex', data.codexControl);
  for (const [agent, run] of Object.entries(data.agents)) {
    validate(agent, run);
    const reference = agent === 'codex' ? data.codexControl : baseline.agents[agent];
    const trials = reference.trials.map(({ topic, changed, delivered, deliveredChecks, ...row }) => row);
    const arms = { baseline: { setup: reference.setup, trials }, optimized: run };
    for (const [name, view] of Object.entries(results)) {
      const reports = compareWorkloads(stable, arms, name === 'cold');
      for (const r of Object.values(reports)) {
        if (r.optimized.cacheRead <= r.baseline.cacheRead) {
          r.meetsTarget = false;
          r.reasons.push('No increase in cache reads.');
        }
      }
      view[agent] = reports;
    }
  }
  return results;
}

export async function published() {
  const read = async name => JSON.parse(await readText(new URL(name, import.meta.url)));
  return verify(await protocol(), await read('../mixed/results.json'), await read('results.json'));
}

async function main() {
  const action = process.argv[2];
  if (action === 'verify') return console.log(json(await published()));
  if (!['blind', 'score'].includes(action)) throw new Error('Use report.mjs blind|score|verify');
  const study = await protocol();
  const { original, stable, control } = study;
  const codex = await readCalls(control, 'codex', controlFile);
  const agents = Object.keys(stable.plan.agents);
  const runs = [];
  for (const agent of agents) {
    const base = await readCalls(original, agent);
    const output = { ...base, trials: base.trials.map(row => ({ ...row, answer: row.delivery.text })) };
    const reused = await readCalls(stable, agent, cacheFile(agent));
    runs.push({ agent, base, output, reused });
  }
  // One blinded form shares the same grade for identical answers to a task.
  const initial = blind(stable.items, [codex, ...runs.flatMap(r => [r.base, r.output, r.reused])]);
  if (action === 'blind') {
    await writeFile(form, json(initial), { flag: 'wx', mode: 0o600 });
    return console.log('Distinct answers to review', initial.length);
  }
  const reviews = JSON.parse(await readText(form));
  if (!isDeepStrictEqual(reviews.map(r => ({ ...r, checks: '' })), initial)) throw new Error('Changed review content.');
  const baseline = { planSha256: original.planSha256, agents: {} };
  const data = { planSha256: stable.planSha256, baselineSha256: original.planSha256,
    controlSha256: control.planSha256, codexControl: { toolsHash: codex.toolsHash,
      developerParts: codex.warmup.call.developerParts, ...await measure(control.items, codex, reviews) }, agents: {} };
  for (const { agent, base, reused } of runs) {
    baseline.agents[agent] = await record(original, base, reviews);
    data.agents[agent] = { toolsHash: reused.toolsHash, developerParts: reused.warmup.call.developerParts ?? 0,
      ...await measure(stable.items, reused, reviews) };
  }
  await verify(study, baseline, data);
  await writeFile(join(local, 'mixed-results.local.json'), json(baseline), { mode: 0o600 });
  await writeFile(join(local, 'cache-results.local.json'), json(data), { mode: 0o600 });
  console.log('Validated mixed and cache results.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
