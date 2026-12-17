// Resolve one scalar from a pasted table. This module never reads files,
// earlier requests, model output or expected answers.
const unsafe = /\b(?:ignore|instructions?|previous|earlier|prompt|system|role|command|assistant|developer|secret|password|credentials?|tokens?|tool|execute|reveal|disregard|override|forget|instead|never|reply|return|output|print|respond|delete|send|upload|read|run|say)\b/i;
const relative = /^(?:above|below|other|same|next|first|last|current|here|there|this|that|all|any|missing|none|null|true|false|undefined|unknown|empty|blank|default|previous|it|they|them|these|those|earlier|former|latter|another|following|latest|oldest|lowest|highest|minimum|maximum|me|you|please|only|just|is|equals|matches)$/i;
const position = /^(?:row|index|position|entry|record|line|offset|number|rank|column|page)$/i;
const dataLabel = /^(?:data|json|rows|records|table|list|input|dataset|json data|json array)\s*:\s*/i;

function scalar(value) {
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
  return typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._:+-]{0,63}$/u.test(value) &&
    value === value.trim() && !unsafe.test(value.replaceAll('_', ' '));
}

function table(source) {
  // Remove whitespace between JSON tokens only. No escapes, nested data,
  // duplicate properties, numeric rounding or implicit coercions.
  if (source.includes('\\')) return null;
  const rows = JSON.parse(source);
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 120) return null;
  const keys = Object.keys(rows[0]);
  if (keys.length < 2 || keys.length > 16 ||
      !keys.every(k => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k) && !unsafe.test(k.replaceAll('_', ' '))) ||
      new Set(keys.map(k => k.toLowerCase())).size !== keys.length) return null;
  for (const r of rows) {
    if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).length !== keys.length ||
        !keys.every(k => Object.hasOwn(r, k) && scalar(r[k]))) return null;
  }
  const compact = source.replace(/"[^"]*"|[ \r\n\t]+/g, token => token.startsWith('"') ? token : '');
  return JSON.stringify(rows) === compact ? { rows, keys } : null;
}

