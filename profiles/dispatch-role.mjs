// Only append fixed instructions, never user-provided values. The model
// receives the complete original text, constraints and sources separately.
const hints = {
  code: 'For this repair, silently trace the supplied JavaScript on ordinary and boundary inputs. Keep the function signature and return the complete corrected function alone. Do not call a tool or describe the fix.',
  extraction: 'Use the source as evidence. Confirm the requested keys, values and data types against it. Deliver exactly the requested JSON object.',
  classification: 'Match the evidence to the stated rules, including exceptions. Copy exactly one permitted label, preserving case and spelling.',
  writing: 'Draft for the requested reader. Silently list every required fact and exclusion. Use every required detail in the text. When given a word range, aim for the middle, count the draft and revise to fit. Check headings, opening and ending. Deliver the finished text alone.',
};

export function dispatchHint(topic) {
  return Object.hasOwn(hints, topic) ? hints[topic] : '';
}
