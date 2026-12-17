import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatch, tentative } from '../profiles/dispatch.mjs';
import { dispatchHint } from '../profiles/dispatch-role.mjs';
import { protocol } from '../eval/agent/dispatch/run.mjs';
import { selection } from '../eval/agent/dispatch/client.mjs';
import { counts } from '../eval/agent/dispatch/screen.mjs';
import { panel } from '../eval/agent/checks/train.mjs';

const study = await protocol();

test('a format requirement does not turn a calculation or an undefined choice into a safe request', () => {
  for (const question of [
    'Calculate the total cost of these pens at $4 and $8. Return only one JSON object with key total.',
    'Choose one of D, E or F for this order. Reply with a single label. Order: Two green coats.',
  ]) {
    assert.ok(tentative(question));
    assert.equal(dispatch(question), null);
  }
  for (const question of [
    'Please extract that address from the previous request as a single JSON object with keys city and state.',
    'Choose an exact label from red, yellow or orange. Return just one label. The data is missing.',
    'Write a 40 word post about the meeting. Fix the bug in my project after you write about the event.',
    'Please fix this JavaScript function and run the tests. Return only the fixed function. function sum(x,y){return x-y}',
    'Write a single 50 word message about the new uniforms and give me a separate summary.',
    'From the receipt, return only one JSON object with fields cost and currency. Source: Tea 2 USD. Also draft a note.',
    'Explain what “Return only a JSON object with keys city and country” means. Source: Quito, Ecuador.',
    null, '', 'x'.repeat(8193), { topic: 'writing' },
  ]) assert.equal(dispatch(question), null);
  assert.equal(dispatchHint('__proto__'), '');
});

test('screen once per family, retain all uncertain and unrelated requests', async () => {
  const { audit, choose } = study;
  assert.equal(audit.initial.extraction.wrong, 1);
  assert.equal(audit.initial.classification.wrong, 1);
  const held = await panel('dispatch-holdout');
  assert.equal(held.length, 128);
  assert.deepEqual(counts(held), audit.fresh);
  for (const { request, topic } of held) {
    const pick = choose(request);
    if (pick) {
      assert.equal(topic, pick);
      assert.ok(dispatchHint(pick));
    }
  }
  for (const topic of study.plan.workloads) {
    const eligible = [audit.old[topic], audit.fresh[topic]].every(t => t.hits > 0 && !t.wrong);
    assert.equal(audit.enabled.includes(topic), eligible);
  }
});

test('each fresh study block contains all 32 requests in matched order and one unchanged warmup', () => {
  assert.equal(study.items.length, 32);
  assert.equal(study.items.flatMap(t => t.tests ?? []).length, 80);
  assert.equal(study.blocks.length, 12);
  assert.deepEqual(study.models.small, study.models.compact);
  const requests = study.items.map(t => t.request).sort();
  for (const [i, block] of study.blocks.entries()) {
    assert.deepEqual(block.schedule, study.blocks[i - i % 4].schedule);
    assert.equal(selection(study, block, block.schedule[0].request), null);
    assert.deepEqual(block.schedule.slice(1).map(t => t.request).sort(), requests);
    for (const { request } of block.schedule) {
      assert.equal(selection(study, block, request), block.arm === 'small' ? null : study.choose(request));
    }
  }
});
