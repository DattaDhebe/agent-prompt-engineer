import { recordValue } from './records.mjs';

// Narrow the measured rule when a request can concern how to represent a
// value, the name of a property or the structure around it. Never broaden it.
export function literalValue(request) {
  const answer = recordValue(request);
  if (answer === null) return null;
  const query = (request.slice(0, request.indexOf('[')) + ' ' + request.slice(request.lastIndexOf(']') + 1))
    .toLowerCase().replace(/["'\x60]/g, '').replace(/\s+/g, ' ').trim();
  if (/\b(?:weekday|spelled|spelling|script|letter|date|time|count|how|format|lowercase|original|code of|name of|name for (?:the )?(?:field|key)|field name|number of|what (?:key|field)|which (?:key|field))\b/.test(query)) return null;
  if (/\bas (?!written\b|shown\b|stored\b|given\b)/.test(query) ||
      /\b(?:key|identifier|field|column|cell|record|entry|row|table|array|data|dataset|list)\s*(?:[.?!,]|$)/.test(query)) return null;
  if (/\b(?:return|give|show|reply|provide|send|say|answer|report|output|tell|read|extract|copy) (?:me |with )?(?:only |just )?(?:the |a |its )?(?:key|identifier|field|column|cell|row|record|entry|table|array|data|dataset|list)\b/.test(query)) return null;
  if (/\bword\b/.test(query) && (!/\bone word\b/.test(query) || !/^\p{L}+$/u.test(answer))) return null;
  if (/\bnumber\b/.test(query) && !/^-?\d+(?:\.\d+)?$/.test(answer)) return null;
  return answer;
}
