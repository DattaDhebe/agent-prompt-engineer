import test from 'node:test';
import assert from 'node:assert/strict';
import { independentIntent } from '../profiles/independent.mjs';
import { inferIntent } from '../profiles/intent-model.mjs';
import { screen } from '../eval/agent/general/screen.mjs';
import { protocol, preflight } from '../eval/agent/general/run.mjs';
import { panel } from '../eval/agent/checks/train.mjs';

const study = await protocol();
const { model, examples, choose, audit } = await screen();

test('local coefficients contain no training text and survive a JSON round trip', () => {
  assert.equal(model.length, 4);
  assert.ok(model.every(row => row.length === 26 && row.every(Number.isFinite)));
  const copy = JSON.parse(JSON.stringify(model));
  for (const { request } of examples) {
    assert.equal(independentIntent(copy, request), independentIntent(model, request));
  }
});

test('separate language audit exposes the missed external context and multiple drafts', async () => {
  const { rule, fitted } = audit.transfer;
  const total = (report, field) => Object.values(report).reduce((a, b) => a + b[field], 0);
  assert.deepEqual([total(rule, 'hits'), total(rule, 'wrong')], [26, 2]);
  assert.deepEqual([total(fitted, 'hits'), total(fitted, 'wrong')], [47, 2]);
  assert.equal(fitted.writing.wrong, 2);
  const missed = (await panel('intent-transfer')).filter(t => !t.topic && inferIntent(model, t.request));
  assert.equal(missed.length, 2);
  assert.ok(missed.every(t => !independentIntent(model, t.request)));
});

test('the language decision uses all 889 examples before evaluating 32 disjoint agent tasks', () => {
  assert.equal(examples.length, 889);
  const seen = new Set(examples.map(t => t.request));
  assert.equal(seen.size, examples.length);
  for (const t of examples) {
    const choice = choose(t.request);
    if (choice) assert.equal(choice, t.topic);
  }
  for (const id of study.plan.workloads) {
    assert.equal(audit.enabled.includes(id), [audit.old, audit.fresh].every(r => !r[id].wrong && r[id].hits > 0));
  }
  assert.equal(study.items.length, 32);
  assert.equal(study.blocks.length, 12);
  assert.equal(study.items.flatMap(t => t.tests ?? []).length, 80);
  assert.ok(study.items.every(t => !seen.has(t.request)));
  for (const [i, b] of study.blocks.entries()) {
    assert.deepEqual(b.schedule, study.blocks[i - i % 4].schedule);
    assert.equal(b.schedule.length, 33);
    assert.deepEqual(b.schedule.slice(1).map(t => t.id).sort(), study.items.map(t => t.id).sort());
    assert.equal(choose(b.schedule[0].request), null);
  }
});

test('multi-draft, external context and invalid text leave the standard instructions in place', () => {
  for (const request of [
    'Draft four different messages about the coffee festival on May 6, each under 40 words.',
    'Use our analytics dashboard to write a warm 60 word invitation to repeat customers.',
    'Write a short note about the workshop for our volunteers based on the details in our shared drive.',
    'Write a short letter to our supplier about the missed deadline using our previous conversation.',
    'Write a note to the neighbor about the lost key. Also draft a sign to put by the door.',
    'Write a note to the neighbor about the lost key.\u200b', null, {}, '', 'a'.repeat(8193),
  ]) assert.equal(independentIntent(model, request), null);
});

test('all four families failed the final screen, so no inference can be started', () => {
  assert.deepEqual(Object.values(study.audit.fresh).map(t => [t.hits, t.wrong]),
    [[11, 1], [15, 1], [7, 2], [11, 2]]);
  assert.deepEqual(study.audit.enabled, []);
  assert.ok(study.items.every(t => study.choose(t.request) === null));
  assert.throws(() => preflight(study), /No eligible task changes/);
});
