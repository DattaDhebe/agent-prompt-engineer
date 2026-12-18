import { validInventory } from '../../../profiles/approved-files.mjs';
import { selectNamed } from '../../../profiles/named-file.mjs';

export function inspectSelection(examples) {
  if (!Array.isArray(examples) || examples.length !== 80 ||
      new Set(examples.map(t => t.request)).size !== examples.length) throw new Error('Invalid audit size.');
  const tally = { requested: 0, correct: 0, missed: 0, wrong: 0, controls: 0, unwanted: 0 };
  for (const item of examples) {
    const { request, approved, expected } = item;
    if (typeof request !== 'string' || !request.trim() || !validInventory(approved) ||
        !(expected === null || approved.includes(expected)) ||
        Object.keys(item).sort().join() !== 'approved,expected,request') throw new Error('Invalid intent example.');
    const selected = selectNamed(request, approved);
    if (expected === null) {
      tally.controls++;
      if (selected !== null) tally.unwanted++;
    } else {
      tally.requested++;
      if (selected === null) tally.missed++;
      else if (selected === expected) tally.correct++;
      else tally.wrong++;
    }
  }
  if (tally.requested !== 32 || tally.controls !== 48) throw new Error('Unbalanced intent audit.');
  return { tally, eligible: tally.correct > 0 && tally.wrong === 0 && tally.unwanted === 0 };
}

// One false selection blocks the attachment on both clients. The short
// role alone never receives a file and is evaluated independently.
export function decision({ selection }, reports) {
  return Object.fromEntries(Object.entries(reports).map(([name, report]) => [name, name === 'role'
    ? report : { ...report, selection, qualifies: Object.fromEntries(Object.entries(report.qualifies)
      .map(([agent, passed]) => [agent, passed && selection.eligible])) }]));
}
