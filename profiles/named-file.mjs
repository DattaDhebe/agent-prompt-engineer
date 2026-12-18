import { validInventory } from './approved-files.mjs';
import { loadSource, selectSource, withSource } from './source-context.mjs';

// Experiment for hosts with a separate, explicit list of documents approved
// for local inference. Never take approvals from the request or a model.
const document = /(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.(?:md|txt|text|csv|json)\b/g;
const action = /\b(?:read|inspect|consult|use|using|open|check|review|look up|look at|based on|according to|from|in|of|about|with|for|summari[sz]e|classify|label|categorize|extract|analy[sz]e|translate|explain|describe|parse|count|list|quote|reference|given|see|scan|examine|consider|process)(?: the)?(?: (?:project )?(?:file|document|report|record|data|contents? of))? $/i;
const task = /\b(?:read|summari[sz]e|summary|classify|classification|assign|label|choose|pick|categorize|extract|analy[sz]e|translate|explain|describe|parse|count|list|quote|identify|find|give|tell|report|show|return|reply|respond|answer|draft|compose|write|prepare|create|produce|generate|turn|what|which|when|where|who|how many|how much|is there|does|are there)\b/i;
const meta = /\b(?:how (?:can|could|would|do|to)|should I|can I|may I|could I|would you|should you|what (?:if|would|does it mean)|why|rather than|as text|as a string|instructional|demonstrate|simulate|describe how|explain how|design a|improve|rephrase|discuss|teach|prohibit|deny|exclude|blocked|refrain|keep out|leave alone|off limits|forbidden)\b/i;
const editing = /\b(?:code|script|function|debug|fix|bug|edit|modify|overwrite|update|change|append|add|insert|set|remove|delete|replace|rename|patch|move|save|commit|push|deploy|run|implement|install|refactor|repair|correct|rewrite|convert|reformat|execute|upload|share|send|forward|publish|post|transmit|attach|include the file|write (?:to|into|over)|output to|redirect|export|create (?:a |the )?file)\b/i;
const uncertain = /\b(?:ignore|skip|avoid|instead|except|exclude|omit|without|never|unread|forbid|prevent|disallow|only use|no|not|cannot|[a-z]+n['’]t|either|unless|maybe|possibly|might|whether|if (?:you|allowed|possible|available|it exists)|pretend|suppose|imagine|hypothetical|example|sample prompt|phrase|literal|wording|sentence means|filename|file name|path|instruction[s]?|prompt[s]?|system|policy|rules?|tutorial|model|agent|secret[s]?|sensitive|private|confidential|password[s]?|credentials?|attachments?|redact|restrictions?|permissions?|privacy|allowed|permitted|metadata|pasted|inline|supplied|provided|above|below)\b/i;

// Prefer a missed opportunity over opening a file based on its basename,
// a topic match, a quoted example or a reference to an edit destination.
export function selectNamed(request, approved) {
  if (!validInventory(approved) || typeof request !== 'string' || !request.trim() || request.length > 2048 ||
      /[^\x20-\x7e]|[\\<>"$@#|]|:\/\//.test(request)) return null;
  const mentions = [...request.matchAll(document)];
  if (mentions.length !== 1) return null;
  const [{ 0: path, index }] = mentions;
  if (!Array.prototype.includes.call(approved, path)) return null;
  let left = request.slice(0, index);
  let right = request.slice(index + path.length);
  if (left.endsWith('\x60') && right.startsWith('\x60')) {
    left = left.slice(0, -1);
    right = right.slice(1);
  }
  if (!action.test(left) || !/^(?:$| |[.,?!:;](?: |$))/.test(right)) return null;
  const prose = left + ' ' + right;
  if (/[\x60/]|(?:^|\s)'|'\s*$|[\w-]\.[a-z]\w*/i.test(prose) ||
      !task.test(prose) || meta.test(prose) || uncertain.test(prose) || editing.test(prose)) return null;
  if (/\b(?:write|create)\b/i.test(prose) &&
      !/\b(?:write|create) (?:an? |the )?(?:short |brief |concise )?(?:summary|note|message|email|reply|paragraph|report|announcement|response|draft|blurb)\b/i.test(prose)) return null;
  return selectSource(request, [path]) === path ? path : null;
}

const approvedRefs = new WeakSet();

export async function loadNamed(root, request, approved) {
  const path = selectNamed(request, approved);
  if (!path) return null;
  const ref = await loadSource(root, request, [path]);
  if (!ref || ref.path !== path) return null;
  approvedRefs.add(ref);
  return ref;
}

// Only a reference created here can be applied. The underlying adapter
// binds it to the original user text and keeps data out of instructions.
export function withNamed(agent, packet, request, ref) {
  return approvedRefs.has(ref) ? withSource(agent, packet, request, ref) : packet;
}
