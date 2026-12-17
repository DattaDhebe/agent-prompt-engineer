// Suggestions are always drawn from a fixed vocabulary. Do not copy user
// requests, command lines, tool output or project files into instructions.
const commands = {
  npm: { test: 'npm test', build: 'npm run build' },
  pnpm: { test: 'pnpm test', build: 'pnpm run build' },
  yarn: { test: 'yarn test', build: 'yarn build' },
};

export function commandTopic(request) {
  if (typeof request !== 'string' || request.length > 160 || !/^[a-zA-Z '?.,-]+$/.test(request)) return null;
  const text = request.trim().toLowerCase().replace(/ +/g, ' ').replace(/[?.]$/, '')
    .replace(/^(?:please |hey,? |hi,? )/, '').replace(/,? please$/, '');
  const test = /\b(?:tests?|test suite|unit tests|test command|testing)\b/;
  const build = /\b(?:build|compile|build command|building)\b/;
  if (test.test(text) === build.test(text) || /\b(?:unit|ci|only|just|custom|instead|except|also|previous|without|specific|and|or|then|don't|not|explain|coverage|watch|release)\b/.test(text)) return null;
  const topic = test.test(text) ? 'test' : 'build';
  const plain = text.replace(/\b(?:the |this |our |my )?(?:repo|project|repository|package|codebase)(?:'s)?\b/g, 'project')
    .replace(/ (?:for|on|in) project$| (?:here|locally|in this checkout|from the root|by default)$/, '')
    .replace(/\b(?:the |our |this |project |default |standard |normal |regular |usual |full |entire |all |local )+/g, '')
    .replace(/\b(?:test suite|tests|testing)\b/g, 'test').replace(/\b(?:compile|building)\b/g, 'build')
    .replace(/\bbuild project$/, 'build');
  if (/^(?:(?:how (?:do|can|should) (?:i|we)|how to|what(?:'s| is) (?:command|way) to|(?:what|which) command (?:do|can|should) (?:i|we) (?:use|run) to|(?:what|which) command (?:will|can)?) (?:(?:run|start|execute|trigger) )?(?:test|build)|(?:what(?:'s| is)|(?:can|could) you (?:give|tell|show) me|tell me|remind me of|show me|give me|i need) (?:command (?:for|to run) (?:test|build)|(?:test|build) command)|(?:test|build) command|command (?:for|to run) (?:test|build)|(?:what|which) command (?:runs|starts|executes) (?:test|build))$/.test(plain)) return topic;
  return null;
}

const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
export const projectCommand = (manager, kind) => Object.hasOwn(commands, manager) &&
  ['test', 'build'].includes(kind) ? commands[manager][kind] : null;

// Only a trusted observer can supply a verified exit and the checkout and
// environment digests from both ends of a call. No command is ever executed.
export function commandMemory() {
  const facts = new Map();
  let state;
  const clear = () => { facts.clear(); state = undefined; };
  function refresh(snapshot) {
    if (!digest(snapshot?.fingerprint)) { clear(); return false; }
    if (state !== snapshot.fingerprint) { clear(); state = snapshot.fingerprint; }
    return true;
  }
  function observe({ before, after, session, command, exit, verified } = {}) {
    if (!refresh(after) || before?.fingerprint !== after.fingerprint ||
        !digest(session) || verified !== true || exit !== 0) return clear();
    const topic = ['test', 'build'].find(t => after[t] === command && before[t] === command &&
      command === projectCommand(after.manager, t) && command);
    if (!topic) return clear();
    const previous = facts.get(topic);
    if (!previous || previous.command !== command) facts.set(topic, { command, session, confirmed: false });
    else if (previous.session !== session) previous.confirmed = true;
  }
  function suggest(request, snapshot) {
    if (!refresh(snapshot)) return null;
    const topic = commandTopic(request);
    const fact = facts.get(topic);
    if (!fact?.confirmed || !snapshot[topic] || snapshot[topic] !== fact.command ||
        projectCommand(snapshot.manager, topic) !== fact.command) return null;
    return { topic, command: fact.command,
      text: 'The project command \x60' + fact.command + '\x60 succeeded in two earlier sessions. Check that it still applies.' };
  }
  return { observe, suggest, clear };
}

// A deterministic diagnostic must be present. Exact command AND diagnostic
// equality is checked by a per-run fingerprint supplied by the observer.
export function hardFailure(text) {
  if (typeof text !== 'string' || text.length > 16384 ||
      /(?:timeout|timed out|time[- ]out|try again|retry|network|ECONN|EAI_AGAIN|socket|pending|cancel|interrupt|permission denied|busy|rate limit|temporar|locks?|out of memory|\b(?:429|50[0234])\b)/i.test(text)) return false;
  return /\b(?:missing script|unknown (?:command|option|flag|argument|compiler option)|unrecognized (?:argument|option|flag)|bad option|invalid option|command not found|not a git repository|cannot find (?:module|name|package|path)|no such file or directory|file not found|could not find (?:file|project)|syntaxerror|syntax error|unexpected token|error TS\d{4,5}|err_module_not_found|module_not_found|enoent|not recognized as (?:an? |the name of a ))\b/i.test(text);
}

export const pauseAdvice = 'The same command errors have repeated without visible progress. Check the cause or change approach before trying again.';

// One retained window of six opaque IDs and at most one advisory per turn.
// Uncertain outcomes and progress break the streak. No blocking decisions.
export function stallMonitor() {
  let current = -1, revision, warned = false;
  const recent = [];
  const reset = () => { recent.length = 0; };
  function observe(event) {
    const { turn, revision: next, key, status, message } = event ?? {};
    if (!Number.isSafeInteger(turn) || turn < 0 || turn < current) { reset(); return null; }
    if (turn !== current) { reset(); current = turn; warned = false; }
    if (warned) return null;
    if (!Number.isSafeInteger(next) || next < 0 || !digest(key) || status !== 'failed' || !hardFailure(message)) {
      reset();
      return null;
    }
    if (next !== revision) reset();
    revision = next;
    recent.push(key);
    if (recent.length > 6) recent.shift();
    for (const length of [1, 2, 3]) {
      const window = recent.slice(-(length === 1 ? 3 : 2 * length));
      if (window.length !== (length === 1 ? 3 : 2 * length)) continue;
      if (window.every((v, i) => v === window[i % length])) {
        warned = true;
        reset();
        return { period: length, text: pauseAdvice };
      }
    }
    return null;
  }
  return { observe, reset };
}
