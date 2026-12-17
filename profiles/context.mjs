import { select } from './select.mjs';

// Only explicit, paired markers in a project owner's guide make text optional.
// A malformed, repeated, nested or quoted marker disables the whole transform.
function projectGuide(source, topic) {
  const seen = new Set();
  const keep = [];
  let active, content = false, fence;
  if (!source || source.length > 32768 || source.includes('<!--')) return source;
  for (const line of source.split('\n')) {
    if (fence) {
      if (fence.test(line)) fence = null;
    } else {
      const start = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (start) fence = new RegExp('^ {0,3}' + start[1][0] + '{' + start[1].length + ',}\\s*$');
    }
    if (/^[\s>]*#+\s*(?:end\s+)?optional\s+reference/i.test(line)) {
      if (fence) return source;
      const opening = /^## Optional reference \((code|classification|extraction|writing)\)$/.exec(line);
      if (opening) {
        if (active || seen.has(opening[1])) return source;
        active = opening[1];
        seen.add(active);
        content = false;
      } else if (line === '## End optional reference' && active && content) {
        if (active === topic) keep.push(line);
        active = undefined;
        continue;
      } else return source;
    } else if (active && line.trim()) content = true;
    if (!active || active === topic) keep.push(line);
  }
  if (active || fence || seen.size < 2 || !seen.has(topic)) return source;
  return keep.join('\n');
}

export function topicOf(request) {
  if (typeof request !== 'string' || !request.trim() || request.length > 16000) return null;
  // Mixed requests, explicit guide questions and ambiguous pronouns keep all references.
  if (/\b(?:never|do not|don['’]t|avoid|instead of|without|not to)\s+(?:\w+\s+)?(?:draft|writ|extract|classif|fix|repair|debug|rout|respond|reply|convert)/i.test(request)) return null;
  if (/\b(?:it|this|that|those|them|these|something|the above|as before)\s*[.!?]*\s*$/i.test(request)) return null;
  if (/\b(?:AGENTS\.md|CLAUDE\.md|all (?:sections|guides|rules)|optional reference|previous (?:task|answer))\b/i.test(request)) return null;
  if (/(?:\b(?:also|then|and|or|plus)\s+|[.;?!\n]\s*)(?:please\s+)?(?:write|draft|compose|reply|classify|label|route|extract|fix|repair|debug|implement|summari[sz]e)\b/i.test(request)) return null;
  const intents = new Set();
  const selected = select(request);
  if (selected) intents.add(selected);
  const intro = request.split(/(?:\n|[`"“]|\b(?:data|input|source|ticket|message|log|report):)/i)[0].slice(0, 320);
  if (/\b(?:explain|describe|compare|discuss|review)\b/i.test(intro)) return null;
  if (/\b(?:fix|repair|debug|correct|patch|implement|update)\b.*(?:\b(?:javascript|js|function|code|implementation|bug|method)\b|\bsolve\s*\()/i.test(intro)) intents.add('code');
  if (/\b(?:classif(?:y|ication)|categori[sz]e|which (?:queue|label)|route (?:the|this|a)|choose (?:the|a) (?:queue|label))\b/i.test(intro)) intents.add('classification');
  if (/\b(?:reply|respond|send a (?:note|message)|write (?:a |the )?(?:reply|message|email|response))\b/i.test(intro) &&
      !/\b(?:reply|respond) (?:only |with |in |using )|\b(?:json|label|function)\b/i.test(intro)) intents.add('writing');
  if (/\b(?:extract|pull|convert|capture|turn|parse|record|return|output|format|fill|create)\b.*\bjson\b/i.test(intro)) intents.add('extraction');
  return intents.size === 1 ? [...intents][0] : null;
}

export function chooseGuide(source, request, enabled) {
  const topic = topicOf(request);
  if (topic && enabled.includes(topic)) {
    const guide = projectGuide(source, topic);
    if (guide !== source) return { guide, topic };
  }
  return { guide: source, topic: null };
}

// Match the first, self-contained user turn from the native CLI. A request or
// document that happens to quote the guide must never become a replacement site.
export function projectTurn(agent, packet, request, source, enabled) {
  const messages = agent === 'codex' ? packet.input : agent === 'claude' ? packet.messages : null;
  if (!Array.isArray(messages) || messages.some(m => !m || typeof m.role !== 'string') ||
      !source || !request || request.includes(source)) return null;
  const users = messages.filter(m => m.role === 'user');
  if (users.length !== (agent === 'codex' ? 2 : 1) || messages.some(m => m.role === 'assistant')) return null;
  const parts = users[0].content;
  const last = users.at(-1).content;
  const type = agent === 'codex' ? 'input_text' : 'text';
  if (!Array.isArray(parts) || !Array.isArray(last) || last.at(-1)?.type !== type ||
      last.at(-1).text !== request || parts[0]?.type !== type || typeof parts[0].text !== 'string') return null;
  const text = parts[0].text;
  const offset = text.indexOf(source);
  if (offset < 0 || text.lastIndexOf(source) !== offset || parts[0] === last.at(-1)) return null;
  const choice = chooseGuide(source, request, enabled);
  if (choice.topic) {
    parts[0].text = text.slice(0, offset) + choice.guide + text.slice(offset + source.length);
  }
  return choice;
}
