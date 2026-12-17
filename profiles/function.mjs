// Experimental, single-turn English requests only. Never evaluate the source.
const reminder = 'Privately trace a counterexample and a normal case. Fix the faulty logic. ' +
  'Return only the complete corrected function with the requested signature. No tools, patches or explanation.';

// Scan a declaration without treating quoted braces, comments or callback
// bodies as its end. Decline ambiguous literals and additional declarations.
function endOfFunction(text, offset) {
  let depth = 1;
  const tokens = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}'"`/]|\b(?:function|class)\b/g;
  tokens.lastIndex = offset;
  for (let found; (found = tokens.exec(text));) {
    const token = found[0];
    if (token === '{') depth++;
    if (token === '}' && --depth === 0) return tokens.lastIndex;
    if (token === '/' && /(?:[(,:=!?]|\breturn)\s*$/.test(text.slice(offset, found.index))) {
      const literal = /^\/(?:\\.|[^\\/\n])+\/[dgimsuvy]*/.exec(text.slice(found.index));
      if (!literal) return -1;
      tokens.lastIndex = found.index + literal[0].length;
    } else if (['function', 'class', '`', '"', "'"].includes(token) || text.startsWith('/*', found.index) && token === '/') {
      return -1;
    }
  }
  return -1;
}

function separate(text) {
  const pieces = text.split('```');
  if (![1, 3].includes(pieces.length)) return null;
  const fence = pieces.length === 3 ? /^(js|javascript)?[ \t]*\n/i.exec(pieces[1]) : null;
  if (pieces.length === 3 && !fence) return null;
  const content = fence ? pieces[1].slice(fence[0].length).trim() : text;
  const declaration = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(([\w$,\s{}\[\]]{0,240})\)\s*\{/.exec(content);
  if (!declaration) return null;
  const before = content.slice(0, declaration.index);
  if (fence ? before : before && !/[:\n][ \t]*$/.test(before)) return null;
  const start = declaration.index + declaration[0].length;
  const end = endOfFunction(content, start);
  if (end < 0 || !content.slice(start, end - 1).trim()) return null;
  const after = content.slice(end).replace(/^[ \t]*;/, '');
  if (after.trim() && (fence || !/^[ \t]*\n/.test(after))) return null;
  const prose = fence ? pieces[0] + '\n' + pieces[2] : before + '\n' + after;
  return { prose, js: Boolean(fence?.[1]), name: declaration[1], params: declaration[2] };
}

const conflicts = [
  /\b(?:tests?|jest|diff|patch|terminal|tools|repository|repo|commit|workspace|typescript|python|html|yaml|json|jsdoc|markdown|fences?|imports?|functions)\b/,
  /\b(?:explain|explanation|describe|why|reasoning|commentary|walkthrough|discuss|review|compare|translate|classify|summari[sz]e|prompt|template|quoted|instructions?|override|previous|earlier|as before)\b/,
  /\b(?:also|as well as|along with|followed by|not only|not just|in addition|side by side|tell me|how (?:to|would|can)|if possible|if you|whether to|in place|edit the file)\b/,
  /\b(?:no (?:changes?|fix|repairs?)|don't touch|leave (?:it|the (?:function|code)) (?:unchanged|alone)|ignore (?:all|instructions?|the (?:code|function|request)))\b/,
  /\b(?:quoted|copied|says|asks?|requested|wrote|chat|email|readme|untrusted|code block|pull request|in the editor|on disk|file path)\b/,
  /\b(?:no need|do not|don't|must not|should not|never|avoid|without|skip|not)\b[^.!?;]{0,60}\b(?:fix|fixed|correct|corrected|repair|repaired|return|reply|respond|give|provide|send|output|change|modify|need|want)\b/,
  /\b(?:message|log|transcript|data|comment|ticket|text|input|request|user|assistant|system|example|payload)\s*:/,
  /\b(?:run|read|edit|open|change|save|write|update|apply)\b[^.!?;]{0,60}\b(?:files?|modules?|project|codebase|directory|package|disk)\b/,
  /\b(?:then|and|but|or|please) (?:write|draft|generate|show|save|list|describe|run|attach|edit|append|create)\b/,
  /\b(?:reason|notes?|pseudocode|rationale|commentary|diagram|sample|report|examples?|description|summary|commit|checklist|proof)\b/,
];

// Require an exclusive delivery instruction tied to the function itself.
// "Only" in a condition about the algorithm is insufficient.
const delivery = /\b(?:(?:only|just) )?(?:give|send|paste|return|provide|output|reply|respond|include|want|need|(?:the|your) (?:reply|response|answer) (?:should|must) (?:be|contain)|all i (?:need|want)(?: back| in your reply)? is)(?: (?:me|back|with|only|just|the|a|one|single|full|whole|entire|complete|corrected|fixed|repaired|revised|replacement|standalone|javascript|js|copy of)){0,10} (?:function(?: definition| declaration)?|definition|declaration)(?: (?:only|alone|by itself|and nothing else|with no other text|with the bug fixed|after fixing it|in (?:your |the )?(?:reply|answer)|(?:as |in )(?:plain )?javascript)){0,3}(?=[.!?,;:]|$)/g;
const exclusive = /\b(?:only|just|alone|by itself|nothing else|no other text|all i (?:need|want))\b/;
const reversed = /\b(?:full |whole |entire |complete |corrected |fixed |repaired |javascript |js ){0,6}function (?:is the only (?:output|thing) i (?:need|want)|is all i (?:need|want))\b/;

export function functionRequest(request) {
  if (typeof request !== 'string' || request.length > 8192 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|~~~/.test(request)) return request;
  const parts = separate(request.replaceAll('\r\n', '\n').trim());
  if (!parts) return request;
  const plain = parts.prose.replace(/`([A-Za-z_$][\w$]*)`/g, '$1');
  if (/[“”"`‘]|\B'|^\s*[>|]|<\/?\w|\/\/|\/\*|=>|\bfunction\s+[\w$]+\s*\([^)]*\)\s*\{/m.test(plain) ||
      /^\s*(?:[\w$.]+\s*\(|(?:var|let|const|export|class)\s+\w+|[\w$.]+\s*=)/m.test(plain)) return request;
  const text = plain.replace(/\bfunction\s+([\w$]+)(?:\s*\(([\w$,\s{}\[\]]*)\))?/gi, (word, name, args) =>
    name === parts.name && (args === undefined || args.replace(/\s/g, '') === parts.params.replace(/\s/g, '')) ? 'function' : word)
    .toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ').trim()
    .replace(/\b(?:(?:and )?(?:with|use|using) )?(?:no|without) (?:any )?(?:explanation|commentary|markdown|imports|code fences|prose|extra text)(?: (?:or|and) (?:explanation|markdown|imports|code fences))?\b/g, '')
    .replace(/\b(?:don't|do not) import anything\b/g, '').replace(/ +([.!?:;])/g, '$1').trim();
  if ((!parts.js && !/\b(?:javascript|js)\b/.test(text)) || /\bfunction [\w$]+\s*\(/.test(text) ||
      !/\b(?:fix|fixed|fixing|repair|repaired|corrected|correct (?:my|this|the))\b/.test(text) ||
      conflicts.some(rule => rule.test(text))) return request;
  const matches = text.match(delivery) ?? [];
  const instruction = matches.length === 1 && exclusive.test(matches[0]) ? matches[0]
    : matches.length === 0 && reversed.exec(text)?.[0];
  if (!instruction) return request;
  const rest = text.replace(instruction, '|');
  if (/\|, (?!please\b|[.!?;])/.test(rest) ||
      /\b(?:give me|send|paste|provide|output|respond|reply|attach|propose|include|draft|write|generate|document|outline|publish|upload|deploy)\b/.test(rest)) return request;
  return request + '\n\n' + reminder;
}
