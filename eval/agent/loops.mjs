import { pathToFileURL } from 'node:url';

const signature = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(value);
const advice = 'The same action failed three times without progress. Check the cause and try a different approach.';
const cycleAdvice = 'Two failures have alternated twice without progress. Check the cause and try a different approach.';

// Create one observer per session. The caller supplies increasing turn numbers,
// a history revision and opaque labels, never command text, arguments or output.
// Only deterministic failures use outcome "failure". Progress, success, unknown
// outcomes and transient errors break the streak. The observer never stops a run.
export function createLoopGuard({ alternating = false } = {}) {
  let turn = -1, revision, redirected = false;
  const recent = [];
  return event => {
    if (!Number.isSafeInteger(event?.turn) || event.turn < 0 || event.turn < turn) {
      throw new Error('Expected events in chronological turn order.');
    }
    if (event.turn !== turn) {
      turn = event.turn;
      redirected = false;
      recent.length = 0;
    }
    if (redirected) return null;
    const { outcome, history, operation, failure } = event;
    if (outcome !== 'failure' || !Number.isSafeInteger(history) || history < 0 ||
        !signature(operation) || !signature(failure)) {
      recent.length = 0;
      return null;
    }
    if (history !== revision) recent.length = 0;
    revision = history;
    const key = [operation, failure].join('/');
    recent.push(key);
    if (recent.length > 4) recent.shift();
    const repeated = key === recent.at(-2) && key === recent.at(-3);
    const cycle = alternating === true && recent.length === 4 && recent[0] !== recent[1] &&
      recent[0] === recent[2] && recent[1] === recent[3];
    if (!repeated && !cycle) return null;
    redirected = true;
    return repeated ? advice : cycleAdvice;
  };
}

// Independent synthetic traces. Each label is the expected one-based warning
// position, or zero for productive work. The observer never sees future events.
export function runExperiment(options) {
  const f = { turn: 1, history: 0, outcome: 'failure', operation: 'test', failure: 'config' };
  const other = { ...f, operation: 'build' };
  const changed = { ...f, history: 1 };
  const transient = { ...f, outcome: 'transient' };
  const progress = { ...f, outcome: 'progress' };
  const ok = { ...f, outcome: 'success' };
  const groups = {
    productiveRetries: [
      [0, [f, f, ok]],
      [0, [transient, transient, transient, ok]],
      [0, [f, ok, f, ok, f, ok]],
      [0, [f, f, f, ok]], // An unmarked transient recovers on attempt four.
    ],
    stalled: [
      [3, [f, f, f]],
      [3, [f, f, f, f, f, f]],
      [4, [f, other, f, other]], // A two-operation cycle evades the exact match.
    ],
    changedState: [
      [0, [f, f, changed, changed, ok]],
      [0, [f, f, progress, f, f, ok]],
      [5, [f, f, changed, changed, changed]],
    ],
  };
  return replay(groups, options);
}

// Compare both rules on fresh traces, including recovery after a warning
// would already have fired and a longer cycle neither rule covers.
export function compareGuards() {
  const a = { turn: 2, history: 7, outcome: 'failure', operation: 'lint', failure: 'syntax' };
  const b = { ...a, operation: 'format', failure: 'parse' };
  const c = { ...a, operation: 'check', failure: 'missing-input' };
  const nextA = { ...a, history: 8 };
  const nextB = { ...b, history: 8 };
  const ok = { ...b, outcome: 'success' };
  const groups = {
    stalled: [
      [4, [a, b, a, b, a, b]],
      [5, [b, c, a, c, a]],
      [4, [c, b, b, b]],
      [6, [a, b, c, a, b, c]],
    ],
    productiveRetries: [
      [0, [b, a, b, ok]],
      [0, [a, b, a, b, ok]], // Indistinguishable from the first stall until event five.
      [0, [c, b, b, b, ok]],
      [0, [a, b, { ...a, outcome: 'transient' }, b, a, b, ok]],
    ],
    changedState: [
      [0, [a, b, nextA, nextB]],
      [0, [a, b, { ...a, outcome: 'progress' }, a, b, ok]],
      [6, [a, b, nextA, nextB, nextA, nextB]],
    ],
    uncertainInput: [
      [0, [a, b, { ...c, outcome: 'unknown' }, a, b]],
      [0, [a, b, { ...c, failure: '' }, a, b]],
    ],
  };
  return { exact: replay(groups), alternating: replay(groups, { alternating: true }) };
}

function replay(groups, options) {
  const results = {};
  for (const [name, traces] of Object.entries(groups)) {
    const counts = { traces: traces.length, detected: 0, missed: 0, falseAlarms: 0, quiet: 0 };
    for (const [expected, events] of traces) {
      const observe = createLoopGuard(options);
      let warning = 0;
      for (const [i, event] of events.entries()) {
        if (observe(event)) warning = i + 1;
      }
      if (warning === expected) counts[warning ? 'detected' : 'quiet']++;
      else {
        if (expected) counts.missed++;
        if (warning) counts.falseAlarms++;
      }
    }
    results[name] = counts;
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = process.argv.includes('--compare') ? compareGuards() : runExperiment();
  console.log(JSON.stringify(results, null, 2));
}
