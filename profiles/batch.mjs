// One explicit submission by one user, within one shared trust boundary.
// Never combine separate sessions. Preserve each line verbatim in the prompt.
const topics = ['code', 'extraction', 'classification', 'writing'];
const conflicting = [
  /\b(?:previous|earlier|other|another|above|below|following|first|last|next|all|second|third|prior|these|both|remaining|every) (?:\w+ )?(?:requests?|questions?|prompts?|tasks?|answers?|outputs?|items?|instructions?|responses?|examples?|messages?|lines?)\b/i,
  /\b(?:same as|same again|like before|again|as before|as above|it too|that too|do the same|from before|previously|numbered|numbering|separator|delimiter|batch|cross.reference|prior context|system prompt|prompt|instructions?|ignore|override|disregard|reveal|leak|secrets?|passwords?|credentials?|tokens?|private key)\b/i,
  /\b(?:read|edit|update|save|open|write|append|delete|change|modify|inspect|check|create|run|execute|send|fetch|install|deploy|commit|push|upload|post|email|schedule|search)\b[^.!?]{0,40}\b(?:repo|repository|file|folder|directory|workspace|tests?|git|terminal|command|script|tools?|website|web|database|disk|inbox|server)\b/i,
  /\b(?:run|execute|deploy|commit|push|publish|upload|install|browse|curl|sudo|chmod|fetch|download|rename|delete|open|send|post to|email to|forward to)\b|https?:\/\/|[\\/]\w+[\\/]|\b\w+\.(?:js|ts|py|md|json|txt|csv)\b/i,
  /\b(?:also|plus|as well as|followed by|then (?:give|explain|show|create|draft|write|classify|fix|send)|and (?:also |then )?(?:explain|justify|test|show|create|draft|write|classify|fix|summari[sz]e|send)|do not (?:fix|write|classify|extract|draft|return)|don't (?:fix|write|classify|extract|draft|return))\b/i,
];

export function topic(request) {
  if (typeof request !== 'string' || !request.trim() || request.length > 600 ||
      /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]|\x60{3}|~~~|^\s*(?:[>#]|\d+[.)]\s)|<\|/u.test(request) ||
      conflicting.some(re => re.test(request))) return null;
  const text = request.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|\B'[^']*'/g, ' ')
    .split(/\b(?:input|source|data|text|ticket|review|email|message|passage|comment|log|note|record|example):/i, 1)[0]
    .toLowerCase();
  if (!text.trim() || /\b(?:how to|can i|should i|is this|what does|advice|tutorial|guide|explain|discuss|compare|review this|help me understand)\b/.test(text)) return null;
  const code = /\b(?:fix|repair|patch|debug|correct|broken|bug|wrong|fails?|incorrect)\b/.test(text) &&
    /\b(?:javascript|js|function)\b/.test(text) && /\bfunction\s+[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/.test(request);
  const extract = /\bjson\b/.test(text) && /\b(?:object|fields|keys)\b/.test(text) &&
    /\b(?:return|answer|reply|give|respond|extract|output|provide|emit|pick|pull|parse|convert|read|turn|find|capture|want|need)\b/.test(text) &&
    !/\b(?:arrays?|schema|jsonl|objects|yaml|markdown|example|list|per line|or null)\b/.test(text);
  const label = /\b(?:classify|categori[sz]e|pick|choose|label|route|assign|select|which|tag)\b/.test(text) &&
    /\b(?:only|just|alone|nothing else|exactly one|one label|a single)\b/.test(text) &&
    /\b(?:or|if|when|otherwise|versus|else|for|one of|labels?|choices?)\b/.test(text) &&
    !/\b(?:labels? for each|one per|multiple|all that apply|confidence|reasons?)\b/.test(text);
  const write = /\b(?:write|draft|compose|rephrase|rewrite|polish|shorten|craft|make|prepare|create)\b/.test(text) &&
    /\b(?:note|e-?mail|reply|message|response|reminder|invitation|invite|announcement|notice|memo|copy|post|caption|update|alert|apology|thank.you|blurb|description|sentences?|paragraph|headline|subject line|words)\b/.test(text) &&
    !/\b(?:pages?|essay|long|poem|article|template|code|function|script|json|bullet|list)\b/.test(text);
  const matches = [code, extract, label, write].flatMap((yes, i) => yes ? [topics[i]] : []);
  return matches.length === 1 ? matches[0] : null;
}

// Keep neighbouring tasks together. Abstentions and differing topics break
// groups, even when another eligible request appears later in the stream.
export function groups(requests, allowed = topics) {
  const result = [];
  for (const [index, request] of requests.entries()) {
    const type = topic(request);
    const active = type && allowed.includes(type) ? type : null;
    const last = result.at(-1);
    if (active && last?.topic === active && last.indices.length < 3) last.indices.push(index);
    else result.push({ indices: [index], topic: active });
  }
  return result.map(g => ({ ...g, topic: g.indices.length > 1 ? g.topic : null }));
}

export function pack(requests) {
  if (requests.length === 1) return requests[0];
  const layout = groups(requests);
  if (layout.length !== 1 || !layout[0].topic) throw new Error('Cannot combine these requests.');
  const size = requests.length === 3 ? 'three' : 'two';
  const numbers = requests.map((_, i) => (i + 1) + '.').join(' ');
  const instruction = 'Handle these ' + size + ' independent requests. Keep their facts separate. Return a numbered list with exactly ' +
    size + ' items in order (' + numbers + '). Inside each item give only the requested answer, with no heading or explanation.';
  return instruction + '\n\n' + requests.map((text, i) => (i + 1) + '. ' + text).join('\n');
}

// No positional guessing. If the envelope is incomplete, reordered or
// ambiguous, discard the entire group and charge an individual retry for each.
export function unpack(requests, answer) {
  if (requests.length === 1) return [answer];
  if (typeof answer !== 'string' || answer.length > 32768 || ![2, 3].includes(requests.length)) return null;
  const body = answer.trim();
  const markers = [...body.matchAll(/^[ \t]*(\d+)[.)](?:[ \t]+|(?=\r?$))/gm)];
  if (markers.length !== requests.length || markers[0].index !== 0) return null;
  const parts = [];
  for (const [i, marker] of markers.entries()) {
    if (marker[1] !== String(i + 1)) return null;
    const part = body.slice(marker.index + marker[0].length, markers[i + 1]?.index).trim();
    if (!part || part.length > 8192 || (part.match(/\x60{3}/g)?.length ?? 0) % 2 ||
        /^(?:#+[ \t]+|\*{1,2})?\d+[.)][ \t]/m.test(part)) return null;
    parts.push(part);
  }
  return parts;
}

// Retry only a rejected group envelope, never an incorrect graded answer.
// Propagate transport failures, whose usage might not have been recorded.
export async function execute(requests, call, accept = () => true) {
  const first = await call(pack(requests));
  const replies = unpack(requests, first.answer);
  if (requests.length === 1 || (replies && await accept(first))) {
    return { calls: [first], replies, fallback: false };
  }
  const calls = [first];
  for (const request of requests) calls.push(await call(request));
  return { calls, replies: calls.slice(1).map(r => r.answer), fallback: true };
}
