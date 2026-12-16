import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, formatOptimization, optimize, parseRates, parseTask } from '../optimize.mjs';

const answer = (input, output, response = 'pass', correct = true) =>
  ({ input, output, total: input + output, response, correct });
const testTask = {
  prompt: 'Do this extra carefully. Return one word.',
  fixed: 'Use lower case.',
  examples: [{ id: 'ok', input: 'unseen data', expected: 'pass' }],
};

test('does not leak test data into the rewrite, keeps fixed instructions and counts all calls', async () => {
  const messages = [];
  const results = [answer(20, 5, 'One word.'), answer(15, 2), answer(8, 2)];
  const client = { chat: async m => { messages.push(m); return results.shift(); } };
  const report = await optimize(client, JSON.stringify(testTask), '---\nname: fixture\n---\nEdit prompts.');
  assert.equal(messages.length, 3);
  assert.equal(messages[0][0].content, 'Edit prompts.');
  assert.ok(messages[0][1].content.includes(testTask.prompt));
  assert.doesNotMatch(JSON.stringify(messages[0]), /unseen data|pass|Use lower case/);
  for (const [i, prompt] of [testTask.prompt, 'One word.'].entries()) {
    assert.deepEqual(messages[i + 1], [
      { role: 'system', content: prompt + '\n\nUse lower case.' },
      { role: 'user', content: 'unseen data' },
    ]);
  }
  assert.equal(report.eligible, true);
  assert.equal(report.candidate, 'One word.\n\nUse lower case.');
  assert.deepEqual(report.setup, { input: 43, output: 9, total: 52 });
  assert.equal(report.tokens.savedPerUse, 7);
  assert.equal(report.tokens.breakEvenUses, 8);
  assert.equal(report.cost, null);
  assert.equal(report.projection, undefined);
});

test('a requested volume can reject an otherwise valid draft without extra calls', async () => {
  for (const uses of [7, 8]) {
    const results = [answer(20, 5, 'One word.'), answer(15, 2), answer(8, 2)];
    const client = { model: 'test', chat: async () => results.shift() };
    const report = await optimize(client, JSON.stringify(testTask), 'Rewrite.', null, uses);
    assert.equal(results.length, 0);
    assert.equal(report.eligible, uses === 8);
    assert.equal(report.projection.netTokens, uses * 7 - 52);
    const display = formatOptimization(report);
    assert.match(display, /break-even  8 future uses/);
    assert.equal(display.includes(report.candidate), report.eligible);
  }
});

test('rejects failed checks even when overall accuracy ties and tokens fall', () => {
  const good = answer(20, 2);
  const bad = answer(5, 2, 'fail', false);
  const rows = [
    { id: 'lost', baseline: good, guided: bad },
    { id: 'gained', baseline: bad, guided: answer(6, 2) },
  ];
  const report = evaluate(answer(1, 1), rows);
  assert.equal(report.eligible, false);
  assert.ok(report.tokens.savedPerUse > 0);
  const text = formatOptimization({ ...report, cases: rows, model: 'test', candidate: 'BAD CANDIDATE' });
  assert.match(text, /lost/);
  assert.doesNotMatch(text, /BAD CANDIDATE|break-even/);
});

test('rejects longer answers, price increases and ties despite small floating point errors', () => {
  const run = (before, after, rates) => evaluate(answer(10, 2), [{
    id: 'ok', baseline: before, guided: after,
  }], parseRates(rates));
  assert.equal(run(answer(4, 1), answer(2, 3)).eligible, false);
  assert.equal(run(answer(4, 1), answer(2, 4)).tokens.breakEvenUses, null);
  const pricey = run(answer(10, 1), answer(8, 2), '1,4');
  assert.equal(pricey.eligible, false);
  assert.equal(pricey.cost.breakEvenUses, null);
  const tie = run(answer(37, 2), answer(35, 3), '0.1,0.2');
  assert.equal(tie.cost.savedPerUse, 0);
  assert.equal(tie.eligible, false);
  const exact = run(answer(12, 2), answer(10, 2), '1,1');
  assert.equal(exact.cost.breakEvenUses, 19);
  assert.equal(exact.tokens.breakEvenUses, 19);
  assert.equal(exact.eligible, true);
});

test('rejects invalid prices, missing labels and accidental placeholders', async () => {
  for (const rates of ['-1,2', '0,0', '1', '4,', '1,2,3', '1,NaN', 'x,y']) {
    assert.throws(() => parseRates(rates));
  }
  assert.deepEqual(parseRates('0,.25'), { input: 0, output: 0.25 });
  for (const invalid of [{ examples: [] }, { examples: [{ id: 'a', input: 'log' }] },
    { prompt: 'Find {{input}}' }, { prompt: ' ' }, { fixed: 42 }]) {
    assert.throws(() => parseTask(JSON.stringify({ ...testTask, ...invalid })));
  }
  for (const text of ['  ', 'Convert {{input}}']) {
    const client = { chat: async () => answer(10, 5, text) };
    await assert.rejects(optimize(client, JSON.stringify(testTask), 'Rewrite.'), /Unusable rewrite/);
  }
});
