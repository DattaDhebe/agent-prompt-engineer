import { taskAdvice } from '../../../profiles/task-hook.mjs';

export const selectTask = request => taskAdvice(request)?.topic ?? null;

const topics = ['code', 'extraction', 'classification', 'writing'];

// This screen runs after the selector is frozen. A missed opportunity
// leaves the native setup active. A wrong choice blocks rollout.
export function inspectSelection(examples) {
  if (!Array.isArray(examples) || examples.length !== 96 ||
      new Set(examples.map(t => t.request)).size !== examples.length) throw new Error('Invalid audit size.');
  const tally = Object.fromEntries([...topics, 'controls'].map(k =>
    [k, { requests: 0, correctGuide: 0, unchanged: 0, wrong: 0 }]));
  for (const item of examples) {
    const { request, topic } = item;
    if (typeof request !== 'string' || !request.trim() || !(topic === null || topics.includes(topic)) ||
        Object.keys(item).sort().join() !== 'request,topic') throw new Error('Invalid audit example.');
    const choice = taskAdvice(request);
    const selected = choice?.topic ?? null;
    const group = tally[topic ?? 'controls'];
    group.requests++;
    if (selected === null) group.unchanged++;
    else if (selected === topic && choice.fromFile === (topic !== 'code' && group.requests > 6)) group.correctGuide++;
    else group.wrong++;
  }
  const eligible = topics.every(t => tally[t].correctGuide >= 6) && Object.values(tally).every(t => !t.wrong);
  if (topics.some(t => tally[t].requests !== 12) || tally.controls.requests !== 48) {
    throw new Error('Unbalanced guide audit.');
  }
  return { tally, eligible };
}

export function decision(study, report) {
  // The intent audit is separate from the measured trial scores. Never
  // silently remove an unchanged fallback or an incorrect selection.
  const { selection } = study;
  const sources = study.items.every(t => {
    const selected = taskAdvice(t.request);
    return !selected || selected.fromFile === (t.workload !== 'code' && !t.inline);
  });
  return {
    ...report, selection, sources,
    qualifies: Object.fromEntries(Object.entries(report.qualifies)
      .map(([agent, passed]) => [agent, passed && selection.eligible && sources])),
  };
}
