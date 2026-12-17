import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { compare } from '../brief/report.mjs';
import { reviewPanel, record, price } from '../prefix/report.mjs';
import { validate as verifyFields } from '../route/report.mjs';
import { validateUsage } from '../common/client.mjs';
import { stable } from '../route/client.mjs';
import { selection } from './client.mjs';
import { source, protocol, readBlock } from './run.mjs';

const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'dispatch-review-' + i + '.local.json'));

export function verify(study, data) {
  // Reuse the fixed-role checks for header, votes, grades, charges and task
  // order. Verify actual role/path use per turn before normalizing the extra
  // selection fields to the previous report schema.
  const clean = structuredClone(data);
  for (const [i, b] of clean.blocks.entries()) {
    const block = study.blocks[i];
    if ('compact' in b || 'stable' in b || b.setup.topic !== undefined) throw new Error('Unexpected block metadata.');
    validateUsage(block.agent, b.setup, true, false);
    for (const [j, t] of b.trials.entries()) {
      const topic = selection(study, block, block.schedule[j + 1].request);
      if (t.topic !== topic || t.stable !== (block.agent === 'codex' && !!topic)) throw new Error('Incorrect activation.');
      validateUsage(block.agent, t, false, !!topic);
      delete t.topic;
      delete t.stable;
    }
    b.compact = block.arm === 'compact';
    b.stable = stable(block);
  }
  verifyFields(study, clean);
  const { items, plan } = study;
  const results = { observed: {}, cold: {} };
  for (const mode of Object.keys(results)) {
    const rates = { ...plan.rates };
    if (mode === 'cold') rates.cacheRead = rates.cacheWrite = rates.input;
    for (const agent of Object.keys(plan.agents)) {
      const rows = [];
      const costs = Array.from({ length: plan.repeats }, () => ({}));
      for (const block of data.blocks.filter(b => b.agent === agent)) {
        const { repeat, setup, trials } = block;
        const arm = block.arm === 'small' ? 'baseline' : 'optimized';
        costs[repeat - 1][arm] = price(setup, rates);
        for (const t of trials) rows.push({ ...t, arm, first: t.delivered, success: t.delivered });
      }
      results[mode][agent] = Object.fromEntries(plan.workloads.map(key => {
        const ids = items.filter(t => t.workload === key).map(t => t.id);
        const report = compare({ ids, uses: plan.uses, repeats: plan.repeats, rates },
          rows.filter(t => ids.includes(t.id)), costs);
        const chosen = rows.filter(t => t.arm === 'optimized' && ids.includes(t.id) && t.topic);
        const selected = new Set(chosen.map(t => t.id));
        const subset = rows.filter(t => t.arm === 'baseline' && selected.has(t.id));
        const passes = group => group.filter(t => t.first).length;
        report.selected = { attempts: chosen.length, before: passes(subset), after: passes(chosen) };
        if (!chosen.length) report.reasons.push('No changes selected on this workload.');
        if (study.audit.wrong) report.reasons.push('Incorrect task selection on the held-out suite.');
        for (const { repeat } of report.byRepeat) {
          if (passes(chosen.filter(t => t.repeat === repeat)) < passes(subset.filter(t => t.repeat === repeat))) {
            report.reasons.push('First-pass accuracy dropped on selected tasks in repeat ' + repeat + '.');
          }
        }
        if (report.reasons.length) report.meetsTarget = false;
        return [key, report];
      }));
    }
  }
  const qualifies = Object.fromEntries(Object.keys(plan.agents).map(agent =>
    [agent, Object.values(results).every(view => Object.values(view[agent]).every(r => r.meetsTarget && !r.inconclusive))]));
  return { results, qualifies, audit: study.audit };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

async function main(action) {
  if (action === 'verify') return console.log(json(await published()));
  if (!['blind', 'score'].includes(action)) throw new Error('Use blind, score or verify.');
  const study = await protocol();
  const runs = await Promise.all(study.blocks.map(b => readBlock(study, b)));
  const original = blind(study.items, runs);
  const save = (path, data) => writeFile(path, json(data), { flag: 'wx', mode: 0o600 });
  if (action === 'blind') {
    for (const path of forms) await save(path, original);
    return console.log('Distinct writing answers to review', original.length);
  }
  const reviews = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await record(study, runs, reviewPanel(original, reviews));
  for (const [index, b] of data.blocks.entries()) {
    delete b.attribution;
    const { warmup } = runs[index];
    for (const [j, t] of b.trials.entries()) {
      const original = runs[index].trials[j];
      t.topic = original.topic;
      t.stable = original.stable;
    }
    b.modelDigest = warmup.runtime.digest;
  }
  const { results } = verify(study, data);
  await save(join(local, 'dispatch-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
