import { Script } from 'node:vm';
import { jsonObject } from './json-object.mjs';

// Inspect only unquoted instructions before a marked payload. Check the entire
// request separately for conflicting deliverables, even after a data marker.
function directions(request) {
  if (typeof request !== 'string' || !request.trim() || request.length > 16000) return '';
  const text = request.replaceAll('\r\n', '\n');
  if (/[\u202a-\u202e\u2066-\u2069]/u.test(text)) return '';
  const constraints = text
    .replace(/\b(?:no|without|avoid|omit|do not (?:use|include|add)|don['’]t (?:use|include|add)) (?:any |a )?(?:(?:surrounding|extra|additional|other|markdown|code) )?(?:formatting|fences?|blocks?|backticks?|markdown|wrappers?|explanations?|prose|text|commentary|preamble|quotes?|punctuation)\b(?:,? (?:and |or )?(?:code )?(?:explanations?|commentary|prose|markdown|fences?|backticks?|extra text)\b)*/gi, ' ')
    .replace(/\b(?:and |or )?(?:nothing else|no other text)\b/gi, ' ');
  if (/\b(?:markdown|fences?|fenced|backticks?|wrapp?ed|wrap|html|xml|yaml|csv|ndjson|jsonl|table|code block|explain|explanation|reasoning|rationale|commentary|preamble|followed by|along with|as well as|also|then|instead|negate|never|do not|don['’]t|must not|prefix|suffix|append|surround|enclose|template|prompt|schema|tutorial|demonstrate|sample|example|pseudocode)\b/i.test(constraints)) return '';
  if (/\b(?:below|above|underneath|tilde|blockquotes?|indented|indentation|or nothing|or else|otherwise|alternative|instead of|(?:if|unless)\b[^.!?\n]{0,80}\b(?:print|give|say|send|reply|return|output|provide))\b/i.test(constraints)) return '';
  if (/\b(?:write|compose|draft|edit|review|translate|discuss|describe|summari[sz]e|compare|critique|evaluate|plan|show|teach|document)\b/i.test(constraints) ||
      /\b(?:and|or|plus|but|with|including|include)\s+(?:(?:print|return|provide|give|include|add|send|write|show|output|produce)\s+)?(?:(?:a|an|the|brief|short|one|second|another|additional)\s+)*(?:note|sentence|paragraph|summary|reason|justification|description|message|heading|title|analysis|confidence|score|list|explanation|object|label)\b/i.test(constraints)) return '';
  return text
    .replace(/^(?:[ \t]*>.*|[ \t]*\|.*)$/gm, ' ')
    .replace(/(?:\x60{3}|~~~)[\s\S]*?(?:\x60{3}|~~~|$)/g, ' ')
    .replace(/\x60[^\x60\n]*\x60|"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|\B'[^'\n]*'/g, ' ')
    .split(/(?:^---\s*$|<\w+[^>]*>|\b(?:source|data|input|text|payload|ticket|customer|report|record|email|message|note|document|passage|feedback|review|log|transcript|excerpt|description|content|article|quote|example|comment|sample)s?\s*:)/im)[0]
    .replace(/\s+/g, ' ').trim();
}

const labelList = /\b[A-Za-z][\w-]{0,39}(?:\s*(?:,\s*(?:or\s+)?|\s+or\s+|[|/])\s*[A-Za-z][\w-]{0,39}\b){1,11}/g;

function labels(text) {
  const lists = [];
  for (const match of text.matchAll(labelList)) {
    const options = match[0].split(/\s*(?:,\s*(?:or\s+)?|\s+or\s+|[|/])\s*/);
    const before = text.slice(0, match.index);
    if (!/(?:\b(?:choices?|labels?|categories|options?|using|from|of|use|either|return|as|are|is|with|only)\s*[:=]?\s*|:\s*)$/i.test(before)) continue;
    if (options.length === new Set(options).size && options.every(v => !/^(?:and|not|but|if|or|the|only|one|just|please|no|use|for|with|return)$/i.test(v))) lists.push(options);
  }
  return lists.length === 1 ? lists[0] : null;
}

export function contract(request) {
  const text = directions(request);
  if (!text || !/^(?:(?:can|could|would|will) you |i (?:want|need)(?: you to)? |please[ ,]+)*(?:extract|parse|read|convert|pull|take|find|identify|create|give|provide|turn|using|from|return|output|send|respond|reply|print|produce|emit|capture|get|classify|categorize|categorise|label|pick|choose|select|assign|route|fix|debug|correct|repair|patch|update|change)\b/i.test(text)) return null;
  if (/\b(?:not (?:a |an |one )?(?:json|label|single|only)|two (?:objects?|labels?)|one (?:object|label) (?:per|for each)|multiple (?:objects?|labels?)|or (?:plain text|a (?:string|list|number)))\b/i.test(text)) return null;
  const exclusive = /\b(?:only|just|solely|nothing else|exactly (?:one|1)|raw|bare|plain|unadorned|no (?:other |extra )?(?:text|prose|markdown|commentary|explanation)|without (?:any )?(?:markdown|prose|fences))\b/i.test(text);
  if (!exclusive) return null;
  const json = /\bjson\s+object\b/i.test(text);
  const js = /\b(?:javascript|js)\b/i.test(text);
  const label = /\b(?:label|classify|categorize|categorise|classification|category|assign|route|pick|choose|select)\b/i.test(text);
  if (json && !js && !label && !/\b(?:array|objects|function|script|program|code to|or a|json string|json file|or the|or null|or an|alternatively)\b/i.test(text) &&
      /\b(?:return|produce|give|reply|respond|send|emit|output|print|into|as|provide|want|need|result|answer|response|format|in)\b[: ]+(?:(?:it|me|your|the|with|must|should|be|include|as|an?|one|1|exactly|single|just|only|plain|raw|valid|bare|unadorned|flat|compact|strict|well-formed) ){0,9}json object\b/i.test(text) &&
      /\b(?:(?:only|just|solely|exactly|raw|plain|bare|unadorned)\b[^.!?:;]{0,38}\bjson object|json object only|nothing else|no (?:other |extra )?(?:text|prose|markdown|commentary|explanation)|without (?:any )?(?:markdown|prose|fences))\b/i.test(text)) {
    return { topic: 'extraction' };
  }
  if (/\bjson\b/i.test(text)) return null;
  if (js && !label && /\b(?:fix|debug|repair|correct|patch|update|change)\b/i.test(text) &&
      /\bfunction\b/i.test(text) && /\b(?:return(?:ing)?|give|output|reply|send|provide|respond|print)\b[^.!?]{0,80}\b(?:function|code|javascript|js)\b/i.test(text)) {
    return { topic: 'code' };
  }
  if (!js && label && !/\b(?:program|script|function|multiple|multi-label)\b/i.test(text)) {
    const options = labels(text);
    if (options) return { topic: 'classification', options };
  }
  return null;
}

// Only compile syntax. Never run or fix the program. If an earlier closing
// brace could end the declaration, the rest may be a second statement.
function oneFunction(body) {
  const code = body.trim().replace(/;$/, '').trimEnd();
  if (code.length > 16384 || !/^function\s+[A-Za-z_$][\w$]*\s*\([\s\S]*\}$/.test(code)) return false;
  const ends = [...code.matchAll(/}/g)];
  if (ends.length > 32) return false;
  for (const { index } of ends) {
    try {
      new Script('"use strict";\n' + code.slice(0, index + 1));
      return index === code.length - 1;
    } catch {
      // An inner brace normally leaves the outer function incomplete.
    }
  }
  return false;
}

export function deliver(request, answer) {
  const choice = contract(request);
  const original = { topic: choice?.topic ?? null, text: answer };
  if (!choice || typeof answer !== 'string' || answer.length > 65536) return original;
  if (choice.topic === 'extraction') return { ...original, text: jsonObject(answer) };
  const reply = answer.trim();
  if (choice.topic === 'classification') {
    if (choice.options.includes(reply)) return original;
    const match = /^(?:\x60{3}(?:text|plaintext)?[ \t]*\r?\n([\w-]+)\r?\n\x60{3}|(\x60|\*\*|"|')([\w-]+)\2)$/.exec(reply);
    const value = match?.[1] ?? match?.[3];
    return choice.options.includes(value) ? { ...original, text: value } : original;
  }
  const fenced = /^\x60{3}(?:js|javascript)?[ \t]*\r?\n([\s\S]+?)\r?\n\x60{3}$/i.exec(reply);
  const body = fenced?.[1];
  return body && !body.includes('\x60\x60\x60') && oneFunction(body) ? { ...original, text: body } : original;
}
