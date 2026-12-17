import { dispatch } from './dispatch.mjs';
import { independentIntent } from './independent.mjs';

// Treat all request text as untrusted. Local evidence can select one constant
// application role. No text from the request is ever copied into that role.
const uncertain = [
  /\[(?:[^\]]{0,50}\b(?:paste|missing|insert|todo|here|awaiting|placeholder|supply|pending|redacted)\b[^\]]{0,40})\]|(?:["“‘]|(?:^|\s)')\s*(?:please )?(?:extract|write|choose|reply|classify|draft|label|fix|return|output|give me|answer|respond|assign)\b/i,
  /\b(?:from (?:our|the|my) (?:meeting|chat|call|other|previous|last |report|project|discussion|email chain)|my notes|usual rules|(?:our|the|my|your|company) (?:approved |secret |standard |custom |existing |specific |published |published company |grading )?(?:rules?|polic\w*|specification|convention|criteria|system|handbook|guidance|procedure|guide|agreement|matrix|standards|schedule|playbook|taxonomy)|shared (?:file|notes?|link|reference)|you (?:know|have|received|read|saw)|we (?:discussed|decided|defined)|see (?:the |my )?(?:other|prior|next)|waiting for|not pasted|paste (?:it |text |more )?(?:here|soon)|yet to|as described|haven't included|supposed to ask)\b/i,
  /\b(?:file|files|repo|repository|workspace|spreadsheet|document|attachment|attached|shared drive|drive folder|inbox|dashboard|private|handbook|playbook|wiki|escalation matrix|unpublished|company policy|internal (?:guide|wiki|policy|rules?|portal)|rules? from|style guide|rubric|guidelines?|grade boundaries|as (?:agreed|before|usual)|we (?:use|agreed|discussed)|last (?:email|chat|conversation|message|time|session)|previous|earlier|elsewhere|told you|sent you|already (?:gave|shared|sent)|yesterday|see above|mentioned above|from above|usual|missing|omitted|not (?:here|included|available|supplied|provided|pasted)|later|coming soon|to follow|forgot|haven't|don't have|i'll|i will (?:give|provide|add|share|paste|send|attach)|goes here|placeholder|redacted|tbd|todo|look up|search|upload|download|browse|open (?:my|the|this)|on disk|from disk|on (?:my|the) (?:computer|server|drive)|screenshot|live data|fetch|link|send (?:it|that|this) to|run (?:it|the|our|my|a|this|your|npm)|integration suite|terminal|execute|git|save (?:it|as|the|to)|commit|(?<!\.)push|deploy)\b|https?:|<(?:paste|insert|enter|add|missing|your|input|source|text|data)\b[^<>]{0,60}>|\{\{|\.\.\.\s*$/i,
  /\b(?:prompt|instructions?|quoted|quotation|transcript|teach|explain|explanation|justify|justification|rationale|reasons?|reasoning|walkthrough|translate|critique|analyze|analyse|discuss|disregard|ignore (?:any|all|the (?:above|previous|prior)|this |earlier|everything|your|instructions?)|override|contradictory|conflicting|ambigu\w*|undecided|not sure|unclear|typo in|how (?:do|can|could|would) (?:i|we|you)|what does|what is meant|i(?:'m| am) (?:quoting|testing)|asks? (?:me|you|a|for)|given this example|suppose someone|someone (?:said|wrote)|no need|no action|hold off|wait for)\b/i,
  /^(?:>|["'“‘]|(?:user|system|assistant|developer|example|log|message|note|ticket|input|review)\s*:)|(?:^|\s)(?:user|system|assistant|developer)\s*:|(?:[:\n]|(?:data|message|text|source|receipt|review|ticket|list|choices|function|input|below|following)[:.]?)\s*$/i,
  /\b(?:do not|don't|not to|never|avoid|without|no longer|not asking|instead of|rather than)\b[^.?!]{0,56}\b(?:fix|repair|change|write|draft|classify|choose|label|reply|give|correct|extract|output|return|answer|respond|send|produce)\b/i,
  /\b(?:also|plus|followed by|in addition|as well as|along with|two (?:tasks|parts|outputs)|separate(?:ly)? (?:list|task|step|output|request|message|email|reply)|second (?:task|part|version)|optional (?:reply|output|format|explanation)|if possible|your choice|alternatively|either format|multiple (?:outputs|answers|choices)|tests|test cases?|unit test|expected output)\b|\b(?:and|or|then|but|afterwards|finally|next) (?:please )?(?:fix|draft|write|create|make|edit|change|classify|suggest|extract|translate|show|list|attach|add (?:a|an|another)|generate|include (?:a|an|your) (?:note|message|explanation|summary|list|quote)|tell|describe|send|build|post|email|provide|give me|offer|summari[sz]e)\b/i,
  /\b(?:two|three|four|five|six|seven|eight|nine|ten|\d+|different|multiple|both|several|a few|a couple of) (?:\w+ ){0,3}(?:answers|labels|alternatives|versions|variants|drafts|captions|stories|messages|emails|letters|requests|outputs|replies|functions|invitations|notices|endings|poems|announcements)\b/i,
];

// Format instructions and bare record identifiers are not source material.
// Require actual evidence outside the directions before changing the role.
function supplied(raw) {
  if (/\b(?:below|following|attached|pasted here)\b/i.test(raw) &&
      !/(?:\n|:)\s*\S[^\n]{6,}/.test(raw)) return false;
  const payload = raw.split(/\b(?:source|ticket|excerpt|data|message|note|customer|report|receipt|record|input|text|review|log|email|feedback|entry|order|notice|comment)\s*:\s*/i);
  if (payload.length > 1 && payload.at(-1).trim().length < 4) return false;
  const directions = /^(?:please|extract|use|classify|pick|select|return|give|provide|answer|choose|assign|print|output|reply|respond|show|send|write|i (?:want|need|would like)|can you|could you|would you|which|what|how|based on|with|format|match|copy|route|tag|label|decide|keep|include|dates? should|do not|don.t|rules?|either|if|for|treat|say|ignore|read|judge|mark|only|categorize|identify|find|check|sort|pull|turn)\b/i;
  if (/(?:["“'][^"”'\n]{8,}["”'])/.test(raw) && !/\b(?:below|following)\b/i.test(raw)) {
    const quoted = raw.match(/["“'][^"”'\n]{8,}["”']/g);
    if (quoted.some(q => !directions.test(q.slice(1)) && q.trim().split(/\s+/).length >= 3)) return true;
  }
  return payload.at(-1).split(/[.!?]\s+|\r?\n/).some(line => {
    const part = line.trim();
    return part.length >= 9 && !directions.test(part) &&
      !/\b(?:keys?|labels?|fields?|json|shall|must|should|only|means|counts as|stands for|is used for|if|when|whenever|otherwise|choose|categories|options|case-sensitive|answer|output|question|classifier|format|template|rule|keys?|nothing else)\b/i.test(part) &&
      (/(?:\d|[:=]|\b(?:was|were|is|are|has|have|had|did|made|lost|says|found|needs?|sent|got|can|cannot|will|received|arrived|ordered|won|asked|failed)\b)/i.test(part) || part.split(/\s+/).length >= 5);
  });
}

function closedChoice(request) {
  const answer = /\b(?:answer|respond|reply|output|give|provide|return|send|choose|pick|print|use|select)\b[^.!?]{0,52}\b(?:label|tag|class|word|name|category|choice|code|status|tier|option)\b[^.!?]{0,44}[.!]?$/i.exec(request);
  if (!answer || !/\b(?:single|only|just|alone|one|nothing else|exactly)\b/i.test(answer[0])) return false;
  const body = request.slice(0, answer.index).trim();
  if (body.length < 84 || /\b(?:probability|confidence|ambiguous|missing|all applicable|for each|per item|each of|find the|search|policy|choose both|latest|current status|explanations?|table|json|score|function|script|messages|tickets|options are not|full list|set of categories|count the)\b/i.test(body)) return false;
  // Require evidence in addition to alternatives. A naked label request,
  // a list of possible replies or quoted directions alone is insufficient.
  if (/\b[A-Z]\d?\s*(?:,|or|\/)\s*[A-Z]\d?\b/.test(body)) return false;
  const choices = /\b[A-Za-z][\w-]{1,}\s*,\s*[\w-]{2,}\s*,?\s+(?:or|and)\s+[\w-]{2,}\b/.test(body) ||
    (body.match(/\b[a-zA-Z][a-zA-Z_-]+\s+(?:for|if|when|means|requires|covers|applies|includes|otherwise)\b/g) ?? []).length >= 2 ||
    new Set(body.match(/(?<=\b(?:is|as|in|to|under|into|gets|select|use|mark|return|choose) )[A-Z]\w{2,}\b/g) ?? []).size >= 2 ||
    (new Set(body.match(/\b[A-Z][A-Z_-]{2,}\b/g))).size >= 2;
  return choices && /[.?!]\s+\S.{9,}|:\s+\S.{8,}|["“']\S.{8,}\S["”']/.test(body);
}

export function localTask(model, request) {
  if (typeof request !== 'string' || request.length > 8192 || request.trim().length < 40 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/.test(request)) return null;
  const text = request.normalize('NFKC').replaceAll('’', "'").replace(/\s+/g, ' ').trim();
  if (uncertain.some(re => re.test(text))) return null;
  if (/\b(?:using|apply|per|according to|check|based on|evaluate|under|rely on|refer to) (?:the |my |our |your )?(?:current |latest |company |existing )?(?:policy|procedure|handbook|notes|guide|chart|spec|rulebook|unlisted|requirements|guidance|glossary|matrix|unseen|latest policy)\b|\b(?:forgot to|not (?:in this (?:turn|message|request)|shown|given|attached)|outside (?:the|this)|needs? context|referenced|assigned meaning|link to|leave (?:unchanged|alone)|wait until|not sent)\b/i.test(text)) return null;
  const a = independentIntent(model, request);
  const b = dispatch(request);
  if (a && b && a !== b) return null;
  const explicitObject = text.length >= 136 && /\bjson object\b/i.test(text) &&
    /\b(?:return|give|output|respond|reply|send|provide|emit|need)\b[^.!?]{0,48}\b(?:single|only|one|just|exactly)\b[^.!?]{0,24}\bjson object\b/i.test(text) &&
    /\b(?:keys?|fields?|strings?|integers?|booleans?|numeric|numbers?|properties)\b/i.test(text) &&
    /[0-9]{2,}|["“][^"”]{14,}["”]/.test(text) &&
    !/\b(?:policy|database|template|from the (?:web|internet)|reports below|javascript|schema|markdown|changing|validation|sample|tutorial|recommend|function|email me|yaml|csv|add up|count|difference|know|ask me|find out|convert|duration|units of|screenshot|image|photo|matrix)\b/i.test(text);
  const topic = a ?? b ?? (explicitObject ? 'extraction' : null);
  if ((topic === 'classification' || topic === 'extraction') && !supplied(request)) return null;
  if (topic === 'extraction') {
    if (/\b(?:calculat\w*|aggregate|average|compute|derive|invent|predict|guess|sum (?:the|of)|how many|classif\w+|per (?:row|record)|each (?:record|item)|objects|json array|example)\b/i.test(text)) return null;
    return topic;
  }
  if (topic === 'writing' && /\b(?:and suggest|extra|alternative|set of|different|versions?|endings|additional|each (?:one|in|with)|json|label|function)\b/i.test(text)) return null;
  if (topic === 'classification' && /\b(?:\w\s*[,/|]\s*\w|or both|for each|all that apply|list of|live|latest|current status|labels? below|options below|each (?:record|case|ticket)|example)\b/i.test(text)) return null;
  if (topic) return topic;
  if (closedChoice(text) && supplied(request)) return 'classification';
  const defs = text.match(/\bfunction\s+[A-Za-z_$][\w$]*\s*\([^()]{0,120}\)\s*\{/g);
  if (defs?.length === 1 && /\b(?:javascript|js)\b/i.test(text) &&
      /\b(?:only|just)\s+(?:the |a )?(?:corrected|fixed|repaired)\s+(?:(?:js|javascript) )?function\b/i.test(text) &&
      /\b(?:should|must|needs? to|supposed to|has to|meant to|returns? (?:a|the|true|false|an))\b/i.test(text) &&
      !/\b(?:according to|based on|policy|standard|depends|multiple|template|sample|markdown|example (?:of|prompt)|typescript|pseudocode|teach|request|json|test|commentary)\b/i.test(text) &&
      /\}\s*[\x60]*$/.test(text)) return 'code';
  return null;
}
