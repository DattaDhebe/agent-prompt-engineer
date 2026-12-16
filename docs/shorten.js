'use strict';

// Return reviewable spans in the original string's UTF-16 coordinates.
// A false negative is preferable to changing a literal or a user's data.
function suggestEdits(source) {
  if (typeof source !== 'string' || !source.trim()) return [];
  const edits = [];
  const verbs = new Set((
    'add analyse analyze answer apply assess audit avoid build calculate check choose classify clean ' +
    'collect compare compile complete convert copy correct count create debug define describe design ' +
    'detect develop display draft edit ensure evaluate explain extract filter find fix format generate ' +
    'give group help identify implement improve include keep label limit list make merge organize parse ' +
    'plan prepare present preserve prevent print prioritize produce provide rank read recommend reduce ' +
    'remove report respond return review revise rewrite save select send share shorten show simplify ' +
    'solve sort split suggest summarise summarize tell test translate understand use validate verify write'
  ).split(' '));
  const substitutions = {
    'in order to': 'to',
    'in the event that': 'if',
    'for the purpose of': 'for',
    'due to the fact that': 'because',
    'at this point in time': 'now',
    'in a concise manner': 'concisely',
  };

  // Mask spans with one barrier per code unit. Spaces would join unrelated words.
  // Unclosed delimiters conservatively protect the remainder of the input.
  const close = { '“': '”', '‘': '’', '{': '}', '[': ']' };
  const open = /`+|~{3,}|["“‘{\[]|(?<![\p{L}\p{N}])'/gu;
  let text = '';
  let cursor = 0;
  for (let m; (m = open.exec(source));) {
    const delimiter = close[m[0]] || m[0];
    let end = open.lastIndex;
    while ((end = source.indexOf(delimiter, end)) !== -1) {
      if (source[end - 1] !== '\\' && !(delimiter === "'" && /[a-z]/i.test(source[end + 1] || ''))) break;
      end += delimiter.length;
    }
    end = end < 0 ? source.length : end + delimiter.length;
    text += source.slice(cursor, m.index) + '\0'.repeat(end - m.index);
    cursor = open.lastIndex = end;
  }
  text += source.slice(cursor);

  const header = /(?:^|\s)\**(?:inputs?|data|context|examples?|samples?|text|document|transcript|notes|source|logs?|output|records?|payload|code)(?:\s+\d+)?\**(?:\s*:|$)|<[\w!/]/i;
  const preamble = /(?:^ {0,3}|[.!?][ \t]+)((?:i (?:would like|want|need) you to(?: please)?|(?:could|would|can) you please|please make sure (?:that )?you|please) +([a-z]+))(?=\s|$|[.,!?])/gi;
  const wording = new RegExp('(?<![\\p{L}\\p{N}_./-])(?:' +
    Object.keys(substitutions).join('|') + ')(?![\\p{L}\\p{N}_/-])', 'giu');

  // Stop at a data section. Its contents need not have delimiters or indentation.
  for (const { 0: line, index } of text.matchAll(/[^\r\n]+/g)) {
    const boundary = line.search(header);
    const instruction = boundary < 0 ? line : line.slice(0, boundary);
    if (!/^(?: {4}|\t|\s*(?:>|#|\/\/|\||---))/.test(instruction)) {
      for (const m of instruction.matchAll(preamble)) {
        const verb = m[2];
        if (!verbs.has(verb.toLowerCase())) continue;
        const end = index + m.index + m[0].length;
        const start = end - m[1].length;
        // Preserve the question form rather than leaving a question mark on an imperative.
        const question = /^(?:could|would|can) you please/i.test(m[1]) &&
          /^[^.!?]*\?/.test(instruction.slice(end - index));
        const replacement = question ? m[1].replace(/ please +/i, ' ') : verb[0].toUpperCase() + verb.slice(1);
        edits.push({ start, end, replacement, reason: 'Shorten the request' });
      }
      for (const m of instruction.matchAll(wording)) {
        const phrase = m[0].toLowerCase();
        const next = instruction.slice(m.index + m[0].length).match(/^ +([a-z]+)\b/i)?.[1]?.toLowerCase();
        if (phrase === 'in order to' && !verbs.has(next)) continue;
        if (phrase === 'for the purpose of' && !next?.endsWith('ing')) continue;
        const start = index + m.index;
        let replacement = substitutions[phrase];
        if (m[0] === phrase.toUpperCase()) replacement = replacement.toUpperCase();
        else if (m[0].slice(1) === phrase.slice(1) && m[0][0] !== phrase[0]) {
          replacement = replacement[0].toUpperCase() + replacement.slice(1);
        }
        else if (m[0] !== phrase) continue;
        edits.push({ start, end: start + m[0].length, replacement, reason: 'Use a shorter phrase' });
      }
    }
    if (boundary >= 0) break;
  }
  return edits.sort((a, b) => a.start - b.start);
}
