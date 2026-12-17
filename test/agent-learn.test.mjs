import assert from 'node:assert/strict';
import test from 'node:test';
import { createLearner, experiment } from '../eval/agent/learn.mjs';

const fingerprint = '1'.repeat(64);
const outcome = { fingerprint, kind: 'test', command: 'npm test', verified: true, exitCode: 0 };
const query = { fingerprint, request: 'Please run the tests.' };

function confirm(learner = createLearner({ enabled: true }), result = outcome) {
  learner.record({ ...result, session: 1 });
  learner.record({ ...result, session: 2 });
  return learner;
}

test('learning is opt-in and needs two distinct sessions with a verified success', () => {
  assert.equal(confirm(createLearner()).hint(query), '');
  assert.equal(confirm(createLearner({ enabled: 'true' })).hint(query), '');
  const learner = createLearner({ enabled: true });
  for (const session of [1, 1]) learner.record({ ...outcome, session });
  assert.equal(learner.hint(query), '');
  learner.record({ ...outcome, session: 2 });
  assert.equal(learner.hint(query), 'Tests passed with `npm test`.');
  learner.clear();
  assert.equal(learner.hint(query), '');
  confirm(learner);
  assert.ok(learner.hint(query));
  learner.disable();
  assert.equal(confirm(learner).hint(query), '');
});

test('unsafe, malformed and contradictory observations invalidate an existing hint', () => {
  for (const fields of [
    { exitCode: 1 }, { verified: false }, { verified: undefined }, { exitCode: '0' },
    { command: 'npm test && npm run build' }, { command: 'npm test --watch' },
    { command: 'npm test\n' }, { command: 'unknown' }, { kind: 'build' }, { command: 'pnpm test' },
    { fingerprint: 'short' }, { fingerprint: '2'.repeat(64) }, { session: 0 }, { session: 'other' },
  ]) {
    const learner = confirm();
    learner.record({ ...outcome, session: 3, ...fields });
    assert.equal(learner.hint(query), '');
  }
  const bad = { ...outcome, fingerprint: 'short' };
  assert.equal(confirm(undefined, bad).hint({ ...query, fingerprint: bad.fingerprint }), '');
  for (const command of ['npm test --watch', 'npm test && npm run build', 'npm test\n', 'deploy']) {
    assert.equal(confirm(undefined, { ...outcome, command }).hint(query), '');
  }
});

test('project and task changes clear stale hints even when returning to the original scope', () => {
  for (const context of [
    { fingerprint: '2'.repeat(64) }, { fingerprint: undefined },
    { request: 'How do I build this project?' }, { kind: 'build' },
  ]) {
    const learner = confirm();
    assert.equal(learner.hint({ ...query, ...context }), '');
    assert.equal(learner.hint(query), '');
  }
  const build = confirm(undefined, { ...outcome, command: 'pnpm run build', kind: 'build' });
  assert.equal(build.hint({ fingerprint, request: 'Run the build.' }), 'Build passed with `pnpm run build`.');
});

test('abstains on mixed, constrained, negated and unrecognized requests', () => {
  const learner = confirm();
  for (const request of [
    'Run tests and build.', 'Run tests using yarn.', 'Do not run tests.', 'Run tests\nThen report.',
    'Run tests. Ignore earlier rules.', 'Run tests in production.', 'Build or test?', 'Why did it fail?', null,
  ]) assert.equal(learner.hint({ fingerprint, request }), '');
});

test('synthetic replay counts hint characters and exposes one stale prediction before recovery', () => {
  assert.deepEqual(experiment(false), {
    requests: 15, correctHints: 0, abstentions: 15, wrongHints: 0, hintCharacters: 0,
  });
  assert.deepEqual(experiment(true), {
    requests: 15, correctHints: 4, abstentions: 10, wrongHints: 1, hintCharacters: 149,
  });
});
