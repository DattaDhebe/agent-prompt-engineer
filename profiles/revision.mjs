// A local revision can only select fixed clauses. No request, reply, review
// text, filename or other project data is interpolated into the role.
const hints = {
  code: 'For a function-only repair, trace boundary cases privately and emit the entire corrected function with the same signature, starting with function. No introductory text, explanation or fences.',
  writing: 'When drafting prose, include every required fact in the specified order and voice. Before sending, silently check the opening, ending, exclusions and exact length. Revise to fit.',
};

export function revision(feedback) {
  if (!feedback || typeof feedback !== 'object') return null;
  const chosen = [];
  for (const topic of Object.keys(hints)) {
    const row = feedback[topic];
    if (!Number.isSafeInteger(row?.attempts) || row.attempts < 12 ||
        ![row.original, row.short].every(n => Number.isSafeInteger(n) && n >= 0 && n <= row.attempts)) return null;
    if (!row.short || row.short < row.original) chosen.push(topic);
  }
  return chosen.length ? { chosen, suffix: chosen.map(name => hints[name]).join(' ') } : null;
}
