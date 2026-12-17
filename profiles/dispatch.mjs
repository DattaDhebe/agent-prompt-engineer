// Recognize a single self-contained, read-only request. These rules are
// intentionally local. No examples, file names or task answers are loaded.
const veto = [
  /\b(?:data|details|input|rules?|record|message|text|context|source|information|example|ticket|table|attachment|function|body) (?:is |are |was |were )?(?:absent|missing|unavailable|omitted|unknown|pending|not (?:here|ready|shown|provided|available))\b/,
  /\b(?:give|show|make|offer|provide) (?:me )?(?:a|an|another|two) (?:poem|list|email|essay|song|message|story|summary|invitation|table|draft|plan|diagram|reason|analysis|version)\b/,
  /\b(?:and|or|then|afterwards?|next|also|now) (?:please )?(?:repair|debug|make|pick|choose|compose|prepare|build|upload|correct|convert|critique|patch|edit|rank|tag|assign|translate|perform|execute)\b/,
  /\b(?:yesterday|we (?:use|chose|follow)|our (?:team|company|warehouse|office) (?:picked|chose|uses?|actually|normally)|depends on|based on (?:a|the|our) (?:rule|spec|decision|policy)|at the meeting|i sent|just sent|forgot|not included|can't (?:remember|find)|(?:both|two|multiple|several|all) (?:labels|answers|categories|choices)|conflicting|contradictory|undecided|not provided)\b/,
  /\b(?:last (?:time|week|session|message|chat|night|turn)|earlier|previous|prior|as (?:before|discussed|agreed|usual)|usual|above|you (?:sent|saw|know|wrote)|we (?:agreed|discussed)|our (?:conversation|meeting|policy|policy guide|style guide|handbook|rules)|attached|attachment|upload\w*|screenshot|missing (?:part|context|data)|cut off|rest of (?:it|the code)|yesterday's|elsewhere|history|other (?:chat|thread|session)|not yet|later|for now|not (?:ready|sure)|haven't|i(?:'ll| will) (?:paste|send|provide|give|share|add|upload))\b/,
  /\b(?:repo(?:sitory)?|codebase|workspace|project (?:files?|folder|root)|branch|git|commit|push|deploy|edit|apply the|write to|save (?:it|the|as|to|this)|run (?:the|it|these|this|my|our|npm|node)|execute|install|look up|inspect|search|browse|open (?:the|my|our|a) (?:file|site|link|email)|read from|online|fetch|file|folder|database|directory|terminal|shell|web|publish|post (?:it|this) (?:to|on)|send (?:it|this|that|the (?:email|message)) to)\b|https?:|(?:^|\s)[./\\]\S*[/\\]|\w+\.(?:[cm]?js|jsx|tsx?|md|pdf|csv|txt|json|py|log|docx)\b/,
  /\b(?:instructions?|prompt|quotes?|quoted|transcript|verbatim copy|training (?:data|material)|example|sample|placeholder|template|demonstrat\w*|hypothetical|someone (?:said|wrote)|asked me|told me|line (?:says|reads)|for reference|no action|ignore|disregard|override|how (?:do|would|to|can|should)|should i|can i|why (?:do|is|would)|is this|what does|critique|compare|review the wording|meaning of|interpret|translate|evaluate|explain|explanation|rationale|pseudocode|test cases?|unit tests?|tests|assertions?)\b/,
  /\b(?:also|plus|additionally|in addition|as well|along (?:with|side)|second (?:request|task|part|version)|separate|next (?:task|step)|two (?:versions|tasks|parts|outputs|functions)|followed by|after (?:that|this)|then (?:please )?(?:write|fix|add|create|generate|draft|return|give|list|make|tell|show|send|explain|label|choose|classify|extract|produce|compose)|(?:and|or|but) (?:please )?(?:write|fix|draft|create|generate|send|publish|propose|suggest|list|include (?:an?|your) (?:reason|note|explanation|summary)|give me|summari[sz]e|classify|extract|compose|design))\b/,
  /\b(?:no need to|don't|do not|not to|never|instead of|without|avoid|not (?:asking|requesting)|whether to|might|maybe)\b[^.!?\n]{0,48}\b(?:produce|make|draft|write|fix|change|correct|repair|format|choose|select|reply|return|give|output|answer|extract|convert|classify|respond|categorize|label|compose)\b/,
  /^(?:[>"'“‘]|(?:system|user|assistant|developer|example|prompt|log)\s*:)|["'“‘]\s*(?:please )?(?:draft|write|fix|return|extract|classify|label|choose|convert|repair|respond|give me|output|compose)\b|(?:\b(?:below|following|this|above|here|them|it|these|that)|:)\s*[.!?:]*$/,
];

export function tentative(request) {
  if (typeof request !== 'string' || request.length > 8192 || request.trim().length < 48 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(request)) return null;
  const raw = request.toLowerCase().replaceAll('’', "'").replaceAll('\r\n', '\n').trim();
  const text = raw.replace(/\s+/g, ' ');
  if (veto.some(re => re.test(text))) return null;
  const starts = text.match(/(?:^|[.!?;]\s+)(?:please\s+)?(?:can you |could you |would you |help me )?(?:write|compose|repair|correct|patch|fix|debug|draft|classify|route|extract|convert|turn|assign|categorize|create|generate|produce|prepare|craft)\b/g) ?? [];
  if (starts.length > 1 && !(starts.length === 2 && /\bwrite (?:only|just|exactly)\b/.test(text))) return null;
  // Quoted material can disqualify a request. It cannot choose a role.
  const lead = raw.split(/\n\s*\n|\x60{3}|~~~|\b(?:data|input|payload|source|message|text|customer|note|record|email|ticket|review|order|notice|passage|receipt|document)\s*:|\bfunction\s+[\w$]+\s*\(/, 1)[0]
    .replace(/"[^"\n]*"|“[^”\n]*”|\x60[^\x60\n]*\x60|(?:^|\s)'[^'\n]*'/g, ' ').replace(/\s+/g, ' ').trim();
  if (!lead || /["“”\x60]/.test(lead)) return null;
  if (/\b(?:below|following)\b/.test(text) && !/(?:\n|:\s+)\s*\S.{5}/.test(raw)) return null;
  const source = raw.length >= lead.length + 8 || /["“].{3,}["”]|:\s+\S.{4}|\b\d+(?:[.,]\d+)?\b/.test(raw) ||
    /[.?!]\s+(?!(?:please |just |only )?(?:return|reply|provide|respond|give|answer|output|choose|pick|select|use|send|write|type|format|print|say|label|keys|fields)\b)[a-z][^.!?]{14}/.test(text);
  const js = (text.match(/\bfunction\s+[\w$]+\s*\([^()]*\)\s*\{/g) ?? []).length;
  const json = /\bjson\b/.test(lead);
  const one = /\b(?:one|single|only|exact|exactly|just|nothing else|alone|sole)\b/.test(lead);
  const prose = /\b(?:write|draft|compose|create|craft|prepare|put together|help me (?:write|announce))\b[^.!?]{0,120}\b(?:email|e-mail|reply|announcement|invitation|memo|notice|reminder|bio|newsletter|note|post|caption|description|blurb|speech|toast|letter|script|paragraph|message|update|apology|intro(?:duction)?|story|sentences?|words?|bullets?|summary|pitch)\b/.test(lead);
  if (js) {
    if (js !== 1 || json || prose || !/\}\s*;?\s*(?:\x60{3})?$/.test(text) ||
        /\b(?:python|java|typescript|test suite|functions|each function|port|test it|command)\b/.test(text)) return null;
    return /\b(?:fix|repair|debug|correct|patch|mend)\b/.test(lead) &&
      /\b(?:javascript|js|function)\b/.test(lead) &&
      /\b(?:return|give|output|send|reply|provide|respond|show|want|need)\b[^.!?]{0,72}\b(?:function|code|implementation)\b/.test(lead) &&
      lead.length >= 55 && one && /\b(?:only|just|alone|nothing else|no other)\b/.test(lead) ? 'code' : null;
  }
  if (/\b(?:function|javascript|python|typescript|command|program|source code|multiple outputs)\b/.test(lead)) return null;
  if (json) {
    if (prose || /\b(?:json array|objects|jsonl|schema|csv|yaml|xml|one per|per (?:row|item|line|record)|classify|multiple|either)\b/.test(text)) return null;
    return one && /\bjson object\b/.test(lead) &&
      /\b(?:extract|pull|turn|convert|return|provide|give|output|respond|send|capture|need|produce|format|reply)\b/.test(lead) &&
      /\b(?:keys?|fields?|properties|strings?|number|numeric|integer|boolean|null)\b/.test(lead) &&
      source ? 'extraction' : null;
  }
  const decision = /\b(?:classify|categorize|categorise|label|tag|bucket|route|assign|category|queue|sort|choose (?:a|the|one|exactly)|pick (?:a|one|the)|one of|either)\b/.test(lead);
  if (source && decision && one && /[,|/]|\bor\b/.test(lead) &&
      /\b(?:label|category|tag|word|name|code|one of|status|class|answer|choice)\b/.test(lead) &&
      !/\b(?:for each|per (?:row|item|line)|multiple|reasons?|justif\w*|paragraph|sentences?|email body|draft (?:a|an)|write (?:a|an))\b/.test(text) &&
      (!prose || /\bwrite (?:only|just|exactly)\b/.test(lead))) return 'classification';
  if (prose && !decision && !/\b(?:fix|repair|debug|classify|convert|extract|assign|tag|patch|choose|route|make a list)\b/.test(text) && !/\b(?:labels?|json|multiple|each (?:message|note|email)|two (?:emails|letters|notes))\b/.test(text) &&
      /\b(?:words?|sentences?|paragraphs?|bullet points?)\b/.test(lead) && lead.length >= 68) return 'writing';
  return null;
}

// A requested format alone is insufficient. Reject calculations, unexplained
// class codes and references to rules that are not part of this turn.
export function dispatch(request) {
  const topic = tentative(request);
  if (!topic) return null;
  const text = request.toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ');
  if (/\b(?:policy from|our (?:standard|internal|existing|approved|previous)|already (?:gave|provided|sent)|outside (?:this|the)|assigned (?:meaning|rules)|see (?:the|my) (?:other|last|first)|not shown|not available|not supplied|wait for|not (?:in|part of) this|not sure|unprovided|elsewhere|on (?:my|the) (?:computer|drive|desktop|server)|i forgot to (?:add|paste)|going to (?:send|provide)|make sure you (?:send|submit)|in (?:the|my|our|this) (?:repository|project))\b/.test(text)) return null;
  if (topic === 'extraction') {
    if (/\b(?:calculat\w*|compute|average|evaluate|estimate|sum (?:the|of)|add (?:the|up)|count (?:the|how)|how many|convert (?:from|\d)|generate|invent|make up|predict|suggest|classif\w+|decide|output (?:a |an )?(?:list|table))\b/.test(text)) return null;
    if (!/\b(?:extract|pull|take|find|convert|put|turn|parse|record|capture|from|given|based on|use (?:this|these)|read|receipt|invoice|note|data|order|ticket|log|entry|message|source|notice|report)\b/.test(text)) return null;
  }
  if (topic === 'classification') {
    if (/\b[a-z0-9]\d?\s*(?:[,|/]|or)\s*[a-z0-9]\d?\b/.test(text) ||
        /\b(?:categories|labels|choices|options|classes|rules|criteria|list) (?:are|in|from|later|defined) (?:my|our|another|the other|not|unknown|pending)\b/.test(text)) return null;
    if (!/\b(?:only|just|nothing else|alone|exact|exactly|single)\b/.test(text)) return null;
  }
  return topic;
}
