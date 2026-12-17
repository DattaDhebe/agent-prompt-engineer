import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { compare } from '../brief/report.mjs';
import { price } from '../prefix/report.mjs';
import { validateUsage } from '../common/client.mjs';
import { protocol, readRuns, source, identity, usage } from './run.mjs';

const counts = { sessions: 2, verifiedExits: 4, confirmed: 2, replayRejected: 2, crossTopicRejected: 1,
  abortReset: 1, scriptInvalidated: 1, lockInvalidated: 1, environmentInvalidated: 1 };

// Check exact commands against the fixture contract, independent of the
// learner and selector. No ignored prose or other executable suggestions.
export function correct(topic, answer) {
  const text = answer.trim();
  if (topic === 'test') return ['npm test', 'npm run test', 'npm t'].includes(text);
  return topic === 'build' && text === 'npm run build';
}

export function verify(study, data) {
  const { plan, planSha256, schedule, items, language } = study;
  if (!same(Object.keys(data).sort(), ['counts', 'planSha256', 'rows']) ||
      data.planSha256 !== planSha256 || !same(counts, data.counts) ||
      !Array.isArray(data.rows) || data.rows.length !== schedule.length) throw new Error('Changed protocol or observations.');
  const item = id => items.find(t => t.id === id);
  for (const [i, row] of data.rows.entries()) {
    const task = schedule[i];
    const warm = task.id === 'warmup';
    const expected = { ...identity(study, task), ...usage(row), ...(warm ? {} : { first: row.first }) };
    if (!same(expected, row) || (!warm && typeof row.first !== 'boolean')) throw new Error('Unexpected public fields or order.');
    validateUsage(task.agent, row, warm, false);
  }
  const results = { observed: {}, cold: {} };
  for (const [mode, clients] of Object.entries(results)) {
    const rates = { ...plan.rates };
    if (mode === 'cold') rates.cacheRead = rates.cacheWrite = rates.input;
    for (const agent of Object.keys(plan.agents)) {
      const setups = Array.from({ length: plan.repeats }, () => ({}));
      const tasks = [];
      for (const row of data.rows.filter(t => t.agent === agent)) {
        if (row.id === 'warmup') setups[row.repeat - 1][row.arm] = price(row, rates);
        else tasks.push({ ...row, success: row.first, topic: row.selected });
      }
      clients[agent] = {};
      for (const topic of ['test', 'build']) {
        const ids = items.filter(t => t.topic === topic).map(t => t.id);
        const rows = tasks.filter(t => ids.includes(t.id));
        const report = compare({ ids, rates, repeats: plan.repeats, uses: plan.uses }, rows, setups);
        const selected = rows.filter(t => t.selected);
        const originals = rows.filter(t => t.arm === 'baseline' && selected.some(u => t.id === u.id));
        const screen = language.commands[topic];
        report.selectedPasses = { original: originals.filter(t => t.first).length,
          learned: selected.filter(t => t.first).length, attempts: selected.length };
        report.numericPass = report.meetsTarget && !report.inconclusive;
        if (!selected.length || tasks.some(t => t.selected && t.selected !== item(t.id).topic) ||
            screen.wrong || 2 * screen.hits < screen.eligible) {
          report.meetsTarget = false;
          report.reasons.push('Command selection missed its predeclared check.');
        }
        clients[agent][topic] = report;
      }
    }
  }
  return results;
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'score') {
    const study = await protocol();
    const { rows, counts: actual } = await readRuns(study);
    const ledger = { planSha256: study.planSha256, counts: actual,
      rows: rows.map(({ answer, ...row }) => row.id === 'warmup' ? row :
        { ...row, first: correct(study.items.find(t => t.id === row.id).topic, answer) }) };
    verify(study, ledger);
    const json = '{\n  "planSha256": "' + ledger.planSha256 + '",\n  "counts": ' + JSON.stringify(actual) +
      ',\n  "rows": [\n' + ledger.rows.map(t => '    ' + JSON.stringify(t)).join(',\n') + '\n  ]\n}\n';
    if (!same(ledger, JSON.parse(json))) throw new Error('Unexpected serialization.');
    await writeFile(new URL('results.json', import.meta.url), json, { flag: 'wx' });
  } else if (process.argv[2] !== 'verify') throw new Error('Use score or verify.');
  const results = await published();
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [topic, r] of Object.entries(groups)) {
      console.log(agent, topic, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget);
    }
  }
}
