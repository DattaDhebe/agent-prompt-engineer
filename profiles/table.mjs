// A lookup over literal user-supplied data. The recognizer has no access to
// expected answers, project files, previous turns or model replies.
const key = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const reserved = /\b(?:previous|earlier|ignore|instructions?|system|role|prompt|secrets?|tokens?|password|reveal|override|execute|tool|command|delete|send|upload|run|instead|assistant|developer|forget|disregard|return|reply|output|print|never|also|except|otherwise)\b/i;

function scalar(value) {
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
  return typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,47}$/u.test(value) &&
    value === value.trim() && !reserved.test(value.replaceAll('_', ' '));
}

const suffix = /(?:[.?!,] | )(?:please )?(?:(?:reply with|respond with|give me|return|provide|output|show|answer with|say) )?(?:(?:only|just) (?:the )?(?:value|answer|result)|(?:the )?(?:value|answer|result) only)(?:,? (?:without quotes|no quotes|nothing else))?[.!]?$/i;
const field = String.raw`(?:the )?(\w+)`;
const selector = String.raw`(?:the )?(\w+)(?: is | equals | = |: | )([A-Za-z0-9_-]+)`;
const question = new RegExp('^(?:please )?(?:what is|which|find|show me|give me|return|look up) ' +
  field + ' (?:for|with|goes with|belongs to|where|matches|corresponds to) ' + selector + '$', 'i');
const command = new RegExp('^for ' + selector + ', (?:please )?(?:return|give me|show|output|provide) ' +
  '(?:only|just) ' + field + '(?:,? (?:without quotes|no quotes|nothing else))?[.!]?$', 'i');
const direct = new RegExp('^(?:please )?(?:return|give me|show|output|provide) (?:only|just) ' +
  field + ' (?:for|where|with) ' + selector + '[.!]?$', 'i');

function identify(line) {
  const base = line.replace(suffix, '');
  const q = base === line ? direct.exec(line) : question.exec(base);
  if (q) return { target: q[1], id: q[2], value: q[3] };
  const c = command.exec(line);
  return c ? { target: c[3], id: c[1], value: c[2] } : null;
}

export function tableValue(request) {
  if (typeof request !== 'string' || request.length > 26000) return null;
  const start = request.indexOf('\n');
  if (start < 1 || start > 400 || !request.startsWith('[{', start + 1) || !request.endsWith('}]')) return null;
  const query = identify(request.slice(0, start).replace(/\r$/, ''));
  if (!query) return null;
  const { target, id, value } = query;
  // Reject relative terms ("above"), field comparisons and positions such
  // as "row 1", which can refer to either an ID or the order of the array.
  if (target === id || !scalar(value) || !/\d/.test(value) || !/^[A-Za-z0-9]/.test(value) ||
      /^(?:row|index|position|entry|item|record|line|offset|number|rank|column|page)$/i.test(id)) return null;
  try {
    const source = request.slice(start + 1);
    const records = JSON.parse(source);
    if (!Array.isArray(records) || records.length < 2 || records.length > 120) return null;
    const keys = Object.keys(records[0]);
    if (keys.length < 2 || keys.length > 16 || !keys.includes(target) || !keys.includes(id) ||
        new Set(keys.map(k => k.toLowerCase())).size !== keys.length ||
        keys.some(k => k.toLowerCase() === value.toLowerCase()) ||
        !keys.every(k => key.test(k) && !reserved.test(k.replaceAll('_', ' ')))) return null;
    const seen = new Set();
    for (const row of records) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== keys.length ||
          !keys.every(k => Object.hasOwn(row, k) && scalar(row[k])) ||
          typeof row[id] !== 'string' || !/^[A-Za-z0-9_-]+$/.test(row[id])) return null;
      seen.add(row[id].toLowerCase());
    }
    // Require unique identifiers, exact case and byte-for-byte reconstruction
    // of the pasted table. Duplicate keys and lossy numeric conversions fail.
    if (seen.size !== records.length || JSON.stringify(records) !== source) return null;
    const result = records.find(row => row[id] === value)?.[target];
    return result == null ? null : String(result);
  } catch {
    return null;
  }
}
