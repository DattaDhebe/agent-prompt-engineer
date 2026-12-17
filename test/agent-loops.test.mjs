import assert from 'node:assert/strict';
import test from 'node:test';
import { createLoopGuard, runExperiment } from '../eval/agent/loops.mjs';

const fail = Object.freeze({ turn: 1, history: 0, outcome: 'failure', operation: 'lint', failure: 'missing-rule' });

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
  for (const change of [
    { outcome: 'success' }, { outcome: 'progress' }, { outcome: 'transient' }, { outcome: 'unknown' },
    { history: undefined }, { operation: 'raw command with arguments' }, { failure: '' },
  ]) {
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
