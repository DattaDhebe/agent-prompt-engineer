import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPrefix, parsePrefix, prefixStudy } from '../eval/agent/desk/missing.mjs';
import { record } from '../eval/agent/desk/report.mjs';

// Synthetic classifications provide the same call and token totals as the
// interrupted prefix without importing any original request or response.
const items = Array.from({ length: 24 }, (_, i) => ({
  id: i === 15 ? 'desk-code-06' : 'example-' + i, request: 'private question ' + i,
  workload: i === 15 ? 'code' : 'classification', inline: i !== 15, expected: 'yes',
}));
const schedule = items.map(({ id, request }) => ({ id, request }));
const plan = {
  agents: { claude: 'test', codex: 'test' }, toolHashes: { claude: 'a', codex: 'b' },
  runtime: { digest: 'test' }, workloads: ['code', 'extraction', 'classification', 'writing'],
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 }, limit: 8, context: 16384,
};
const blocks = new Array(12);
blocks[5] = { agent: 'claude', arm: 'optimized', repeat: 2, schedule };
for (let i = 6; i < 12; i++) blocks[i] = {
  agent: i < 10 ? 'codex' : 'claude', arm: [6, 9, 10].includes(i) ? 'optimized' : 'baseline',
  repeat: i < 8 ? 2 : 3, schedule,
};
const study = { plan, items, blocks, planSha256: 'example' };
const header = i => {
  const { arm, agent, repeat } = blocks[i];
  return { arm, agent, repeat, planSha256: study.planSha256 };
};
const charge = (input = 500, output = 114, cacheRead = 780) =>
  ({ charge: { input, output, cacheRead, cacheWrite: 0, extraCost: 0 } });
const encode = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const rows = [header(5)];
for (const [i, { id }] of items.slice(0, 15).entries()) {
  rows.push({ start: id }, i === 0 ? charge(828, 192, 839) : charge(), charge());
  if (i < 4) rows.push(charge());
  rows.push({ id, status: 'complete', tools: [], answer: i ? 'yes' : 'no' });
}
rows.push({ start: items[15].id }, charge(1030, 53, 22), charge(52, 68, 1083),
  charge(73, 768, 1173), charge(60, 768, 2013));

async function evidence(index, raw) {
  const prefix = parsePrefix(study, index, raw);
  const sub = prefixStudy(study, index, prefix.trials.length);
  return { ...await record(sub, [prefix], []), pending: prefix.pending };
}

test('the interrupted second repeat preserves all known usage without grading its unfinished task', async () => {
  const data = await evidence(5, encode(rows));
  assert.equal(blocks[5].schedule.length, 24);
  assert.equal(data.pending.calls.length, 4);
  assert.equal(data.blocks[0].trials.length, 15);
  const summary = checkPrefix(study, 5, data);
  assert.deepEqual(summary.workloads.classification, { attempts: 15, first: 14 });
  assert.deepEqual(summary.workloads.code, { attempts: 0, first: 0 });
  assert.deepEqual([summary.attempts, summary.first, summary.incomplete, summary.unknownCalls], [15, 14, 1, 1]);
  assert.deepEqual([summary.calls, summary.input, summary.cacheRead, summary.cacheWrite, summary.output],
    [38, 18543, 30870, 0, 5611]);
  assert.ok(Math.abs(summary.knownCost - 0.044074) < 1e-12);
  assert.ok(Math.abs(summary.knownFullCost - 0.071857) < 1e-12);
  assert.doesNotMatch(JSON.stringify(data), /private|request|answer/);
  assert.doesNotMatch(JSON.stringify(summary), /savings|costPerSuccess|desk-code|private/);
});

test('private prefixes require an actual pending start and verifiable completed trials', () => {
  for (const mutate of [
    r => r[0].repeat++, r => r[1].start = 'wrong', r => r[2].charge.output++,
    r => r[2].extra = true, r => r[5].status = 'limit', r => r[5].answer = null,
    r => r.splice(2, 3), r => r.splice(-5), r => r.pop(), r => r.push(charge()),
    r => r.push({ complete: 'example' }), r => r.at(-1).charge.input--,
  ]) {
    const copy = structuredClone(rows);
    mutate(copy);
    assert.throws(() => parsePrefix(study, 5, encode(copy)));
  }
  assert.throws(() => parsePrefix(study, 5, encode(rows).trimEnd()));
  assert.throws(() => parsePrefix(study, 5, 'private\n'), /Malformed interrupted ledger/);
  for (const length of [0, 14, 16, 24]) assert.throws(() => prefixStudy(study, 5, length));
});

test('public checks refuse changed counts, made-up charges and any answer for the unfinished task', async () => {
  const data = await evidence(5, encode(rows));
  for (const mutate of [
    d => d.pending.calls.reverse(), d => d.pending.id = 'other', d => d.pending.calls.push(charge().charge),
    d => d.pending.calls[2].output--, d => d.pending.answer = 'yes', d => d.pending.pass = true,
    d => d.blocks[0].trials.pop(), d => d.blocks[0].trials[0].pass = true,
    d => d.blocks[0].trials[1].calls[0].input++, d => d.request = 'private',
  ]) {
    const copy = structuredClone(data);
    mutate(copy);
    assert.throws(() => checkPrefix(study, 5, copy));
  }
});

test('later blocks can stop before a single valid charge or after up to seven known calls', async () => {
  for (let i = 6; i < 12; i++) {
    const raw = encode([header(i), { start: items[0].id }]);
    const data = await evidence(i, raw);
    const summary = checkPrefix(study, i, data);
    assert.equal(summary.attempts, 0);
    assert.equal(summary.calls, 0);
    assert.equal(summary.unknownCalls, 1);
    assert.deepEqual(data.pending.calls, []);
    assert.throws(() => parsePrefix(study, i, raw + encode(Array(8).fill(charge()))));
    assert.throws(() => parsePrefix(study, i, raw + encode([charge(0, 0, 0)])));
    assert.throws(() => checkPrefix(study, i, { ...data, pending: { ...data.pending, grade: false } }));
  }
  const last = [header(11)];
  for (const { id } of items.slice(0, 23)) {
    last.push({ start: id }, charge(), { id, status: 'exit', answer: '', tools: [] });
  }
  last.push({ start: items[23].id }, ...Array(7).fill(charge()));
  const data = await evidence(11, encode(last));
  assert.equal(checkPrefix(study, 11, data).calls, 30);
  last.push({ id: items[23].id, status: 'exit', answer: '', tools: [] });
  assert.throws(() => parsePrefix(study, 11, encode(last)), /No pending task/);
  for (const index of [3, 4, 5.5, 12]) assert.throws(() => prefixStudy(study, index, 0));
});
