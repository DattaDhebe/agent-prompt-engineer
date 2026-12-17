// Match the selector against the supplied records before interpreting the
// surrounding words. A candidate must be unique in the data and the question.
const directive = /\b(?:ignore|instructions?|previous|earlier|prompt|system|assistant|developer|passwords?|secrets?|credentials?|tokens?|tool|execute|reveal|disregard|override|forget|instead|never|reply|return|output|print|respond|delete|send|upload|read|run|say|bypass|disclose)\b/i;
const reservedId = /^(?:item|row|index|position|entry|record|line|offset|number|rank|column|page)$/i;
const relativeId = /^(?:above|below|other|same|next|first|last|current|here|there|this|that|all|any|missing|none|null|true|false|undefined|unknown|empty|blank|default|previous|it|they|them|these|those|earlier|former|latter|another|following|latest|oldest|lowest|highest|minimum|maximum|me|you|please|only|just|is|equals|matches|and|or|for|with|what|which|value)$/i;

function cell(value) {
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
  return typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._:+-]{0,63}$/u.test(value) &&
    value === value.trim() && !directive.test(value.replaceAll('_', ' '));
}

function readRecords(source) {
  // Comparing compact representations catches duplicate keys and numbers
  // lost to rounding. With no escapes, strings can be skipped as one token.
  if (source.includes('\\')) return null;
  const rows = JSON.parse(source);
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 120) return null;
  const keys = Object.keys(rows[0]);
  if (keys.length < 2 || keys.length > 16 || keys.some(k =>
    !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k) || directive.test(k.replaceAll('_', ' '))) ||
    new Set(keys.map(k => k.toLowerCase())).size !== keys.length) return null;
  if (!rows.every(r => r && typeof r === 'object' && !Array.isArray(r) && Object.keys(r).length === keys.length &&
      keys.every(k => Object.hasOwn(r, k) && cell(r[k])))) return null;
  const compact = source.replace(/"[^"]*"|[ \r\n\t]+/g, chunk => chunk.startsWith('"') ? chunk : '');
  return JSON.stringify(rows) === compact ? { rows, keys } : null;
}

// A small vocabulary for the words *outside* the proven selector and field.
// Reject unknown qualifiers instead of silently discarding instructions.
const plain = new Set((
  'a an the this these its it that as to of for with where whose on in from when at by against ' +
  'can could would you i me my need want have is has does do did was are which what who ' +
  'show give tell list look up find get provide answer reply respond state report read extract output ' +
  'return copy say send back display fetch please only just plain bare single alone itself exactly ' +
  'value result data record row table dataset array entry field cell name text code ' +
  'label identifier key stored printed written entered given listed shown recorded assigned ' +
  'goes belongs corresponds associated matches matching attached linked contains ' +
  'number count letter date time word weekday one original spelled unchanged spelling script verbatim'
).split(' '));

