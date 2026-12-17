// Small local classifier for optional verification reminders. Only a trained
// score and task ID drive selection. Raw words never enter the agent role.
const topics = [null, 'code', 'extraction', 'classification', 'writing'];

function features(text) {
  const words = text.toLowerCase().replaceAll('’', "'").match(/[a-z]+(?:'[a-z]+)?|\d+|[{}?!:;,\n]/g) ?? [];
  const keys = new Set(['bias']);
  for (const [i, token] of words.entries()) {
    const word = /^\d/.test(token) ? '#' : token;
    keys.add('w ' + word);
    if (i < 4) keys.add('start ' + word);
    if (i && !/^\d/.test(words[i - 1])) keys.add('p ' + words[i - 1] + ' ' + word);
  }
  if (text.length >= 110) keys.add('detailed');
  if (text.length >= 200) keys.add('long');
  if (/\n\s*\n/.test(text)) keys.add('multiline');
  if (/\bfunction\s+\w+\s*\(/i.test(text)) keys.add('function');
  if (/["“”]/.test(text)) keys.add('quoted');
  return [...keys];
}

function probabilities(weights, keys) {
  const logits = Array(topics.length).fill(0);
  for (const key of keys) {
    const vector = weights.get(key);
    if (vector) for (let k = 0; k < vector.length; k++) logits[k] += vector[k];
  }
  const max = Math.max(...logits);
  const scores = logits.map(v => Math.exp(v - max));
  const sum = scores.reduce((a, b) => a + b, 0);
  return scores.map(v => v / sum);
}

// Use only labeled examples, never benchmark tasks, user files or answers.
// Fixed order, feature pruning and full-batch updates keep training repeatable.
export function trainChecks(cases) {
  const frequency = new Map();
  const rows = cases.map(({ request, topic }) => {
    if (typeof request !== 'string' || !request.trim() || request.length > 8192 ||
        !topics.includes(topic)) throw new Error('Invalid training example.');
    const keys = features(request);
    for (const key of keys) frequency.set(key, (frequency.get(key) ?? 0) + 1);
    return { keys, label: topics.indexOf(topic) };
  });
  const weights = new Map([...frequency].filter(([, n]) => n >= 3).map(([key]) => [key, topics.map(() => 0)]));
  for (const row of rows) row.keys = row.keys.filter(k => weights.has(k));
  for (let epoch = 0; epoch < 100; epoch++) {
    const gradients = new Map([...weights].map(([k, v]) => [k, v.map(w => -0.45 * w)]));
    for (const { keys, label } of rows) {
      const scores = probabilities(weights, keys);
      for (const key of keys) {
        const vector = gradients.get(key);
        for (let k = 0; k < scores.length; k++) vector[k] += Number(k === label) - scores[k];
      }
    }
    for (const [key, vector] of weights) {
      const step = 0.012 / (1 + epoch / 60);
      const gradient = gradients.get(key);
      for (let k = 0; k < vector.length; k++) vector[k] += gradient[k] * step;
    }
  }
  return weights;
}

// A high statistical score cannot establish that the request is self-contained.
// Require a recognizable deliverable. Abstain on missing inputs or extra work.
function compatible(request, id) {
  const text = request.toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ');
  if (/\b(?:as before|same (?:details|thing|format|way)|config(?:uration)?|fixtures?|production|specs?|depends on|not (?:supplied|provided|included)|isn't (?:supplied|provided|included)|unavailable|integration suite|pull request|post (?:a|to|it)|sql|shell|command line|send it|calendar invite|test suite|run (?:our|my|your|a)|the meeting|we (?:decided|chose))\b/.test(text) ||
      /["“'‘]\s*(?:please )?(?:fix|repair|extract|choose|write|draft|compose|classify|correct)\b/.test(text)) return false;
  if (/\b(?:previous|earlier|yesterday|last (?:time|week|night|chat|session|message)|we (?:discussed|agreed)|elsewhere|attached|attachment|screenshot|folder|workspace|repository|repo|logs?|style guide|meeting decision|i'll|we'll|i will|will (?:send|share|paste|arrive)|next message|not yet|haven't|later|external|on disk|my project|your files|uploaded|above|our (?:rules|conventions|spec|standard|policy))\b/.test(text)) return false;
  if (/\b(?:prompt|transcript|quoted|example|sample|critique|translate|evaluate|demonstrate|don't|do not|never|instead of|unsure|whether|not asking|what does|how (?:would|should|do|can)|can i|should i|explain|explanation|reasoning|justify|also|separate(?:ly)?|both functions|two (?:things|tasks|requests|versions)|as well|in addition|along with|followed by|publish|deploy|save|execute|commit|send (?:it|this) to|run (?:the|this|it)|browse|open the|look up)\b|(?:^|\s)https?:|^[>"'“‘]|\b\w+\.(?:js|ts|md|txt|csv|py|log|json)\b/.test(text)) return false;
  if (/\b(?:and|then|plus|but)\s+(?:please\s+)?(?:write|list|design|create|post|generate|build|draft|classify|extract|add|include (?:a|an)|recommend|propose|give me a|provide a|send a|produce a)\b/.test(text)) return false;
  const js = (text.match(/\bfunction\s+[\w$]+\s*\([^()]*\)\s*\{/g) ?? []).length;
  if (id === 'code') return js === 1 && text.includes('}') && !/\b(?:python|typescript|java|tests?|functions|specification|port|pseudocode)\b/.test(text) &&
    /\b(?:fix|fixed|repair|repaired|correct|corrected|patch|bug|broken|wrong)\b/.test(text) &&
    /\b(?:should|when|so (?:it|the)|if|must|expected|supposed to|want|need|instead|given)\b/.test(text);
  if (js) return false;
  if (id === 'extraction') return /\bjson\b/.test(text) && !/\b(?:array of objects|jsonl|schema|csv|table|objects|yaml|xml)\b/.test(text);
  if (id === 'classification') return /\b(?:one|single|only|just|exact|alone)\b/.test(text) &&
    /,|\/|\||\bor\b/.test(text) && !/\b(?:json|per item|for each)\b/.test(text);
  return id === 'writing' && /\b(?:draft|write|compose|craft|prepare|give me|i need|create|turn)\b/.test(text) && !/\bjson\b/.test(text);
}

export function candidate(weights, request) {
  if (typeof request !== 'string' || request.length > 8192 || request.trim().length < 60 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(request)) return null;
  const scores = probabilities(weights, features(request));
  const score = Math.max(...scores);
  const topic = topics[scores.indexOf(score)];
  return topic && compatible(request.trim(), topic) ? { topic, score } : null;
}
