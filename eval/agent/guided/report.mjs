import { isDeepStrictEqual as same } from 'node:util';
import { categories } from '../checked/diagnose.mjs';
import { verifyAttempts } from '../desk/account.mjs';
import { record as grade } from '../desk/report.mjs';

const pending = row => row.status === 'unmetered';
const dense = rows => Array.isArray(rows) && Object.keys(rows).length === rows.length &&
  Object.keys(rows).every((key, i) => key === String(i));

// Keep the failure category in public evidence. Only the older accounting
// function needs a view with this one field removed.
function accountingBlocks(study, blocks) {
  if (!dense(blocks) || blocks.length !== study.blocks.length) throw new Error('Missing blocks.');
  return blocks.map((block, i) => {
    const { schedule } = study.blocks[i];
    if (!dense(block.trials) || block.trials.length !== schedule.length) throw new Error('Missing attempts.');
    const trials = block.trials.map((row, j) => {
      const id = schedule[j].id;
      if (row.id !== id) throw new Error('Unexpected attempt order.');
      if (!pending(row)) return row;
      const { calls, problem } = row;
      if (!categories.includes(problem) || !same(row, { id, status: 'unmetered', calls, problem })) {
        throw new Error('Invalid provider failure record.');
      }
      return { id, status: 'unmetered', calls };
    });
    return { ...block, trials };
  });
}

export async function record(study, runs, panel) {
  // Rejected streams have no answer to grade. Restore each failed attempt
  // at its original position before accounting for calls or computing rates.
  const blocks = accountingBlocks(study, runs);
  const reduced = study.blocks.map((block, i) => ({
    ...block, schedule: block.schedule.filter((_, j) => !pending(blocks[i].trials[j])),
  }));
  const completed = blocks.map(({ trials }) => ({ trials: trials.filter(row => !pending(row)) }));
  const data = await grade({ ...study, blocks: reduced }, completed, panel);
  for (const [i, block] of data.blocks.entries()) {
    let next = 0;
    block.trials = runs[i].trials.map(row => pending(row) ? structuredClone(row) : block.trials[next++]);
  }
  verify(study, data);
  return data;
}

function count(total, arm, item, trial) {
  if (!Object.hasOwn(total, 'initialInput')) {
    Object.assign(total, { initialInput: 0, guided: 0, wrong: 0, guidedPassed: 0 });
  }
  const first = trial.calls[0];
  if (!first) total.initialInput = null;
  else if (total.initialInput !== null) total.initialInput += first.input + first.cacheRead + first.cacheWrite;
  if (arm !== 'optimized' || item.selected === null) return;
  total.guided++;
  if (item.selected !== item.workload) total.wrong++;
  if (trial.pass) total.guidedPassed++;
}

function disqualify(view, reason) {
  view.meetsTarget = false;
  view.inconclusive = true;
  view.reasons.push(reason);
}

export function verify(study, data) {
  const items = new Map(study.items.map(item => [item.id, item]));
  for (const { selected } of study.items) {
    if (![null, 'code', 'extraction', 'classification', 'writing'].includes(selected)) {
      throw new Error('Missing or invalid guide selection.');
    }
  }
  // verifyAttempts also validates completed trials, vote ownership and the
  // frozen schedule. Selection comes only from the protocol's request audit.
  const blocks = accountingBlocks(study, data.blocks);
  const report = verifyAttempts(study, { ...data, blocks });
  for (const band of Object.values(report.results)) {
    for (const { agent, arm, repeat, trials } of blocks) {
      for (const trial of trials) {
        const item = items.get(trial.id);
        const group = band[agent][item.workload];
        count(group[arm], arm, item, trial);
        count(group.byRepeat[repeat - 1][arm], arm, item, trial);
      }
    }
    for (const [agent, groups] of Object.entries(band)) {
      for (const group of Object.values(groups)) {
        if (group.optimized.wrong) {
          report.qualifies[agent] = false;
          for (const view of [group, ...group.byRepeat]) {
            disqualify(view, 'A guide for the wrong workload was selected.');
          }
        }
        for (const repeat of group.byRepeat) {
          if (repeat.optimized.guided) continue;
          report.qualifies[agent] = false;
          disqualify(repeat, 'No guide was selected.');
          disqualify(group, 'No guide was selected in repeat ' + repeat.repeat + '.');
        }
      }
    }
  }
  return report;
}