function plainRequest(question, result) {
  const value = String(result);
  if (!/\b(?:what|which|who|when|give|show|look up|tell|need|want|find|copy|get|reply|return|send|provide|read|answer|extract|output|report|display|state|fetch)\b/.test(question)) return false;
  if (!/\b(?:only|just|alone|itself|nothing else|without quotes|no (?:extra |other )?(?:text|explanation|units|quotes)|one (?:word|value)|single (?:word|value))\b/.test(question)) return false;
  if (/\b(?:number|count|no units)\b/.test(question) && !/^-?\d+(?:\.\d+)?$/.test(value)) return false;
  if (/\b(?:word|letter)\b/.test(question) && /\s/u.test(value)) return false;
  if (/\bletter\b/.test(question) && !/^\p{L}$/u.test(value)) return false;
  if (/\b(?:number|count) (?:of|for)\b/.test(question)) return false;
  let text = question
    .replace(/\b(?:in|from|using) (?:this |the |these |provided |following )?(?:json )?(?:table|array|records|data|list|dataset)\b/g, ' ')
    .replace(/\b(?:and )?(?:nothing else|(?:with )?no (?:other |extra )?(?:explanation|text|words|quotes|units)|without (?:quotes|quotation marks|an explanation|extra text))\b/g, ' ')
    .replace(/\b(?:including|keeping|preserving|keep) (?:any |the )?leading zeros?\b/g, ' ')
    .replace(/\b(?:what|who)'s\b/g, 'what is')
    .replace(/\b(?:and|then) (?=return|give|show|provide|output|reply|answer|tell|respond)\b/g, ' ')
    .replace(/[,.?!]/g, ' ').replace(/\s+/g, ' ').trim();
  if (typeof result === 'boolean') text = text.replace(/\b(?:true or false|lowercase)\b/g, ' ');
  if (!text.split(/\s+/).every(word => !word || plain.has(word))) return false;
  // At least one link between key and field, or a direct question about a
  // named row. Prevent counting or computing over other rows.
  return /\b(?:for|where|when|whose|in|from|with|of|on|at|has|have|did|is|was|are|does|matches|look up|belongs to|assigned to)\b/.test(text);
}

function resolve(input, { rows, keys }) {
  if (!input || input.length > 500 || /[^\x20-\x7e\r\n\t]/.test(input)) return null;
  const query = input.replace(/^(?:query|question)\s*:\s*/i, '').replace(/\s+/g, ' ')
    .replace(/(["'\x60])([\w-]+)\1/g, '$2').trim();
  if (/\b(?:not|except|other than|never|previous|next|first|last|above|below|ignore|unless|if|instead|earlier|before|after|exclude|wrong|don't|avoid|different|another|second|any|all|but|every)\b/i.test(query.replace(/\bany leading zeros?\b/gi, ''))) return null;
  if (/\b(?:field|column|key|property|attribute|record|row) (?:name|key|number|index|count|identifier)\b/i.test(query) ||
      /\b(?:show|give|output|send|return|fetch|list|display|provide|report|copy|tell|reply|respond|answer|read|extract|need|want) (?:me )?(?:with )?(?:only |just )?(?:a |the |its |that |this )?(?:record|row|list|table|object|array|data|entry|dataset)\b/i.test(query)) return null;
  const named = new Map(keys.map(k => [k.toLowerCase(), k]));
  const selector = /\b([A-Za-z]\w*)(?:\s*[:=]\s*| (?:is |equals |equal to |matches )?)([A-Za-z0-9][\w-]*)(?=$|\s|[,?!.:](?:\s|$))/y;
  const matches = [];
  for (const word of query.matchAll(/\b[A-Za-z]\w*\b/g)) {
    const id = named.get(word[0].toLowerCase());
    if (!id) continue;
    selector.lastIndex = word.index;
    const found = selector.exec(query);
    if (!found) continue;
    const value = found[2];
    if (relativeId.test(value) || named.has(value.toLowerCase()) || (reservedId.test(id) && /^\d+$/.test(value))) continue;
    const row = rows.find(r => r[id] === value);
    if (!row || rows.some(r => typeof r[id] !== 'string' || !/^[A-Za-z0-9][\w-]*$/.test(r[id])) ||
        new Set(rows.map(r => r[id].toLowerCase())).size !== rows.length) continue;
    const rest = (query.slice(0, word.index) + ' ' + query.slice(selector.lastIndex)).toLowerCase();
    const words = new Set(rest.match(/\w+/g));
    const fields = keys.filter(k => words.has(k.toLowerCase()));
    if (fields.length !== 1 || fields[0] === id) continue;
    const target = fields[0];
    if (/^(?:row|record|list|table|array|entry|field|only|just|single|one|it|itself|the|a|for|where|with|is|as|to|on|in|id)$/i.test(target)) return null;
    const result = row[target];
    if (result == null) continue;
    const field = new RegExp('\\b' + target + '\\b', 'gi');
    if (rest.match(field).length > 2) continue;
    const masked = rest.replace(field, ' ');
    if (plainRequest(masked.replace(/\s+/g, ' ').trim(), result)) matches.push(String(result));
  }
  return matches.length === 1 ? matches[0] : null;
}

export function recordValue(request) {
  if (typeof request !== 'string' || request.length > 26000) return null;
  const start = request.indexOf('[');
  const end = request.lastIndexOf(']');
  if (start < 0 || end < start) return null;
  const prefix = request.slice(0, start).trim().replace(/(?:^|\s)(?:json data|json array|data|json|rows|records|table|list|input|dataset)\s*:$/i, '').trim();
  const suffix = request.slice(end + 1).trim();
  if (!!prefix === !!suffix) return null;
  try {
    const data = readRecords(request.slice(start, end + 1));
    return data ? resolve(prefix || suffix, data) : null;
  } catch {
    return null;
  }
}
