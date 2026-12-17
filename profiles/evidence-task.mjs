import { localTask } from './local-task.mjs';

// A candidate prediction alone cannot select a role. Require a direct,
// positive request for one deliverable and reject unresolved dependencies.
const reject = [
  /\b(?:last|prior|next|first|same|other|previous|another)\s+(?:time|session|email|request|conversation|discussion|answer|response|reply|task|code|snippet|turn|exchange|example|result|template|format|layout|structure|schema|meeting|file|call|version|list|document|spec|question|one)\b/i,
  /\b(?:actual|real|specific|respective|current|usual|corresponding|appropriate|agreed|approved|official|designated|original|established|default)\s+(?:contact|policy|address|location|details?|numbers?|values?|name|project|date|rules?|spec|prices?|rates?|contributions?|answer|style|way|setting|format|order|people|team|guidance|categories|structure|example)\b/i,
  /\b(?:above|elsewhere|policy|policies|rubric|guidelines?|procedure|conventions?|private|unlisted|off[- ]screen|out of (?:view|scope)|refer to|ask me|check with|ask (?:him|her|the|our)|previously|assume you|as you|you know|our (?:call|chat|spec|contract|project|plan|process|class|meeting)|mentioned|sent (?:you|before)|not (?:listed|included|given|pasted|provided|specified|present)|don't (?:have|carry|do|want|need|provide|include)|do not (?:carry|do|want|include|provide)|instead|neither|except when|ignore this|details? (?:to come|later)|unavailable|paste|download|attachment|to be (?:supplied|provided)|will follow)\b/i,
  /\b(?:example request|describe|audit|assess|evaluate|instructions?|sentence below|request (?:below|here)|following request|reword|what would|how (?:can|would)|is (?:it|this) (?:clear|possible|correct|true)|can you tell|what kind of|is there|would this|whether (?:the|this)|did (?:the|i|you)|does (?:this|the) (?:ask|sound|mean|include|require|contain)|why|quoted|quotation|copy (?:the|this) (?:prompt|request)|come up with|restat\w*|paraphrase|other words|what (?:are|is) wrong)\b/i,
  /\b(?:while you|after (?:the|your) (?:answer|code|result|object|response)|before (?:the|your) (?:answer|code|result|object|response)|with (?:a |the |an )?(?:explanation|summary|paragraph|analysis|justification)|bullet list|two different|both (?:a|the)|and (?:a|an) (?:table|list|heading|note|answer|summary|description|paragraph|reason|quote|test)|as (?:well|many)|[a-z]+-separated|xml|yaml|markdown|confidence|give reasons|explain|footnotes?|more than one|multiple|simultaneously|additional|alongside|in parallel|and then|ticket [12]|itemized|text only|human-readable|\w+ and (?:your|the) (?:choice|reason|rationale))\b/i,
  /(?:__{2,}|\.{3}|…|<[^<>]{0,45}>|\[[^\]\d]{1,44}\]|\{\{)/,
];

function decision(raw) {
  if (/\b(?:extract|function|write|compose|draft|json|probability|grade|score|rank|reason|explanation|quote|list|all that apply|both labels|either|tie|overlap|per (?:case|row)|if unsure|otherwise (?:ask|return nothing)|each (?:one|of|case|item)|select all|no label|more than|exactly two)\b/i.test(raw)) return false;
  if (!/\b(?:label|tag|class|category|word|name|status|choice|option|code|team|badge|division)\b/i.test(raw) ||
      !/\b(?:only|single|one|just|alone|nothing else)\b/i.test(raw)) return false;
  // An unexplained binary split with an overlapping threshold isn't sufficient.
  // Prefer a declared set of named alternatives or several explicit definitions.
  const terms = raw.match(/\b(?:[A-Z][\w-]+|[a-z]{3,})\s+(?:if|when|means|for|covers|applies|requires)\b/g) ?? [];
  const options = raw.match(/\b[\w-]{2,},\s*[\w-]{2,},?\s+(?:or|and)\s+[\w-]{2,}\b/g) ?? [];
  const labels = new Set(raw.match(/\b[A-Z][A-Z_-]{2,}\b/g) ?? []);
  const named = new Set(raw.replace(/(?:^|[.!?]\s+)[A-Z]\w+\b/g, '').match(/\b[A-Z][A-Za-z]{2,}\b/g) ?? []);
  return options.length === 1 || terms.length >= 3 || labels.size >= 3 ||
    (named.size >= 3 && raw.length >= 158 && /\b(?:is|if|for|when|means|in)\b/.test(raw));
}

export function evidenceTask(model, request) {
  const topic = localTask(model, request);
  if (!topic) return null;
  const text = request.normalize('NFKC').replaceAll('’', "'").replace(/\s+/g, ' ').trim();
  const lead = topic === 'code' ? text.split(/\bfunction\s+[\w$]+\s*\([^)]*\)\s*\{/)[0] : text;
  if (reject.some(re => re.test(lead))) return null;
  const body = lead.toLowerCase();
  if (topic === 'classification') return decision(lead) ? topic : null;
  if (topic === 'extraction') {
    if (!/\bjson (?:object|with|using)\b/.test(body) ||
        !/\b(?:keys?|fields?|properties|string|integers?|number|boolean|values?|named|containing|contain|exactly)\b/.test(body) ||
        !/\b(?:only|single|just|nothing else|one|exactly)\b/.test(body) ||
        /\b(?:label this|assign|decide|classify|as well|output a table|one per|records? each|each (?:item|line|record)|make up|generate|random|guess|supply|write|include (?:a |an )?(?:message|note|description|comment)|no json|not (?:a )?json|needn.t|not asking|don.t|do not|without|except|different|comma-separated|choose|convert (?:\d|the units)|invent|newest|conflicting|not yet|don.t know)\b/.test(body)) return null;
    return topic;
  }
  if (topic === 'code') {
    if (!/\b(?:only|just|nothing but|alone)\b/.test(body) || !/\b(?:function|code)\b/.test(body) ||
        /\b(?:paragraph|table|analysis|benchmark|describe|notes?|runtime|time complexity|cost|input from|unseen|commentary|another|side effects|second|sample|missing|compare|instructions?|write|worksheet|file|highlight|list (?:the|a)|example of|no code)\b/.test(body) ||
        (text.match(/\bfunction\s+\w+\s*\([^)]*\)\s*\{/g) ?? []).length !== 1 || !/\}\s*[\x60]*$/.test(text)) return null;
    return topic;
  }
  // Restrict open-ended drafting to a single brief with a verifiable limit.
  if (!/^(?:please |could you |can you |would you )?(?:write|draft|compose|create|prepare)\b/.test(body) ||
      body.split(' ').length < 25 || /\b(?:about our|memory of|we (?:had|met|saw|finished)|include (?:his|her|their|my|our|the exact)|shorter than|longer than|options|alternative|two different|set of|also|both|choose|in the style|reply to|respond to|from my|using my|more than|fewer than|second (?:one|version)|in two languages|names? of)\b/.test(body) ||
      (body.match(/\bwords?\b/g) ?? []).length !== 1 || !/\d/.test(body)) return null;
  return topic;
}
