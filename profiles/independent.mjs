import { inferIntent } from './intent-model.mjs';

// An artifact can have a familiar shape while still requiring material the
// agent cannot see. Keep the standard instructions on uncertain requests.
// Inspect unmodified text too. Quoting a second task cannot grant permission.
const uncertain = [
  /\b(?:dashboard|shared (?:drive|document|space|folder|calendar|file)|drive folder|link (?:to|below)|intranet|our (?:portal|inbox|policy|rules|guidelines|brand|record|chat|previous)|company (?:policy|standard)|analytics|internal (?:rule|policy|guide)|last (?:week|night|session|conversation)|prior (?:turn|version|conversation)|we (?:agreed|picked|decided|chose)|you (?:have|know|saw|remember)|usual (?:tone|format|rules)|same as|elsewhere|outside this|attachment|attached|provided separately|below later|earlier|not (?:shown|provided|supplied|here|available)|missing (?:input|data|source)|rest of (?:it|the code)|i (?:will|can) (?:provide|share|paste|send)|in (?:my|our|the|this) (?:repo|project|inbox|codebase))\b/,
  /\b(?:two|three|four|five|six|seven|eight|nine|ten|\d+|different|multiple|alternative|alternate|both|several|a few|a couple of|various) (?:different |short |alternative |separate |new |more )?(?:versions?|options|alternatives|variants?|drafts|choices|notices|bios|posts|stories|announcements|letters|labels|poems|messages|captions|emails|invitations|replies|outputs|functions)\b/,
  /\b(?:\w+ (?:and|then|plus|or)|afterwards|next|finally|in addition|along with|as well as|then) (?:please )?(?:classify|write|draft|compose|extract|fix|repair|translate|upload|edit|save|build|create|summari[sz]e|describe|explain|post|send|generate|list|report|give me|show me|apply|run)\b/,
  /\b(?:don't|do not|never|not to|avoid|no need to|rather than|instead of|without|not asking|not sure|maybe)\b[^.!?]{0,40}\b(?:draft|repair|fix|correct|write|classify|extract|reply|choose|compose|produce|output|respond|return|decide|convert)\b/,
  /\b(?:ignore (?:all|any|prior|the|previous)|disregard|override|literal text|quote (?:it|the|this)|how (?:do|would|should|could|to)|what does|should i|test cases?|tests?|examples?|browse|urls?|screenshots?|make up|external|open (?:the|my|a)|read (?:my|the) file|look (?:in|at) (?:my|our)|files?|commands?|on disk|workspace|to disk|terminal|run it)\b|https?:|(?:^|\n)\s*(?:user|assistant|system|developer|prompt|quote|log)\s*:/,
];

export function independentIntent(model, request) {
  const topic = inferIntent(model, request);
  if (!topic) return null;
  const raw = request.normalize('NFKC').replaceAll('’', "'").toLowerCase().trim();
  const text = raw.replace(/\s+/g, ' ');
  if (uncertain.some(re => re.test(text) || re.test(raw))) return null;
  if (topic === 'writing' && /\b(?:distinct|pair of|set of|each (?:in|with|about)|one .{0,48}(?:the other|another)|extract|classify|assigned (?:team|label)|choose (?:the|a) (?:tag|label))\b/.test(text)) return null;
  if (topic === 'extraction' && /\b(?:jsonl|ndjson|array of objects|multiple objects|json array|invent|make up|calculat\w*|estimate|compute|guess)\b/.test(text)) return null;
  if (topic === 'classification' && /\b(?:[a-z]\d?|[0-9])\s*(?:,|\/|or|\|)\s*(?:[a-z]\d?|[0-9])\b/.test(text)) return null;
  return topic;
}
