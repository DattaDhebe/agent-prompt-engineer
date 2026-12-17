import assert from 'node:assert/strict';
import test from 'node:test';
import { assess, blind, compareWorkloads, measure } from '../eval/agent/report.mjs';
import { delivery, deliveryPair } from '../eval/agent/json.mjs';

const item = { id: 'a', workload: 'writing', request: 'Write a note.', rubric: ['a', 'b', 'c', 'd'] };
const answer = 'sample response';
const usage = { input: 10, output: 1, cacheRead: 90, cacheWrite: 0, extraCost: 0 };
const row = { ...usage, answer, id: 'a', repeat: 1, agent: 'test-agent', calls: [{ task: true }] };
const run = { warmup: { ...row, input: 20 }, trials: [row, { ...row, repeat: 2 }] };
const reviews = blind([item], [run]);
const plan = { repeats: 2, workloads: ['writing'], uses: 200,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 } };

test('writing review hides source and cost, deduplicates responses and requires all four checks', async () => {
  assert.equal(reviews.length, 1);
  assert.deepEqual(Object.keys(reviews[0]).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
  assert.equal(reviews[0].checks, '');
  const review = { ...reviews[0], checks: '1111' };
  assert.equal((await assess(item, answer, [review])).success, true);
  assert.equal((await assess(item, answer, [{ ...review, checks: '1101' }])).success, false);
  for (const bad of [reviews, [review, review], [{ ...review, checks: 1111 }], [{ ...review, checks: '1' }]]) {
    await assert.rejects(assess(item, answer, bad), /rubric/);
  }
  await assert.rejects(assess(item, answer + '!', [review]), /rubric/);
});

test('a measured run excludes all free text and charges its warmup only once', async () => {
  const baseline = await measure([item], run, [{ ...reviews[0], checks: '1111', notes: 'private' }]);
  const frozen = { items: [item], plan };
  const observed = compareWorkloads(frozen, { baseline }).writing;
  const cold = compareWorkloads(frozen, { baseline }, true).writing;
  assert.doesNotMatch(JSON.stringify(baseline), /response|notes|private|agent|task|calls|rubric/);
  assert.equal(observed.baseline.setup, 33 / 1e6);
  assert.equal(observed.baseline.variableCost, 46 / 1e6);
  assert.equal(cold.baseline.setup, 114 / 1e6);
  assert.equal(cold.baseline.variableCost, 208 / 1e6);
  assert.equal(observed.meetsTarget, false);
  const cheaper = { ...baseline, trials: baseline.trials.map(t => ({ ...t, cacheRead: 0 })) };
  const paired = compareWorkloads(frozen, { baseline, optimized: cheaper }).writing;
  assert.equal(paired.meetsTarget, true);
  assert.equal(paired.optimized.first, 2);
  assert.equal(paired.optimized.setup, observed.baseline.setup);
  for (const change of [{ id: 'b' }, { checks: '0101' }, { checks: 1111 }]) {
    const changed = structuredClone(cheaper);
    Object.assign(changed.trials[0], change);
    assert.throws(() => compareWorkloads(frozen, { baseline: changed }));
  }
});

test('agent evaluation uses strict JSON, literal labels and executable repair tests', async () => {
  const extraction = { workload: 'extraction', expected: { a: true } };
  const classification = { workload: 'classification', expected: 'ready' };
  const code = { workload: 'code', tests: [{ input: 2, expected: 3 }, { input: 5, expected: 6 }] };
  assert.equal((await assess(extraction, ' {"a":true} ')).success, true);
  assert.equal((await assess(extraction, 'Answer: {"a":true}')).success, false);
  assert.equal((await assess(classification, ' ready\n')).success, true);
  assert.equal((await assess(classification, 'Ready')).success, false);
  assert.equal((await assess(code, 'function solve(n) { return n+1 }')).success, true);
  assert.equal((await assess(code, 'function solve(n) { return 3 }')).success, false);
});

test('fenced objects stay failures in prompt tests and only count in a separate delivery comparison', async () => {
  const items = [{ id: 'a', workload: 'extraction', expected: { count: 2 } }];
  const answers = ['```json\n{"count":2}\n```', '```json\n{"count":1}\n```', '{"count":2}', 'answer: {"count":2}'];
  const data = { ...run, trials: answers.map((answer, i) => ({ ...row, answer, repeat: i + 1 })) };
  const strict = await measure(items, data, [], true);
  assert.deepEqual(strict.trials.map(r => r.fenceOnly), [true, false, false, false]);
  assert.deepEqual(strict.trials.map(r => r.success), [false, false, true, false]);
  const delivered = await delivery(items, data);
  assert.deepEqual(delivered.trials.map(r => r.unwrapped), [true, true, false, false]);
  const pair = deliveryPair(delivered);
  assert.deepEqual(pair.baseline, await measure(items, data, []));
  assert.deepEqual(pair.optimized.trials.map(r => r.first), [true, false, true, false]);
  assert.doesNotMatch(JSON.stringify(delivered), /answer|count|calls/);
});
