import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { readText } from '../eval/run.mjs';
import { protocol } from '../eval/agent/records/run.mjs';
import { safety, interruption, interruptionCost } from '../eval/agent/records/evidence.mjs';
import { browserLookups, lookupScreen } from '../scripts/export-agent-results.mjs';
import { recordValue } from '../profiles/records.mjs';
import { literalValue } from '../profiles/literal.mjs';

const read = async name => JSON.parse(await readText(new URL(name, import.meta.url)));

test('the extra check only narrows the rule, with identical decisions on the entire measured set', async () => {
  const study = await protocol();
  assert.deepEqual(await safety(study), { total: 50, original: 1, guarded: 0, checked: 118, changed: 0 });
  const negative = await read('fixtures/lookup-transformations.json');
  const data = JSON.stringify([{ id: 'R9', amount: 21, ship_date: '2025-04-02', tag: 'paper', name: 'James Smith' },
    { id: 'R8', amount: 15, ship_date: '2025-04-03', tag: 'cards', name: 'Alex' }]);
  for (const q of ['For id R9, return only the ship_date as a weekday.',
    'For id R9, return only the amount spelled as a word.',
    'What is the tag for id R9? Return only the key.',
    'What is the name of the field for id R9? Name only.']) {
    const input = q + '\n' + data;
    assert.notEqual(recordValue(input), null);
    negative.push(input);
  }
  for (const request of negative) {
    assert.equal(literalValue(request), null);
  }
  const browser = runInNewContext(await browserLookups() + 'lookupRules');
  const earlier = [...study.items, ...await read('fixtures/records-intent.json')].map(t => t.request);
  for (const text of [...earlier, ...negative]) {
    assert.equal(browser.records(text), recordValue(text));
    assert.equal(browser.guarded(text), literalValue(text));
  }
});

test('two preliminary screens carry coverage counts and no estimates of monetary savings', async () => {
  const screen = await lookupScreen();
  const { pastedValue } = await import('../profiles/pasted.mjs');
  const extra = await read('fixtures/lookup-transformations.json');
  assert.equal(extra.filter(request => pastedValue(request) !== null).length, 1);
  assert.deepEqual(screen, { total: 20, correct: 4, wrong: 0,
    intent: { eligible: 40, answered: 27, wrong: 0, falseSelections: 0, unrelated: 60 } });
  const { audit, pending, protocol } = await import('../eval/agent/lookup/run.mjs');
  const frozen = await protocol();
  assert.equal(frozen.items.length, 16);
  assert.deepEqual(pending(frozen,'baseline').schedule, pending(frozen,'optimized').schedule);
  assert.deepEqual(await audit(), { eligible: 30, answered: 8, wrong: 0, falseSelections: 0, unrelated: 50 });
});

test('the partial block has a lower bound at each price and one unmeasured call', async () => {
  const study = await protocol();
  const record = await interruption(study);
  for (const [price, amount] of [[0.1, 0.0283861], [1, 0.061372]]) {
    const cost = interruptionCost(record, { ...study.plan.rates, cacheRead: price });
    assert.ok(Math.abs(cost.amount - amount) < 1e-12);
    assert.deepEqual([cost.metered, cost.passed, cost.unmetered], [10, 2, 1]);
  }
});
