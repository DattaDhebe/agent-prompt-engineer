import assert from 'node:assert/strict';
import test from 'node:test';
import { trainChecks, candidate } from '../profiles/check-router.mjs';
import { verifyTopic, checkFor } from '../profiles/verify-task.mjs';
import { training, crossValidate, metrics, panel } from '../eval/agent/checks/train.mjs';
import { thresholds } from '../eval/agent/checks/select.mjs';
import { screen, reminder } from '../eval/agent/checks/screen.mjs';

test('the original check rule catches four eligible examples and abstains on every excluded example', async () => {
  const result = await screen();
  assert.deepEqual(Object.values(result).map(t => t.recognized), [0, 1, 2, 1]);
  assert.ok(Object.values(result).every(t => !t.falseSelections));
  assert.equal(result.code.enabled, false);
  for (const t of await panel('verify-intent')) {
    const hint = reminder(t.request, result);
    assert.ok(!hint || (hint === checkFor(t.topic) && verifyTopic(t.request) === t.topic));
  }
});

test('training is deterministic and uses only the earlier language panels', async () => {
  const groups = await training();
  assert.deepEqual(groups.map(g => g.length), [48, 72, 45, 48, 72]);
  const cases = groups.flat();
  const weights = trainChecks(cases);
  assert.deepEqual(trainChecks(cases), weights);
  assert.throws(() => trainChecks([{ request: 'x', topic: 'invented' }]));
  const scored = await crossValidate();
  assert.equal(scored.length, 285);
  assert.deepEqual(Object.values(metrics(scored, thresholds)).map(t => [t.hits, t.wrong]),
    [[20, 0], [13, 0], [10, 0], [7, 0]]);
});

test('untrusted text can only choose a static instruction or no instruction', async () => {
  const weights = trainChecks((await training()).flat());
  for (const request of [null, undefined, {}, '', '  ', 'x'.repeat(8193), 'x'.repeat(80) + '\u202e',
    'Withdraw this from my account and write me a letter using the attached document.',
    'Fix this function using the previous examples and return the function only. function f(x) { return x }']) {
    assert.equal(candidate(weights, request), null);
  }
  assert.equal(checkFor('__proto__'), '');
  assert.equal(checkFor('constructor'), '');
  for (const { request } of (await training()).flat()) {
    const pick = candidate(weights, request);
    if (pick) {
      assert.ok(pick.score >= 0 && pick.score <= 1);
      assert.ok(checkFor(pick.topic) && !checkFor(pick.topic).includes(request));
    }
  }
});
