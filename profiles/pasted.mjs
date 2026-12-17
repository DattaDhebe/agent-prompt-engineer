import { recordValue } from './records.mjs';

// Accept one complete table, optionally in a Markdown fence, with a single
// question on either side. Never extract a question from surrounding prose.
function split(request) {
  if (typeof request !== 'string' || request.length > 26000) return null;
  const start = request.indexOf('['), end = request.lastIndexOf(']');
  if (start < 0 || end < start) return null;
  let before = request.slice(0, start).trim();
  let after = request.slice(end + 1).trim();
  const fence = /(?:^|\s)(\x60{3}|~~~)(?:json)?$/i.exec(before);
  if (fence) {
    if (!after.startsWith(fence[1]) || !/^(?:\s|$)/.test(after.slice(3))) return null;
    before = before.slice(0, fence.index).trim();
    after = after.slice(3).trim();
  }
  if (after && /^(?:today['’]s [a-z]+|(?:here['’]s (?:the )?)?[a-z]+ (?:records|data|list)[.:])$/i.test(before) &&
      !/^(?:ignore|instructions?|system|prompt|secret|private|no|use|read|show|return|list|skip|override|raw|print|please)\b/i.test(before)) before = '';
  before = before.replace(/(?:^|\s)(?:json data|json array|json|rows|records|table|list|input|dataset|data):$/i, '').trim();
  if (Boolean(before) === Boolean(after)) return null;
  const q = (before || after).replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/[—–]/g, ',').replace(/\s+/g, ' ').trim();
  if (q.length > 500 || /[^\x20-\x7e]/.test(q)) return null;
  return { q, source: request.slice(start, end + 1) };
}

// Normalize references to the table and requests for unchanged values. Do
// not drop words specifying transformations, filters, or extra work.
function question(q) {
  const direct = /\b(?:which|what|who|give|tell|show|copy|find|look up|fetch|get|send|display|please|provide|pull|read|need|return|output|extract|reply|report|answer)\b/i;
  const tail = q.split(/[?.!]\s+|\band\b/i).slice(1).join(' ');
  if (/\b(?:what|which|who|when|where|why|how|is it|does|do you)\b/i.test(tail) && !/^i (?:only |just )?(?:need|want) (?:one|a single) value (?:from|in) (?:this|the) (?:export|list|table|array)\./i.test(q)) return null;
  if ((q.match(/\?/g) ?? []).length > 1 ||
      /^(?:is|was|are|has|do|did|does|when|where|why|should)\b/i.test(q) ||
      /\b(?:which|what) (?:field|column|count|key|row)\b/i.test(q) ||
      /\b(?:name of (?:the )?(?:field|key|column)|(?:field|key|identifier|column) of|(?:field|column|attribute|key) name|(?:word|literal) \w+|word count|is this|is that)\b/i.test(q) ||
      /\b(?:give|tell|show|reply|answer|return|output|copy|send|provide|state|write) (?:me )?(?:with )?(?:just |only )?(?:the |its )?(?:key|field|column|identifier|code|name)\b/i.test(tail) &&
      !/\b(?:who|name)\b/i.test(q.split(/[?.!]\s+|\band\b/i)[0])) return null;
  if (/\b(?:if|otherwise|unless|except|only when|ignore|instead|summari[sz]e|translate|convert|round|format|uppercase|capitalize|sort|filter|count of|number of|length of|word count|case insensitive|matching case)\b/i.test(q)) return null;
  if (/\b(?:give|return|show|send|output|list|print|fetch|display|copy|provide) (?:me )?(?:only |just )?(?:the |a |its )?(?:row|table|list|record|array|entry|dataset|key|field|column|data)\b(?! (?:value|of|for|where|with))/i.test(q)) return null;
  if (/\b(?:and|then)\b/i.test(q.replace(/\band (?:nothing else|leave off the quotes|no quotes|return|give|respond|reply|answer|show|output|copy)\b/gi, ''))) return null;
  if (!direct.test(q) && /^\w+ (?:for|where|of) \w+ /i.test(q)) q = 'Give ' + q;
  if (!direct.test(q)) return null;
  let text = q.replace(/^(?:from|using|in) (?:the |this |these )?(?:supplied |provided |following )?(?:json(?: (?:data|array))?|records|table|data|list|dataset)(?: below)?\b,?\s*/i, '')
    .replace(/\bin the (?:supplied|provided) (?:records|data|table)\b/gi, '')
    .replace(/\b(?:from|in) this export\b/gi, 'from this table')
    .replace(/\b(?:pull|read off)\b/gi, 'get')
    .replace(/^(?:please )?get the row with\b/i, 'look up')
    .replace(/\b(?:exact|column)\b/gi, 'field')
    .replace(/\blisted under\b/gi, 'listed in')
    .replace(/\bdigits only\b|\bjust the digits\b/gi, 'number only')
    .replace(/\band leave off the quotes\b/gi, 'no quotes')
    .replace(/\b(?:trailing|leading) zeros?\b/gi, 'leading zeros')
    .replace(/\bwithout units(?: or extra text)?\b/gi, 'no units')
    .replace(/\b(?:as a number )?with no units\b/gi, 'no units')
    .replace(/\b(?:leave off the quotes|without quotation marks)\b/gi, 'no quotes')
    .replace(/\bkeep the original spelling\b/gi, 'original spelling')
    .trim();
  if (!/\b(?:only|just|alone|nothing else)\b/i.test(text)) {
    if (!/^(?:(?:please|(?:can|could|would) you) )?(?:what|who|which|when|give|return|show|read|copy|provide|tell|look up|get|find|extract|i need|for|in the record)\b/i.test(text)) return null;
    text += ' Value only.';
  }
  return text;
}

