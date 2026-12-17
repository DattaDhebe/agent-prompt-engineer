import { pathToFileURL } from 'node:url';

const signature = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(value);
const advice = 'The same action failed three times without progress. Check the cause and try a different approach.';

// Create one observer per session. The caller supplies increasing turn numbers,
// a history revision and opaque labels, never command text, arguments or output.
// Only deterministic failures use outcome "failure". Progress, success, unknown
// outcomes and transient errors break the streak. The observer never stops a run.
export function createLoopGuard() {
  let turn = -1, previous, count = 0, redirected = false;
  return event => {
    if (!Number.isSafeInteger(event?.turn) || event.turn < 0 || event.turn < turn) {
      throw new Error('Expected events in chronological turn order.');
    }
    if (event.turn !== turn) {
      turn = event.turn;
      redirected = false;
      count = 0;
    }
    if (redirected) return null;
    const { outcome, history, operation, failure } = event;
    if (outcome !== 'failure' || !Number.isSafeInteger(history) || history < 0 ||
        !signature(operation) || !signature(failure)) {
      count = 0;
      return null;
    }
    const key = [history, operation, failure].join('/');
    count = key === previous ? count + 1 : 1;
    previous = key;
    if (count < 3) return null;
    redirected = true;
    return advice;
  };
}

// Independent synthetic traces. Each label is the expected one-based warning
// position, or zero for productive work. The observer never sees future events.
export function runExperiment() {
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
  const results = {};
  for (const [name, traces] of Object.entries(groups)) {
    const counts = { traces: traces.length, detected: 0, missed: 0, falseAlarms: 0, quiet: 0 };
    for (const [expected, events] of traces) {
      const observe = createLoopGuard();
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
  console.log(JSON.stringify(runExperiment(), null, 2));
}
