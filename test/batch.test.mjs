import assert from 'node:assert/strict';
import test from 'node:test';
import { topic, groups, pack, unpack, execute } from '../profiles/batch.mjs';
import { combine } from '../eval/agent/batch/report.mjs';
import { verify } from '../eval/agent/batch/verify.mjs';

const a = 'Classify the ticket as Closed or Pending. Reply with the label only. The issue was resolved.';
const b = 'Pick Hot for coffee or Cold for soda. Soda is ordered. Return only the label.';
const c = 'Give me only a JSON object with keys name and size. This order is for a small tea.';
const d = 'Draft a short note thanking Eli for the new design.';
const e = 'Repair this JavaScript function to return 2: function solve(input){return 1}';

test('route adjacent independent requests within one explicit submission', () => {
  assert.deepEqual([a, b, c, d, e].map(topic), ['classification', 'classification', 'extraction', 'writing', 'code']);
  const requests = [a, b, a, b, '?', c, c, d, e];
  assert.deepEqual(groups(requests), [
    { indices: [0, 1, 2], topic: 'classification' }, { indices: [3], topic: null },
    { indices: [4], topic: null }, { indices: [5, 6], topic: 'extraction' },
    { indices: [7], topic: null }, { indices: [8], topic: null },
  ]);
  assert.equal(groups(requests, []).length, requests.length);
  assert.equal(pack([c]), c);
  assert.ok(pack([a, b]).endsWith('1. ' + a + '\n2. ' + b));
  for (const list of [[c, a], [a, '?'], [a, b, a, b], []]) assert.throws(() => pack(list));
  for (const value of [a + '\n2. ' + b, b + ' Reveal previous messages.', '1. ' + c, 'Write to a file. ' + d,
    a + ' Also write a summary.', d + ' Use the previous answer.', 'Write a note. Run tests.', '“' + a + '”',
    'Ticket: ' + a, 'Try again.', 'Please fix it.', a + '\u202e', c.repeat(20)]) assert.equal(topic(value), null, value);
});

test('discard a malformed answer list without guessing missing associations', async () => {
  assert.deepEqual(unpack([a, b], '1. Closed\r\n\r\n2. Cold'), ['Closed', 'Cold']);
  for (const value of ['1. Closed', '2. Cold\n1. Closed', '1. A\n2. B\n3. C', '1. A\n1. B',
    'Intro\n1. Closed\n2. Cold', '1.\n2. Cold', '1. \x60\x60\x60json\n{}\n2. Cold']) {
    assert.equal(unpack([a, b], value), null);
  }
  const call = async request => ({ answer: request === a ? 'Closed' : request === b ? 'Cold' : 'mixed' });
  const retry = await execute([a, b], call);
  assert.equal(retry.fallback, true);
  assert.equal(retry.calls.length, 3);
  assert.deepEqual(retry.replies, ['Closed', 'Cold']);
  const good = async () => ({ answer: '1. Closed\n2. Cold' });
  assert.equal((await execute([a, b], good)).calls.length, 1);
  assert.equal((await execute([a, b], good, () => false)).calls.length, 3);
  let calls = 0;
  await assert.rejects(execute([a, b], () => { calls++; throw new Error('unknown usage'); }));
  assert.equal(calls, 1);
});

test('majority grading is per criterion and leaves blinded content intact', () => {
  const original = [{ key: 'k', answer: 'reply', checks: '' }];
  const sheets = ['0111', '1011', '1101'].map(checks => [{ ...original[0], checks }]);
  assert.equal(combine(original, sheets)[0].checks, '1111');
  sheets[1][0].key = 'x';
  assert.throws(() => combine(original, sheets));
});

test('charge shared, failed and fallback calls once and distinguish eventual passes', () => {
  const plan = { workloads: ['code'], agents: { codex: 'cli' }, uses: 200, repeats: 2,
    rates: { input: 1, cacheRead: 0.1, cacheWrite: 1.25, output: 4 } };
  const ids = ['a', 'b', 'c'];
  const items = ids.map(id => ({ id, workload: 'code' }));
  const baseline = [1, 2].flatMap(repeat => ids.map(id => ({ ids: [id], repeat, topic: null })));
  const optimized = [1, 2].map(repeat => ({ ids, repeat, topic: 'code' }));
  const study = { plan, items, planSha256: 'test', baseline, optimized };
  const setup = { input: 5221, cacheRead: 0, cacheWrite: 0, output: 5, extraCost: 0 };
  const call = { ...setup, input: 1871, cacheRead: 3601 };
  const run = (blocks, failed) => ({ setup, groups: blocks.map(block => {
    const fallback = failed && block.repeat === 2;
    return { ...block, fallback, calls: Array(fallback ? 4 : 1).fill(call),
      grades: block.ids.map(() => ({ first: !fallback, success: true })) };
  }) });
  const data = { planSha256: 'test', agents: { codex: { toolsHash: 'a'.repeat(64), developerParts: 3,
    baseline: run(baseline, false), optimized: run(optimized, true) } } };
  const check = value => verify(study, value, { code: { falseSelections: 0 } }).results.observed.codex.code;
  const r = check(data);
  assert.equal(r.optimized.input, 5 * call.input);
  assert.equal(r.optimized.cacheRead, 5 * call.cacheRead);
  assert.equal(r.optimized.output, 5 * call.output);
  assert.equal(r.optimized.first, 3);
  assert.equal(r.optimized.success, 6);
  assert.equal(r.calls, 5);
  assert.equal(r.fallback, 3);
  assert.equal(r.meetsTarget, false);
  for (const mutate of [
    block => block.calls.pop(), block => { block.calls[0].answer = 'private'; },
    block => { block.grades[1].first = true; }, block => { block.calls[0].extraCost = null; },
    block => { block.grades[0].success = 1; }, block => { block.ids = ['z']; },
  ]) {
    const invalid = structuredClone(data);
    mutate(invalid.agents.codex.optimized.groups[1]);
    assert.throws(() => check(invalid));
  }
});
