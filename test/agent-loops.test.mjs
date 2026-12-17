import assert from 'node:assert/strict';
import test from 'node:test';
import { compareGuards, createLoopGuard, runExperiment } from '../eval/agent/loops.mjs';

const fail = Object.freeze({ turn: 1, history: 0, outcome: 'failure', operation: 'lint', failure: 'missing-rule' });
const other = Object.freeze({ ...fail, operation: 'format', failure: 'parse' });
const alternating = { alternating: true };
const interruptions = [
  { outcome: 'success' }, { outcome: 'progress' }, { outcome: 'transient' }, { outcome: 'unknown' },
  { history: undefined }, { history: -1 }, { operation: 'raw command with arguments' }, { failure: '' },
];

test('one advisory per turn, never a stop command or a copy of the signature', () => {
  const observe = createLoopGuard();
  const next = { ...fail, turn: 2 };
  const events = [fail, fail, fail, fail, { ...fail, outcome: 'success' }, fail, fail, fail, next, next, next];
  const result = events.map(observe);
  assert.deepEqual(result.map(Boolean), [false, false, true, false, false, false, false, false, false, false, true]);
  assert.equal(typeof result[2], 'string');
  assert.doesNotMatch(result[2], /lint|missing-rule|stop/i);
  assert.throws(() => observe(fail), /chronological/);
  assert.equal(createLoopGuard()(fail), null);
});

test('a changed signature, state or turn starts a fresh streak', () => {
  for (const change of [{ operation: 'build' }, { failure: 'syntax' }, { history: 1 }, { turn: 2 }]) {
    const changed = { ...fail, ...change };
    const results = [fail, fail, changed, changed, changed].map(createLoopGuard());
    assert.deepEqual(results.map(Boolean), [false, false, false, false, true]);
  }
});

test('progress, transients, intermittent faults and incomplete signatures break a streak', () => {
  for (const change of interruptions) {
    const gap = { ...fail, ...change };
    const outputs = [fail, fail, gap, gap, gap, fail, fail].map(createLoopGuard());
    assert.ok(outputs.every(result => result === null));
  }
});

test('synthetic replay reports missed stalls and false alarms separately by workload', () => {
  assert.deepEqual(runExperiment(), {
    productiveRetries: { traces: 4, detected: 0, missed: 0, falseAlarms: 1, quiet: 3 },
    stalled: { traces: 3, detected: 2, missed: 1, falseAlarms: 0, quiet: 0 },
    changedState: { traces: 3, detected: 1, missed: 0, falseAlarms: 0, quiet: 2 },
  });
});

test('only the opt-in rule warns on A/B/A/B, once per turn, without exposing labels', () => {
  const events = [fail, other, fail, other, fail, fail, fail];
  assert.deepEqual(events.map(createLoopGuard()).map(Boolean), [false, false, false, false, false, false, true]);
  const observe = createLoopGuard(alternating);
  const outputs = events.map(observe);
  assert.deepEqual(outputs.map(Boolean), [false, false, false, true, false, false, false]);
  assert.match(outputs[3], /alternat/);
  assert.doesNotMatch(outputs[3], /lint|format|missing-rule|parse|stop/i);
  const next = { ...fail, turn: 2 };
  assert.deepEqual([next, next, next].map(observe).map(Boolean), [false, false, true]);
});

test('alternation requires matching operations and failures in one uninterrupted revision and turn', () => {
  const revised = { ...other, history: 1 };
  const quiet = events => events.map(createLoopGuard(alternating)).every(output => output === null);
  assert.ok(quiet([fail, revised, fail, revised]));
  assert.ok(quiet([fail, other, { ...fail, turn: 2 }, { ...other, turn: 2 }]));
  assert.ok(quiet([fail, other, fail, { ...other, failure: 'syntax' }]));
  assert.ok(quiet([fail, other, fail, { ...other, operation: 'build' }]));
  for (const change of interruptions) {
    const gap = { ...fail, ...change };
    assert.ok(quiet([fail, other, gap, fail, other]));
    assert.ok(quiet([gap, other, gap, other]));
  }
});

test('fresh replay counts the additional recoveries flagged and the longer cycle missed', () => {
  const { exact, alternating } = compareGuards();
  const uncertainInput = { traces: 2, detected: 0, missed: 0, falseAlarms: 0, quiet: 2 };
  assert.deepEqual(exact, {
    stalled: { traces: 4, detected: 1, missed: 3, falseAlarms: 0, quiet: 0 },
    productiveRetries: { traces: 4, detected: 0, missed: 0, falseAlarms: 1, quiet: 3 },
    changedState: { traces: 3, detected: 0, missed: 1, falseAlarms: 0, quiet: 2 },
    uncertainInput,
  });
  assert.deepEqual(alternating, {
    stalled: { traces: 4, detected: 3, missed: 1, falseAlarms: 0, quiet: 0 },
    productiveRetries: { traces: 4, detected: 0, missed: 0, falseAlarms: 2, quiet: 2 },
    changedState: { traces: 3, detected: 1, missed: 0, falseAlarms: 0, quiet: 2 },
    uncertainInput,
  });
});
