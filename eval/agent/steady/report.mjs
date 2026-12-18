import { isDeepStrictEqual as same } from 'node:util';
import { typedFields } from '../../../profiles/answer-object.mjs';
import { deliverSteady, selectSteady } from '../../../profiles/steady.mjs';
import { assess } from '../report.mjs';
import { record as grade, verify as score } from '../guided/report.mjs';

function checkDelivery(item, arm, trial) {
  if (arm !== 'optimized' || trial.status !== 'complete' || trial.empty !== false ||
      item?.workload !== 'extraction' || item.file || item.selected !== 'extraction' ||
      selectSteady(item.request) !== 'extraction' || !typedFields(item.request)) {
    throw new Error('Invalid delivery candidate.');
  }
}

export async function record(study, runs, panel) {
  const items = new Map(study.items.map(item => [item.id, item]));
  const copies = structuredClone(runs);
  const changed = [];
  for (const [i, block] of copies.entries()) {
    const { arm, schedule } = study.blocks[i];
    if (!same(block, { trials: block.trials })) throw new Error('Unexpected ledger fields.');
    for (const [j, row] of block.trials.entries()) {
      if (row.status === 'unmetered') continue;
      const { id, status, calls, tools, answer } = row;
      if (!same(row, { id, status, calls, tools, answer }) || id !== schedule[j].id ||
          typeof answer !== 'string') throw new Error('Unexpected trial fields.');
      const item = items.get(id);
      // A code ledger contains the saved file.
      if (arm !== 'optimized' || status !== 'complete' || item.file || item.workload === 'code') continue;
      row.answer = deliverSteady(schedule[j].request, answer);
      if (row.answer !== answer) changed.push({ i, j, item, answer });
    }
  }
  // Delivery is finished before grading. Never try both answers and keep
  // the better grade. The no-delivery comparison requires a failed original.
  const data = await grade(study, copies, panel);
  for (const { i, j, item, answer } of changed) {
    const block = data.blocks[i];
    const trial = block.trials[j];
    checkDelivery(item, block.arm, trial);
    if ((await assess(item, answer, panel)).success) throw new Error('Delivery changed a correct answer.');
    trial.delivered = true;
  }
  verify(study, data);
  return data;
}

export function verify(study, data) {
  if (study.plan.repeats !== 4) throw new Error('Expected four repeats.');
  const items = new Map(study.items.map(item => [item.id, item]));
  const copy = structuredClone(data);
  const changed = new Set();
  for (const { arm, trials } of copy.blocks) {
    for (const trial of trials) {
      if (!Object.hasOwn(trial, 'delivered')) continue;
      if (trial.delivered !== true) throw new Error('Invalid delivery marker.');
      checkDelivery(items.get(trial.id), arm, trial);
      delete trial.delivered;
      changed.add(trial);
    }
  }
  // The frozen validator sees all other public fields, including each
  // original charge, tool event, status and required lookup.
  const report = score(study, copy);
  for (const band of Object.values(report.results)) {
    for (const { agent, arm, repeat, trials } of copy.blocks) {
      for (const trial of trials) {
        const group = band[agent][items.get(trial.id).workload];
        for (const view of [group, group.byRepeat[repeat - 1]]) {
          const total = view[arm];
          total.delivered ??= 0;
          total.recovered ??= 0;
          if (changed.has(trial)) {
            total.delivered++;
            if (trial.pass) total.recovered++;
          }
        }
      }
    }
  }
  for (const trial of changed) trial.grade = trial.pass = false;
  return { ...report, raw: score(study, copy) };
}
