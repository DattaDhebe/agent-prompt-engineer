// Experimental. Inspect only this turn, without running the supplied code.
const reminder = 'Privately trace a counterexample and a normal case. Fix the faulty logic. ' +
  'Return only the complete corrected function with the requested signature. No tools, patches or explanation.';

// Require a single named declaration at the end of the request. Ignore braces
// in string literals. Unclear boundaries, helpers and comments defer the turn.
function split(text) {
  const fence = text.split('```');
  if (fence.length !== 1 && (fence.length !== 3 || fence[2].trim())) return null;
  const tag = fence.length === 3 ? /^(js|javascript)?[ \t]*\n/i.exec(fence[1]) : null;
  if (fence.length === 3 && !tag) return null;
  const source = tag ? fence[1].slice(tag[0].length).trim() : text;
  const start = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(([\w$,\s]*)\)\s*\{/.exec(source);
  if (!start || (tag ? start.index !== 0 : !/[:\n][ \t]*$/.test(source.slice(0, start.index)))) return null;
  const body = source.slice(start.index + start[0].length).trim().replace(/;$/, '').trimEnd();
  if (!body.endsWith('}')) return null;
  const code = body.slice(0, -1).replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '');
  if (/["'`]|\/[/\*]|=>|\b(?:function|class)\b/.test(code)) return null;
  let depth = 0;
  for (const c of code) {
    if (c === '{') depth++;
    if (c === '}' && --depth < 0) return null;
  }
  if (depth) return null;
  return { head: tag ? fence[0] : source.slice(0, start.index), js: Boolean(tag?.[1]), name: start[1], params: start[2] };
}

const conflicts = [
  /\b(?:also|instead|plus|alternatively|otherwise|unless|along with|as well as|followed by|not only|not just)\b/,
  /\b(?:tests?|diff|patch|tools?|terminal|file|repository|repo|commit|project|workspace|imports?|helper functions?|functions|typescript|python|json|xml|markdown|fences?)\b/,
  /\b(?:explain|explanations?|why|reasons?|reasoning|notes?|commentary|describe|discuss|review|compare|translate|summari[sz]e|prompt|examples?|template|quote|quoted|instructions?|ignore|override|previous|earlier|above)\b/,
  /\b(?:tell|teach|write|draft|show|evaluate|demonstrate|illustrate|list|create|generate|how to|should i|if possible|if you|if i|whether|include|append|separate)\b/,
  /\bfunction [\w$]+\s*\(/,
  /\b(?:no need|do not|don't|must not|should not|never|avoid|without|skip|not)\b[^.!?;]*\b(?:fix|fixed|correct|corrected|repair|repaired|return|reply|respond|give|provide|send|output|change|modify|write|need|want)\b/,
  /\b(?:and|or|then|but) (?:add|run|save|print|edit|update)\b/,
  /\b(?:message|log|transcript|data|task description|comment|ticket|text|input|request|user|assistant|system)\s*:/,
];

const delivery = /\b(?:(?:only|just) )?(?:give|send|return|provide|output|reply|respond|want|need)(?: (?:me|with|only|just|the|a|one|single|full|complete|corrected|fixed|repaired|standalone|javascript|js|code|for)){0,9} function(?: (?:only|alone|and nothing else|as plain javascript|in plain javascript|in your reply|in javascript)){0,2}(?=[.!?,;:]|$)/g;

export function repairRequest(request) {
  if (typeof request !== 'string' || request.length > 8192 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|~~~/.test(request)) return request;
  const parts = split(request.replaceAll('\r\n', '\n').trim());
  if (!parts || /[“”"`‘]|\B'|^\s*[>|]|<\/?\w|\/\/|\/\*/m.test(parts.head)) return request;
  const head = parts.head.replace(/\bfunction\s+([\w$]+)\s*\(([\w$,\s]*)\)/gi, (match, name, params) =>
    name === parts.name && params.replace(/\s/g, '') === parts.params.replace(/\s/g, '') ? 'function' : match)
    .toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ').trim()
    .replace(/\b(?:no|without) (?:any )?(?:explanation|commentary|markdown|imports|code fences|prose|extra text)(?: (?:or|and) (?:explanation|markdown|imports|code fences))?\b/g, '').trim();
  if (!parts.js && !/\b(?:js|javascript)\b/.test(head)) return request;
  if (!/\b(?:fix|fixed|repair|repaired|debug|corrected|correct (?:my|this|the))\b/.test(head) ||
      conflicts.some(rule => rule.test(head))) return request;
  const asks = [...head.matchAll(delivery)];
  return asks.length === 1 && /\b(?:only|just|alone|nothing else)\b/.test(asks[0][0]) &&
    /^[.!?,;: ]*$/.test(head.slice(asks[0].index + asks[0][0].length))
    ? request + '\n\n' + reminder : request;
}
