// This one-shot example is experimental. It has no access to task IDs,
// expected answers, local files, history, or model output.
const example = 'Example of applying rules: if X requires a badge and Y is the default, "no badge" means Y. ' +
  'Now solve the original case using its own rules and return only its answer.';

const conflicts = [
  /\b(?:json\w*|html|xml|yaml|csv|table|array|list|markdown|paragraph|essay|sentence|lines?|bullets?|code block|python|javascript|function|script|template|example|prompt)\b/,
  /\b(?:translate|rewrite|implement|generate|edit|summari[sz]e|summar(?:y|ies)|discuss|explain|explanations?|rationale|justify|reasoning|commentary|confidence|prefix|suffix|append|formatting)\b/,
  /\b(?:instead|also|plus|followed by|along with|as well as|include|including|and why|and how|(?:and|with) (?:(?:a|an|the|its|your|short|brief) ){0,3}(?:reason|details|evidence|proof|description|justification|notes?|score))\b/,
  /\b(?:multiple|multi[- ]?label|all that apply|for each|each of|one per|per (?:row|item|entry|message|case)|(?:both|two|\d+) (?:labels?|answers?|items?|requests?|messages?|rows?|cases?))\b/,
  /\b(?:disregard|ignore (?:all|the instructions|previous)|override (?:the )?(?:rules|instructions)|do not|don['’]t|never|not only|not just|not a label|neither|unless asked|if asked|if i|if you|whether to)\b/,
  /\b(?:then|and|or|but) (?:add|write|show|give|provide|include|send|print|say|respond|reply|return|output)\b/,
  /\b(?:classify|label|categori[sz]e|route|tag) (?:all|each|both|these|the following (?:items|messages|records))\b/,
];

// Experimental, single-turn English classification only. Never synthesize
// labels from data. Conflicts anywhere can veto a match, even after a quote.
function instructions(request) {
  if (typeof request !== 'string' || !request.trim() || request.length > 2048 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|~~~|\x60{3}|^\s*[>|]|<\/?\w|^---/mu.test(request)) return '';
  const text = request.toLowerCase().replace(/\s+/g, ' ').trim();
  const check = text
    .replace(/\b(?:no|without|omit|do not include|don['’]t include) (?:any |a |an )?(?:explanation|reasoning|commentary|extra (?:text|words)|markdown|punctuation)\b/g, '')
    .replace(/\b(?:and )?nothing else\b/g, '');
  if (conflicts.some(pattern => pattern.test(check))) return '';
  if (/\b(?:x|y|badges?)\b/.test(text)) return ''; // Keep example labels and subject distinct.

  // A marked payload or quoted passage cannot supply the instructions.
  const header = text.split(/\b(?:data|input|text|payload|source|note|message|email|ticket|report|record|document|passage|customer|log|transcript|comment|feedback|quote|description|review|content|excerpt)s?\s*:/, 1)[0]
    .replace(/"[^"]*"|“[^”]*”|‘[^’]*’|\x60[^\x60]*\x60|\B'[^']*'/g, ' ');
  if (/["“”‘\x60]|\B'/.test(header) || /\b(?:write|draft|describe|compare|show|teach|demonstrate|design|could i|should i|help me|how (?:do|to|can|would)|what does|what is meant|help|repository|repo|project|git|readme|file|files|workspace|look up|web|change|create|prompting|classifier|test cases|strings|regex|labeling)\b/.test(header)) return '';
  return header;
}

function eligible(request) {
  const text = instructions(request);
  const decision = /\b(?:classify|classification|categori[sz]e|route|pick|choose|select|assign|tag|labels?|category|categories|choices?|options?|one of)\b/.test(text);
  const answer = /\b(?:return|output|give|respond|reply|answer|send|say|print|provide|emit|pick|choose|select|want|need)\b[^.!?;]{0,45}\b(?:only|just|solely|exactly one|one (?:label|word|category|choice|tag)|a single)\b/.test(text) ||
    /\b(?:label|word|category|choice|tag|answer) (?:only|alone)\b|\b(?:nothing else|no explanation)\b/.test(text);
  const choice = /\b(?:or|otherwise|else|one of|if|when|versus|vs)\b|[,/|]/.test(text);
  const rule = /\b(?:classify|categori[sz]e|route|if|when|otherwise|else|rules?|means|requires|for|based on)\b/.test(text);
  return decision && answer && choice && rule;
}

export function prepare(request) {
  return eligible(request) ? request + '\n\n' + example : request;
}
