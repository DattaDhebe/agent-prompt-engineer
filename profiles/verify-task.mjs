// Experimental read-only checks. User input can select one static string,
// never enter it. A check cannot choose an answer or change the output format.
const reminders = {
  code: 'For a repair, silently trace the supplied function on one failing case. Check the fix on that case and a boundary case. Preserve the interface and return only the requested code.',
  extraction: 'For extraction, check each key, type and source value. Track changes in order, applying only confirmed updates to the right record. Follow the requested missing-value rules.',
  classification: 'For a decision, compare each allowed choice against the evidence. Resolve changes, exceptions and priorities before selecting. Copy the chosen label exactly.',
  writing: 'For a draft, check each required detail, exclusion and length limit before answering. Match the requested audience, opening and ending. Include only the requested text.',
};

export const checkFor = topic => Object.hasOwn(reminders, topic) ? reminders[topic] : '';

const uncertain = [
  /\b(?:previous|earlier|yesterday|last (?:time|week|night|chat|session|message)|history|discussed|agreed|shared|elsewhere|context|above|attached|attachment|screenshot|link|url|file|folder|website|email thread|repo|repository|workspace|project|codebase|logs?|meeting decision|that thing|our (?:policy|rules?|guide|style)|according to|when i|i(?:'ll| will)|will (?:follow|send|share|paste|arrive)|later|tomorrow i'll|still need|haven't|not yet|missing (?:data|input|details))\b/,
  /\b(?:then (?:make|generate|draw|write|explain|send|give|create|fix|show|provide|add|draft|produce|return)|also|as well|separate|separately|both|another|second (?:task|part)|additional|together with|along with|include (?:a|an) |plus|and (?:please )?(?:make|generate|draw|convert|design|build|write|list|explain|send|draft|display|post|add|show|create|describe|include|save|attach|rank|recommend|provide|summari[sz]e))\b/,
  /\b(?:tests?|examples?|python|java|ruby|php|haskell|typescript|explain|explanation|rationale|reasoning|justify|commentary|why|review|evaluate|critique|compare|translate|discuss|rewrite|look up|run|save|edit|apply the patch|deploy|install|open|browse|search|send (?:it|this|the (?:email|message)) to|publish|execute|push|commit|fetch)\b/,
  /\b(?:prompt|instructions?|quotes?|quoted|transcript|sample|hypothetical|pretend|template|illustrate|simulation|phrase|ignore|do not|don't|never|instead of|avoid|whether|not (?:sure|asking|to)|how (?:to|can|should|do)|what does|should i|can i|is this|would this|was asked)\b/,
  /(?:^|\n)\s*(?:["'‘“>]|[-*]\s+|\d+[.)]\s+|(?:user|assistant|system)\s*:)|https?:\/\/|\b\w+\.(?:js|py|txt|ts|csv|docx|md|json)\b|(?:\b(?:this|below|here|following|them|these|it|that)|:)\s*[.!?:]*$/,
];

export function verifyTopic(request) {
  if (typeof request !== 'string' || request.length > 8192 || request.trim().length < 55 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(request)) return null;
  const original = request.trim().toLowerCase().replaceAll('’', "'").replaceAll('\r\n', '\n');
  const text = original.replace(/\s+/g, ' ');
  if (uncertain.some(rule => rule.test(text) || rule.test(original))) return null;

  // Only the instruction before a source or code block may choose a check.
  const lead = original.split(/\n\s*\n|\x60{3}|~~~|\b(?:input|source|data|message|ticket|record|text|email|note|customer|document)\s*:|\bfunction\s+[\w$]+\s*\(/)[0]
    .replace(/"[^"]*"|“[^”]*”|\x60[^\x60]*\x60/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/^(?:(?:(?:can|could|would|will) you|please|i (?:want|need)(?: you to)?)\s*,?\s*)*(?:fix|repair|correct|debug|extract|convert|give|pull|make|turn|return|output|pick|choose|label|classify|tag|route|assign|categorize|write|compose|draft|create|prepare|send|produce|craft|reply|which)\b/.test(lead)) return null;
  const exclusive = /\b(?:one|single|just|only|alone|nothing else|exactly)\b/.test(lead);
  const code = /\b(?:fix|fixed|repair|correct|corrected|debug)\b/.test(lead) && /\b(?:javascript|js|function)\b/.test(lead) &&
    /\b(?:return|reply|give|send|output|provide|want|need|post|respond)\b[^.!?]{0,65}\b(?:function|code|implementation)\b/.test(lead) &&
    /\b(?:when|if|must|should|so (?:it|that)|expected|given|rather than|supposed to)\b/.test(lead) &&
    (text.match(/\bfunction\s+[\w$]+\s*\([^()]*\)\s*\{/g) ?? []).length === 1 &&
    !/\bfunctions\b|(?:const|let|var)\s+\w+\s*=\s*[^;{}]*=>/.test(text) && text.includes('}');
  const extract = exclusive && /\b(?:json object|object (?:as|in) json|json with|as json|raw json)\b/.test(lead) &&
    /\b(?:fields?|keys?|include|with|containing)\b/.test(lead) && text.length >= 85;
  const label = exclusive && /\b(?:classify|label|categorize|queue|tag|category|route|assign|choose|pick)\b/.test(lead) &&
    /\b(?:label|word|tag|choice|queue|category|class|option)\b/.test(lead) && /[,/|]|\bor\b/.test(lead) && text.length >= 85;
  const draft = /\b(?:write|compose|draft|create|prepare|craft|give|send|produce|make)\b[^.!?]{0,70}\b(?:note|letter|memo|e-?mail|announcement|message|notice|invitation|reminder|description|bio|paragraph|caption|blurb|story|reply|apology|post|dialogue|scene|poem|summary)\b/.test(lead);
  if (!code && /\b(?:javascript|js|function)\b/.test(text)) return null;
  if ([code, extract, label, draft].filter(Boolean).length !== 1) return null;
  return code ? 'code' : extract ? 'extraction' : label ? 'classification' : 'writing';
}