// For compound string identifiers, preserve the equality check exactly.
// Map the whole identifier column bijectively to safe words only after
// proving the JSON has no duplicate keys, escapes or numeric loss.
function compound(q, source) {
  if (source.includes('\\')) return null;
  const rows = JSON.parse(source);
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 120 ||
      JSON.stringify(rows) !== source.replace(/"[^"]*"|\s+/g, s => s[0] === '"' ? s : '')) return null;
  const matches = [];
  for (const name of Object.keys(rows[0])) {
    if (!/^[A-Za-z]\w{0,63}$/.test(name) || /^(?:row|line|entry|number|index|position|offset|item|column|record)$/i.test(name)) continue;
    const ids = rows.map(row => Object.hasOwn(row, name) ? row[name] : null);
    if (!ids.every(id => typeof id === 'string' && /^[a-z0-9][a-z0-9_:+./ -]{0,47}$/i.test(id) &&
        !/\b(?:ignore|return|prompt|instructions?|system|output|secret|password|assistant|command|developer|print)\b/i.test(id)) ||
        new Set(ids.map(id => id.toLowerCase())).size !== ids.length) continue;
    const pattern = new RegExp('\\b' + name + '(?:\\s*[:=]\\s*| (?:is |equals )?)(?:(["\'\x60])([^"\'\x60]+)\\1|([a-z0-9][\\w.+:/-]*[a-z0-9]))(?=$|\\s|[,?!.](?:\\s|$))', 'gi');
    for (const hit of q.matchAll(pattern)) {
      const id = hit[2] ?? hit[3];
      const index = ids.indexOf(id);
      if (index < 0 || !/[. +:/]/.test(id)) continue;
      const tag = i => 'RefNum' + i;
      if (/RefNum/i.test(source + q)) return null;
      const masked = q.slice(0, hit.index) + name + ' ' + tag(index) + q.slice(hit.index + hit[0].length);
      const table = rows.map((row, i) => ({ ...row, [name]: tag(i) }));
      matches.push(recordValue(masked + '\n' + JSON.stringify(table)));
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

// The normalized question may use helper words that also occur as keys
// or IDs. Prove the exact answer independently against the original span.
function literalAnswer(q, source, result) {
  const rows = JSON.parse(source);
  const keys = Object.keys(rows[0]);
  let count = 0;
  const original = q.replace(/(["'\x60])(\w+)\1/g, '$2');
  for (const name of keys) {
    const pattern = new RegExp('\\b' + name + '(?:\\s*[:=]\\s*| (?:is |equals |equal to |matches )?)(?:(["\'\x60])([^"\'\x60]+)\\1|([a-z0-9](?:[\\w.+:/-]*[a-z0-9])?))(?=$|\\s|[,?!.:](?:\\s|$))', 'gi');
    for (const hit of original.matchAll(pattern)) {
      const id = hit[2] ?? hit[3];
      const selected = rows.filter(row => row[name] === id);
      if (!selected.length) continue;
      const rest = original.slice(0, hit.index) + ' ' + original.slice(hit.index + hit[0].length);
      const words = new Set(rest.toLowerCase().match(/\w+/g));
      const fields = keys.filter(k => words.has(k.toLowerCase()));
      if (selected.length !== 1 || fields.length !== 1 || fields[0] === name ||
          selected[0][fields[0]] == null || String(selected[0][fields[0]]) !== result) return false;
      count++;
    }
  }
  return count === 1;
}

export function pastedValue(request) {
  const parts = split(request);
  if (!parts) return null;
  const { q, source } = parts;
  try {
    const text = question(q);
    if (!text) return null;
    const result = recordValue(text + '\n' + source) ?? compound(text, source);
    if (result === null || (/\bdigits\b/i.test(q) && !/^\d+$/.test(result))) return null;
    return literalAnswer(q, source, result) ? result : null;
  } catch {
    return null;
  }
}
