// Limit delivery to requests that spell out an exclusive, flat object
// contract. Never use a reference answer, guess a value or reserialize JSON.
const exclusive = /\b(?:give(?: me)?|send(?: me)?|return|respond|reply|provide|output|print|produce|emit|answer)(?: with)? (?:only|just|solely|exactly one)\b/i;
const conflict = /\b(?:also|as well|in addition|(?<!\.)csv|summari[sz]e|describe|log|comment|no json|not|except|avoid|skip|or else|backticks?|wrap\w*|enclos\w*|(?:json|code) block|fenced|code snippet|more than|optional|delimiters?|alternatively|array\w*|objects|schema|example|template|code block|markdown|fences?|preamble|summary|reason\w*|explanation|commentary|explain|also|with a note|then|multiple|per (?:item|row|record)|alternativ\w*|tutorial|prompt|instruction\w*|quoted|rewrite|i(?:gnore|nstead)|otherwise|either|do not|never|unless|ndjson|jsonl|yaml|xml|table|append|file named|write (?:a|to)|save|function|script|program)\b/i;

export function typedFields(request) {
  if (typeof request !== 'string' || request.length > 4096 ||
      /[^\x20-\x7e]|["\x60{}<>]|(?:^|\s)'/.test(request) || !exclusive.test(request) ||
      conflict.test(request) || !/\bjson\b(?!\.)/i.test(request.replace(/\b[\w/-]+\.json\b/gi, ''))) return null;
  const start = request.search(exclusive);
  if (/\b(?:data|source|input|message|customer|record|document|note|payload|transcript|ticket|review|text|email|article|passage|excerpt|report|receipt|content|description|quote|invoice|feedback)s?\s*:/i.test(request.slice(0, start))) return null;
  const end = request.slice(start).trimEnd().replace(/\.$/, '');
  if (!/\bjson\b/i.test(end) || !/^[^.!?]*$/.test(end) ||
      /\b(?:and|plus|or) (?:give|return|print|include|provide|write|output|show|list|add)\b/i.test(request)) return null;
  const fields = new Map();
  const pattern = /\b([a-zA-Z][a-zA-Z0-9_]{0,48}) (?:\((?:(?:ISO|YYYY-MM-DD|decimal|numeric|short|case-sensitive|plain) )?(string|number|boolean|integer)([^()]{0,62})\)|as (?:an? )?(string|number|boolean|integer)\b)/gi;
  let cursor = 0;
  for (const m of end.matchAll(pattern)) {
    const between = end.slice(cursor, m.index);
    if (cursor ? !/^(?:,? (?:and )?| (?:including|preserving|with) (?:any |the |all )?leading (?:zeroes|zeros|digits), )$/i.test(between)
      : !/(?:\b(?:with|containing|including|only|keys|fields|properties)(?: exactly)?|:) $/i.test(between)) return null;
    const name = m[1], type = (m[2] ?? m[4]).toLowerCase();
    if (fields.has(name) || /^(?:constructor|prototype|toJSON)$/i.test(name) ||
        (m[3] && !(type === 'string' && /^,? (?:with|preserving|keep|including) (?:all |any )?leading (?:zeros|zeroes)$/i.test(m[3])))) return null;
    fields.set(name, type);
    cursor = m.index + m[0].length;
  }
  return cursor === end.length && fields.size >= 2 && fields.size <= 12 ? fields : null;
}

// Never drop arbitrary prose, especially refusals or uncertainty. Accept
// only a small set of standalone headings and optional Markdown fences.
const heading = /^(?:(?:here (?:is|are)|here['’]s) (?:the |your )?(?:requested )?)?(?:(?:final )?(?:result|answer|output)|json(?: (?:object|output|result|response))?)[:.]?$/i;
export function finalObject(request, answer) {
  if (typeof answer !== 'string' || answer.length > 8192) return answer;
  const fields = typedFields(request);
  if (!fields) return answer;
  const text = answer.trim();
  const from = text.indexOf('{');
  if (from < 1 || from > 2048 || text.indexOf('{', from + 1) >= 0 || !/\n[ \t]*$/.test(text.slice(0, from))) return answer;
  const before = text.slice(0, from);
  const fence = /(?:^|\n)\x60{3}(?:json)?[ \t]*\r?\n[ \t]*$/i.exec(before);
  const prose = fence ? before.slice(0, fence.index) : before;
  if (prose.trim() && !heading.test(prose.trim())) return answer;
  const tail = text.slice(from);
  if (fence && !/\r?\n\x60{3}$/.test(tail)) return answer;
  const body = fence ? tail.replace(/\r?\n\x60{3}$/, '') : tail;
  try {
    const result = JSON.parse(body);
    if (!result || Array.isArray(result) || typeof result !== 'object' ||
        Object.keys(result).length !== fields.size) return answer;
    // Count quoted keys separately because JSON.parse accepts duplicate keys.
    const tokens = [...body.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)];
    if (tokens.filter(t => t[1]).length !== fields.size) return answer;
    for (const [key, type] of fields) {
      const value = result[key];
      if (!Object.hasOwn(result, key) || (type === 'integer' ? !Number.isSafeInteger(value) :
          typeof value !== type || type === 'number' && !Number.isFinite(value))) return answer;
    }
    return body;
  } catch {
    return answer;
  }
}
