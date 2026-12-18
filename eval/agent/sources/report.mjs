import { isDeepStrictEqual as same } from 'node:util';
import { selectSource } from '../../../profiles/source-context.mjs';
import { record as recordWorkspace, verify as verifyWorkspace } from '../workspace/report.mjs';

// All files in the frozen inventory are eligible. The expected answer source
// is used only to audit a selection made from the request and filenames.
function checkedReference(item, arm, actual, published) {
  const path = arm === 'baseline' ? null : selectSource(item.request, Object.keys(item.files));
  let local = null;
  let audit = null;
  if (path !== null) {
    if (!Object.hasOwn(item.files, path)) throw new Error('Source outside the approved inventory.');
    const bytes = Buffer.byteLength(item.files[path]);
    local = { path, bytes };
    audit = { bytes, correct: path === item.source };
  }
  if (!same(actual, published ? audit : local)) throw new Error('Mismatched source reference.');
  return audit;
}

// The workspace grader accepts reads through its action list. Present the
// verified local read only to that grader, never as a model tool in evidence.
// Code still needs an actual write and the saved file must pass the tests.
const countsAsRead = (item, ref) => item.workload !== 'code' && ref?.correct && ref.bytes > 0;

function forTrials(study, blocks, visit) {
  for (const [i, block] of blocks.entries()) {
    for (const [j, trial] of block.trials.entries()) {
      const item = study.items.find(t => t.id === study.blocks[i].schedule[j].id);
      visit(trial, item, study.blocks[i], i, j);
    }
  }
}

function project(study, blocks, published) {
  const copy = structuredClone(blocks);
  forTrials(study, copy, (trial, item, { arm }) => {
    const ref = checkedReference(item, arm, trial.reference, published);
    if (published) delete trial.reference;
    else trial.reference = ref;
    if (countsAsRead(item, ref)) {
      trial.tools = structuredClone(trial.tools);
      trial.tools.push({ tool: 'read_file', ok: true, bytes: ref.bytes });
    }
  });
  return copy;
}

export async function record(study, runs, panel) {
  const copy = project(study, runs, false);
  const evidence = await recordWorkspace(study, copy, panel);
  forTrials(study, evidence.blocks, (trial, item, _, i, j) => {
    trial.reference = copy[i].trials[j].reference;
    if (countsAsRead(item, trial.reference)) trial.tools.pop();
  });
  return evidence;
}

function activity({ tools, reference }) {
  const used = (...names) => tools.some(t => t.ok && t.bytes > 0 && names.includes(t.tool));
  const read = used('read_file', 'search');
  return {
    attached: Number(reference !== null), sourceBytes: reference?.bytes ?? 0,
    wrongSource: Number(reference?.correct === false), modelReads: Number(read),
    noLookup: Number(!read && !reference?.correct), edited: Number(used('write_file')),
  };
}

export function verify(study, evidence) {
  const copy = project(study, evidence.blocks, true);
  const report = verifyWorkspace(study, { ...evidence, blocks: copy });
  const wrong = new Set();
  forTrials(study, evidence.blocks, (trial, item, { agent, arm, repeat }) => {
    const stats = activity(trial);
    if (stats.wrongSource) wrong.add(agent);
    for (const band of Object.values(report.results)) {
      const group = band[agent][item.workload];
      for (const total of [group[arm], group.byRepeat[repeat - 1][arm]]) {
        // Keep raw MCP activity separate. Source text is already metered
        // through model input and never incurs another inference or fee.
        if (countsAsRead(item, trial.reference)) {
          total.tools--;
          total.toolCounts.read_file--;
          total.bytes -= stats.sourceBytes;
        }
        for (const [k, n] of Object.entries(stats)) total[k] = (total[k] ?? 0) + n;
      }
    }
  });
  for (const agent of wrong) {
    report.qualifies[agent] = false;
    for (const band of Object.values(report.results)) {
      for (const group of Object.values(band[agent])) {
        for (const section of [group, ...group.byRepeat]) {
          section.meetsTarget = false;
          section.reasons.push('This agent attached an incorrect source during the study.');
        }
      }
    }
  }
  return report;
}