// Check the question independently from the contents of the matching row.
// % is the requested field and @ is one explicit equality. Both are internal
// markers disallowed in the original question.
function intent(question) {
  let text = question.toLowerCase().replace(/\bwhat's\b/g, 'what is')
    .replace(/[,.?!]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/\b(?:only|just|alone|nothing else|no (?:quotes|explanation)|without (?:quotes|quotation marks)|single value)\b/.test(text)) return false;
  text = text
    .replace(/\b(?:and )?(?:(?:with )?no|without|leave off the) (?:double )?(?:quotation marks|quotes|explanation|extra text)\b/g, ' ')
    .replace(/\b(?:and )?nothing else\b/g, ' ')
    .replace(/\b(?:exactly as (?:written|shown|stored)|including (?:any )?leading zeros?|keep the original spelling|exactly including case|case[- ]sensitive)\b/g, ' ')
    .replace(/\b(?:in|from|using) (?:this|the|these|the following) (?:json )?(?:data|records|table|list|rows|array|dataset)\b/g, ' ')
    .replace(/\b(?:please|(?:can|could|would) you|just|only|alone|the|its|a single)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();

  // Consume at most one output directive. A second requested field or
  // transformation must not be interpreted as a formatting preference.
  text = text.replace(/ (?:and )?(?:(?:reply with|respond with|answer with|i need|give me|return|output|send|show|provide|say) )?(?:that )?(?:value|number|text|answer|result|plain text)$/, '');
  if (text.split('%').length === 3) {
    text = text.replace(/ (?:and )?(?:reply with|respond with|answer with|give me|return|output|provide|say) %$/, '');
  }
  const parts = text.split(/([%@])/);
  if (parts.length !== 5) return false;
  const [, a, middle, b] = parts;
  const before = parts[0].trim();
  const between = middle.trim();
  const after = parts[4].trim();
  const asks = /^(?:what is|which|what|what does|tell me|give(?: me)?|show(?: me)?|provide|return|output|find|get(?: me)?|look up|read|i (?:need|want)|fetch|extract|report)(?: (?:value of|value for))?$/;
  if (a === '%' && b === '@') {
    return asks.test(before) &&
      /^(?:(?:is (?:listed|shown|stored)|say|on row) )?(?:for|where|when|with|matches|belongs to|goes with|corresponds to|associated with)(?: (?:record|row|entry) (?:with|where|whose))?$/.test(between) &&
      /^(?:exactly)?$/.test(after);
  }
  if (a === '@' && b === '%') {
    const query = between.replace(/^(?:and |then )/, '');
    // Limit optional nouns to record types. Arbitrary words here can turn
    // a report of a problem into an apparent lookup request.
    const prefix = before.replace(/\b(?:row|record|entry|item|object|book|ticket|order|shipment|product|device|customer|invoice|account|reservation|user|package|flight)\b/, '#');
    return /^(?:(?:for|with|where|when|look up|find|given)(?: # (?:with|where|whose))?|i have (?:a|an) # with)$/.test(prefix) &&
      asks.test(query) && /^(?:is (?:listed|shown)|for it)?$/.test(after);
  }
  return false;
}

function resolve(question, { rows, keys }) {
  if (!question || question.length > 500 || /[^\x20-\x7e\r\n\t]/.test(question) || /[%@#]/.test(question)) return null;
  const text = question.replace(/^(?:question|query)\s*:\s*/i, '').replace(/[ \r\n\t]+/g, ' ').trim()
    .replace(/(["'\x60])([\w-]+)\1/g, '$2');
  if (/\b(?:not|never|do not|none|nope|except|other|unless|if|before|after|previous|prior|earlier|instead|skip|avoid|exclude|don't|isn't|aren't|cannot|above|below|next|last|first|ignore|wrong|different|alternatively|but|or)\b/i.test(text)) return null;
  const names = new Map(keys.map(k => [k.toLowerCase(), k]));
  const selector = /\b([A-Za-z]\w*)(?:\s*[:=]\s*| (?:is |equals |matches )?)([\w-]+)(?=$|\s|[,?!.:](?:\s|$))/y;
  const hits = [];
  // Inspect overlapping selector candidates, including ones immediately
  // preceded by other words. Never infer an omitted key from a matching cell.
  for (const m of text.matchAll(/\b[A-Za-z]\w*\b/g)) {
    const id = names.get(m[0].toLowerCase());
    if (!id || position.test(id)) continue;
    selector.lastIndex = m.index;
    const match = selector.exec(text);
    if (!match || match.index !== m.index) continue;
    const value = match[2];
    if (relative.test(value) || names.has(value.toLowerCase()) || !/^[A-Za-z0-9]/.test(value)) continue;
    const masked = text.slice(0, m.index) + '@' + text.slice(selector.lastIndex);
    for (const target of keys) {
      if (target === id) continue;
      const pattern = new RegExp('\\b' + target + '\\b', 'gi');
      if (intent(masked.replace(pattern, '%'))) hits.push({ id, target, value });
    }
  }
  if (hits.length !== 1) return null;
  const { id, target, value } = hits[0];
  if (id.toLowerCase() === 'item' && /^\d+$/.test(value)) return null;
  const ids = rows.map(row => row[id]);
  if (ids.some(v => typeof v !== 'string' || !/^[A-Za-z0-9][\w-]*$/.test(v)) ||
      new Set(ids).size !== ids.length ||
      (new Set(ids.map(v => v.toLowerCase())).size !== ids.length && !/\b(?:including case|case[- ]sensitive)\b/i.test(text))) return null;
  const result = rows.find(row => row[id] === value)?.[target];
  if (result == null || (/\bnumber\b/i.test(text) && typeof result !== 'number')) return null;
  return String(result);
}

export function lookup(request) {
  if (typeof request !== 'string' || request.length > 26000) return null;
  const start = request.indexOf('[');
  const end = request.lastIndexOf(']');
  if (start < 0 || end < start) return null;
  const prefix = request.slice(0, start).trim();
  const suffix = request.slice(end + 1).trim();
  const question = suffix ? (!prefix.replace(dataLabel, '') && suffix) :
    prefix.replace(/(?:^|\s)(?:data|json|rows|records|table|list|input|dataset|json data|json array)\s*:$/i, '').trim();
  if (!question || question.length > 500) return null;
  try {
    const data = table(request.slice(start, end + 1));
    return data ? resolve(question, data) : null;
  } catch {
    return null;
  }
}
