import { jsonObject } from './json-object.mjs';

// Treat the request as untrusted text. Only an explicit whole-reply JSON
// constraint outside quoted passages and ahead of a marked payload can opt in.
// A conflict anywhere can veto the change, at the cost of some missed matches.
const boundary = /(?:^|\n)\s*(?:>|---|~~~)|\b(?:source|data|input|text|payload|record|message|email|note|ticket|document|transcript|customer|review|description|receipt|report|passage|content|article|excerpt|comment|log|quote|invoice|feedback)s?(?: text)?\s*:/i;
const conflicts = [
  /\b(?:markdown|fences?|fenced|backticks?|wrap(?:ped)?|enclose|surround|code (?:block|snippet)s?|blockquote|indented|indentation|formatting|prefix|suffix)\b/,
  /\b(?:xml|yaml|html|csv|ndjson|jsonl|json5|objects|multiple|per (?:line|row|record|item)|for each|one per|stream|scalar|top.level string|json (?:string|lines?|values?|number|boolean)|spreadsheet|bullets?|plain text (?:too|first|after|before))\b/,
  /\b(?:arrays?|(?:in|as|inside|provide|include|output|print|show|give|add|make|or) (?:(?:me|a|the|an|plain|text|second|separate) ){0,3}table)\b/,
  /\b(?:example|sample|prompt|template|instructions?|schema|tutorial|demonstrate|explain|explanations?|explanatory|discuss|describe|summari[sz]e|translate|rewrite|critique|compare|script|function|validator|regex|pseudocode|javascript|python)\b/,
  /\b(?:(?:write|generate|create|show|provide|fix|debug|return) (?:(?:me|a|the|some|only|just) ){0,3}(?:code|command|file|tests?|program)|save (?:as|to)|\.json file|command line|in (?:a )?file|bash|curl|terminal|debug|review this|evaluate|verify|audit|validate|quotation|quoted|quote the|for now|how to)\b/,
  /\b(?:commentary|preamble|prose|rationale|reasoning|summary|paragraph|sentences?|heading|justification|breakdown|confidence|documentation|footnote|title line|prelude)\b/,
  /\b(?:instead|either|alternatively|optional(?:ly)?|unless|otherwise|followed by|as well as|along with|afterwards|also|plus|append|prepend|separate (?!fields|keys)|do not|don't|never|not (?:just|only|json|a json)|ignore|disregard|override|rather than|but (?:only|return|give|say|first)|whichever)\b/,
  /\bor (?:a|an|the) (?:(?:plain|raw|simple|short|brief) ){0,2}(?:scalar|value|string|number|boolean|list|document|object|format|line|label|reply|response|alternative|answer|error)\b/,
  /\b(?:then|and|but|or|with|including|include) (?:please )?(?:(?:first|next|a|the|an|some|short|brief|separate|second|another|final|additional|your) ){0,4}(?:add|show|print|write|describe|give|explain|say|include|attach|send|produce|display|output|message|reply|note|table|reason|details?|line|text|comments?|bullets?|answer|response|nothing)\b/,
  /\b(?:or (?:a |an |the |plain |raw )?(?:null|nothing|text|json|another|return|output|reply|respond|say|give|provide|produce)|if (?:you|there|possible|asked|requested)|(?:return|reply|respond|output|give|provide|emit|print|send|say) (?:a |an |the )?(?:error|nothing|null|text|table|number|bullets?))\b/,
];

const json = 'json(?: object)?';
const attrs = '(?:(?:a|the|one|single|lone|raw|plain|valid|bare|strict|compact|flat|well-formed|unwrapped|unfenced|unformatted|parseable|machine-readable) ){0,6}';
const direct = '(?:return|reply|respond|output|answer|give(?: me)?|send(?: me| back)?|provide|produce|emit|print|deliver|want|need|format|result|response)';
const link = '(?:(?:with|in|as|using|it|this|that|me|the|your|result|answer|output|must|should|to|be|is|consist|of|contain|include) ){0,7}';
const modifier = '(?:only|just|solely|exactly|nothing but|strictly|raw|plain|bare|unwrapped|unfenced)';
const exclusive = [
  new RegExp('\\b' + direct + '[: ]+?' + link + modifier + ' ' + link + attrs + json + '\\b'),
  new RegExp('\\b' + json + ' (?:only|alone|and nothing else|and nothing more)\\b'),
  new RegExp('\\b(?:return|reply|respond|send|emit|give|output|need|want|produce|provide|answer|result|response|accepts?|expects?|must|into)\\b[^.?!;\\n]{0,64}\\b(?:bare|raw|plain|unwrapped|unfenced) ' + attrs + json + '\\b'),
  new RegExp('(?:^|[.!?:;\\n] *)' + modifier + ' ' + attrs + json + '\\b'),
  new RegExp('\\b(?:as|in|into|with) (?:a |one |a single )?(?:raw|plain|bare|strictly|only) ' + attrs + json + '\\b'),
];
const negatives = /\b(?:no|without|omit|avoid|skip|exclude|leave off|(?:do not|don't|never) (?:use|add|include|wrap (?:it )?in)) (?:(?:any|the|a|an|other|extra|additional|surrounding|outside|explanatory|leading|trailing|triple|markdown|code) ){0,4}(?:formatting|fences?|blocks?|backticks?|markdown|wrappers?|explanations?|commentary|prose|preamble|words|text|comments?|notes?|headings?|intro(?:duction)?|arrays?|nested objects)\b/;
const remainder = /(?:,? (?:or |and )?)(?:any |extra |other |surrounding |additional ){0,3}(?:markdown|code blocks?|code fences?|fences?|backticks?|explanations?|commentary|prose|preamble|wrappers?|text|formatting|arrays?)\b/y;

export function rawJSON(request) {
  if (typeof request !== 'string' || request.length > 8192 || !/\bjson\b/i.test(request) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|\x60{3}|~~~|<\/?\w/u.test(request)) return false;
  const text = request.toLowerCase().replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replaceAll('’', "'");
  const head = text.replace(/"[^"\n]*"|“[^”\n]*”|\x60[^\x60\n]*\x60|(?:\B'|‘)[^'\n]*'/g, ' ').split(boundary, 1)[0];
  if (!/\bjson\b/.test(head) || /["“”‘\x60]|\B'/.test(head) ||
      /\b(?:how (?:do|would|can|to|should)|what (?:does|is meant)|asks?|pattern|meaning|should i|test whether|literal|quoted|contains the|important that|debug|is this|(?:says|reads)\s*:\s*\w|tells? (?:us|me)|translate|write (?:a |an )?(?:story|poem|email|letter|message|reply)|answer (?:yes|true))\b/.test(head) ||
      !/\b(?:json object|object (?:in|as|of) json|keys|fields|properties|one object|single object)\b/.test(head)) return false;

  // Recognize exclusions such as "no Markdown, fences or commentary" before
  // checking for requests to include that material. Leave other terms intact.
  const clean = text.replace(/\s+/g, ' ').replace(/\b(?:and )?nothing (?:else|more)\b/g, ' ')
    .replace(/\b(?:no|without|not|never|avoid) (?:a |an )?(?:outer |top.level |surrounding )?(?:json )?arrays?\b/g, ' ')
    .replace(/\b(?:an? )?(?:empty |nested )?\w+ array (?:inside|within) (?:it|the object)\b/g, ' ')
    .replace(/\b(?:nothing|no (?:extra )?(?:text|prose)) before or after(?: (?:it|the (?:json|object)))?(?:,? including markdown)?\b/g, ' ')
    .replace(/\b(?:and |then )?(?:send|give|print|emit|return) (?:that|this|the) object as plain text\b/g, ' ');
  let check = '', start = 0;
  for (const match of clean.matchAll(new RegExp(negatives, 'g'))) {
    if (match.index < start) continue;
    check += clean.slice(start, match.index) + ' ';
    start = match.index + match[0].length;
    remainder.lastIndex = start;
    while (remainder.exec(clean)) start = remainder.lastIndex;
  }
  check += clean.slice(start);
  if (conflicts.some(pattern => pattern.test(check))) return false;
  const instruction = head.trim().replace(/[ ,]+/g, ' ');
  if (exclusive.some(pattern => pattern.test(instruction))) return true;
  const restriction = negatives.test(instruction.replace(/\b(?:no|without) (?:arrays?|nested objects)\b/g, ' '));
  return (restriction || /\b(?:nothing (?:else|more|before or after)|machine-readable|parseable|parse directly|(?:entire|whole|full) (?:reply|answer|output|response)|alone goes in)\b/.test(instruction)) &&
    /\b(?:give|provide|send|want|need|return|output|respond|answer|reply|emit|produce|extract|pull|parse|convert|turn|format|as|into|in)\b/.test(instruction);
}

export function automaticJSON(request, answer) {
  return typeof answer === 'string' && answer.length <= 65536 && rawJSON(request) ? jsonObject(answer) : answer;
}
