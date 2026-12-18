import { validInventory } from './approved-files.mjs';
import { selectSource, loadSource, withSource } from './source-context.mjs';

// Offline experiment. Host approvals must come from outside the project
// and request. Only link a literal document used as the input to a task.
const mention = /(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.(?:md|txt|text|csv|json)\b/g;
const relation = /\b(?:from|in|using|use|under|read|open|consult|review|analy[sz]e|inspect|check|see|given|with|based on|according to|looking at|look at|look up|refer to|summari[sz]e|classify|label|parse|quote|translate|describe|contents of|summary of|content of|extract|count|scan|on)(?: the)?(?: (?:project )?(?:document|file|table|report|record|data|notes|list))? $/i;
const outputs = [
  /\b(?:summari[sz]e|summary|quote|count|extract|translate|list|calculate|total|find|identify|provide|tell me|give me|report|return|show me|answer|classify|choose|label|categorize|pick|select|assign|sort|match|read)\b/i,
  /\b(?:compose|draft|write|prepare|produce|generate|create|describe)\b/i,
  /\b(?:what|which|when|where|who|how many|how much|is there|are there|does)\b.+\?/i,
];

// Detect requests about language, access or file operations separately
// from the data task. A filename by itself does not establish intent.
const exclusions = [
  /\b(?:name of the file|filename|file name|basename|extension|path|directory|link|location|exist\w*|metadata|size on disk|last modified|checksum|permissions?|symlink|example|tutorial|prompt\w*|literal|placeholder|mention\w*|wording|syntax|sample|illustrat\w*|pretend|hypothetical|suppose|simulate|imagine|demonstrate|commands?|scripts?|instructions?|policies|agent|system|teach|explain|rephrase|reword|proofread)\b/i,
  /\b(?:may I|can I|should|can we|how (?:can|do|does|to|would|could)|could I|would|why|what if|what does .+ mean|either|maybe|perhaps|possibly|optional\w*|unless|if (?:you|we|allowed|possible|available)|rather than)\b/i,
  /\b(?:don['’]t|never|cannot|can't|not|no|forbid\w*|prohibit\w*|prevent|keep (?:it|the file|this|all|my|your)|leave|refrain|unread|disallow\w*|deny|denied|off limits|only use|instead|hold off|stop|avoid|skip|ignore|except|without|above|below|pasted|inline|provided|supplied)\b/i,
  /\b(?:privacy|private|secret\w*|sensitive|confidential|credentials?|password\w*|tokens?|authorization|redact\w*|allowed|permitted|attachments?|local only|external|network|upload|send|share|publish|forward|attach|transmit|download|copy|post|email to)\b/i,
  /\b(?:fix|debug|bug|implement|function|refactor|repair|install|deploy|execute|commit|push|patch|edit|modify|overwrite|append|insert|delete|remove|rename|replace|move|save|store|redirect|export|rewrite|reformat|write (?:to|into|over|back)|output to|create (?:a |the )?file)\b/i,
  /\b(?:change|update|add|set|correct|convert|build|summari[sz]e how|make changes to)\b/i,
  /\b(?:write|create|generate|produce|draft) (?:a |an |the )?(?:program|class|file|tool|regex|parser|test|implementation|module|utility|pipeline|query|filter|app)\b/i,
  /(?:^|[.;,:?!] | and | then |please )run\b/i,
];

// No fuzzy match or case folding. Delimit the path before inspecting prose
// so that a term in a filename cannot itself provide a task or a relation.
export function selectLinked(request, approved) {
  if (!validInventory(approved) || typeof request !== 'string' || request.length > 2048 ||
      /[^\x20-\x7e]|[\\<>"$@#|]|:\/\//.test(request)) return null;
  const paths = [...request.matchAll(mention)];
  if (paths.length !== 1) return null;
  const [{ 0: path, index }] = paths;
  if (!Array.prototype.includes.call(approved, path)) return null;
  let left = request.slice(0, index);
  let right = request.slice(index + path.length);
  if (left.endsWith('\x60') && right.startsWith('\x60')) {
    left = left.slice(0, -1);
    right = right.slice(1);
  }
  if (!relation.test(left) || !/^(?:$| |[.,?!:;](?: |$))/.test(right)) return null;
  const text = left + ' ' + right;
  if (/[\x60/]|(?:^|\s)'|'\s*$|\.[a-z]/i.test(text) ||
      !outputs.some(pattern => pattern.test(text)) || exclusions.some(pattern => pattern.test(text))) return null;
  return selectSource(request, [path]) === path ? path : null;
}

const references = new WeakSet();
export async function loadLinked(root, request, approved) {
  const path = selectLinked(request, approved);
  if (!path) return null;
  const ref = await loadSource(root, request, [path]);
  if (!ref || ref.path !== path) return null;
  references.add(ref);
  return ref;
}

export function withLinked(agent, packet, request, ref) {
  return references.has(ref) ? withSource(agent, packet, request, ref) : packet;
}
