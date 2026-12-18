import assert from 'node:assert/strict';
import test from 'node:test';
import { blind } from '../eval/agent/report.mjs';
import { reviewPanel } from '../eval/agent/prefix/report.mjs';
import { record, validate, verify } from '../eval/agent/workspace/report.mjs';

const sample = (input, expected) => ({ input, expected });
const items = [
  { id: 'c', workload: 'code', publicTests: [sample(2, 3)], tests: [sample(5, 6)] },
  { id: 'e', workload: 'extraction', expected: { value: 17 } },
  { id: 'p', workload: 'classification', expected: 'RED' },
  { id: 'q', workload: 'classification', expected: 'BLUE' },
  { id: 'w', workload: 'writing', rubric: ['a', 'b', 'c', 'd'] },
  { id: 'z', workload: 'writing', rubric: ['e', 'f', 'g', 'h'] },
].map(item => ({ ...item, request: 'unpublished instruction ' + item.id }));
const plan = {
  agents: { codex: 'version1', claude: 'version2' }, toolHashes: { codex: 'a', claude: 'b' },
  runtime: { digest: 'digest' }, limit: 8, context: 16384, repeats: 3, uses: 200,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
  workloads: ['code', 'extraction', 'classification', 'writing'],
};
const blocks = [];
for (const agent of Object.keys(plan.agents)) {
  for (let repeat = 1; repeat <= plan.repeats; repeat++) {
    for (const arm of ['baseline', 'optimized']) {
      blocks.push({ agent, arm, repeat, schedule: items.map(({ id, request }) => ({ id, request })) });
    }
  }
}
const study = { planSha256: 'frozen', plan, items, blocks };
const code = 'function solve(input) { return input + 1; }';
const answers = { c: code, e: '{"value":17}', p: 'RED', q: 'BLUE', w: 'private', z: 'private' };
const event = (tool, ok = true) => ({ tool, ok, bytes: 37 });

function fixture() {
  return blocks.map(({ schedule, arm }) => {
    const n = arm === 'baseline' ? 2 : 1;
    const usage = () => ({ input: 100 * n, output: 10 * n, cacheRead: 50 * n, cacheWrite: 2 * n, extraCost: 0 });
    return { trials: schedule.map(({ id }) => ({
      id, answer: answers[id], calls: [usage(), usage()], status: 'complete',
      tools: id === 'c' ? [event('write_file')] : [event('read_file')],
    })) };
  });
}

function reviews(runs) {
  const original = blind(items, runs);
  // No individual reviewer passed everything. The vote is per criterion.
  return reviewPanel(original, ['0111', '1011', '1101'].map(checks => original.map(r => ({ ...r, checks }))));
}

const runs = fixture();
const evidence = await record(study, runs, reviews(runs));
const first = data => data.blocks[0].trials[0];
const mutate = fn => {
  const copy = structuredClone(evidence);
  fn(copy);
  return copy;
};
const close = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-12);

test('workspace evidence publishes numeric measurements and anonymous shared votes only', () => {
  const json = JSON.stringify(evidence);
  assert.doesNotMatch(json, /private|unpublished|function solve|RED|BLUE|answer|request|rubric|"value"/);
  assert.equal(evidence.reviews.length, 2);
  assert.notEqual(evidence.blocks[0].trials[4].review, evidence.blocks[0].trials[5].review);
  const report = verify(study, JSON.parse(json));
  assert.deepEqual(report.qualifies, { codex: true, claude: true });
  const result = report.results.observed.codex.classification;
  assert.deepEqual([result.baseline.attempts, result.baseline.first, result.baseline.success], [6, 6, 6]);
  assert.equal(result.baseline.calls, 12);
  assert.equal(result.baseline.tools, 6);
  assert.equal(result.baseline.bytes, 6 * 37);
  assert.equal(result.baseline.toolCounts.read_file, 6);
  assert.equal(result.baseline.setup, 0);
  close(result.baseline.variableCost, 6 * 590e-6);
  close(result.baseline.costPerSuccess, 590e-6);
  close(result.baseline.projectedCost, 200 * 590e-6);
  close(report.results.cold.codex.classification.baseline.costPerSuccess, 768e-6);
  assert.ok(result.byRepeat.every(t => t.savings === 0.5 && t.optimized.calls === 4));
});

test('a passing answer requires a real workspace action and the final JS must pass both test sets', async () => {
  const rows = fixture();
  // Only run this second grading pass for the cases that differ below.
  rows.length = 6;
  const sampleStudy = { ...study, blocks: blocks.slice(0, rows.length) };
  rows[0].trials[0].answer = '```js\n' + code + '\n```';
  rows[1].trials[0].answer = 'function solve(input) { return 3; }';
  rows[2].trials[0].answer = 'function solve(input) { return 6; }';
  rows[3].trials[0].tools = [event('check', false), event('write_file', false)];
  rows[4].trials[0].status = 'exit';
  rows[0].trials[1].answer = '{"value":"17"}';
  rows[0].trials[2].answer = 'red';
  rows[0].trials[3].tools = [event('search')];
  rows[0].trials[4].tools = [event('list_files'), event('invalid', false)];
  rows[0].trials[5].tools = [event('search', false), { ...event('read_file'), bytes: 0 }];
  const data = await record(sampleStudy, rows, reviews(rows));
  assert.deepEqual(data.blocks.slice(0, 6).map(t => t.trials[0].pass), [false, false, false, false, false, true]);
  assert.deepEqual(data.blocks[0].trials.slice(1).map(t => t.pass), [false, false, true, false, false]);
  assert.equal(data.blocks[0].trials[5].grade, true);
  assert.equal(data.blocks[4].trials[0].grade, true);
});

test('all failed actions, exhausted budgets and exits retain charges even with zero successes', () => {
  const data = mutate(d => {
    for (const b of d.blocks.filter(t => t.agent === 'claude' && t.arm === 'optimized')) {
      const r = b.trials[0];
      r.status = b.repeat === 1 ? 'limit' : 'exit';
      if (r.status === 'limit') r.calls = Array.from({ length: plan.limit }, () => ({ ...r.calls[0] }));
      r.tools.push(event('check', false), event('write_file', false));
      r.pass = false;
    }
  });
  const report = verify(study, data);
  const r = report.results.observed.claude.code;
  assert.equal(r.optimized.first, 0);
  assert.equal(r.optimized.success, 0);
  assert.equal(r.optimized.calls, 12);
  assert.equal(r.optimized.toolFailures, 6);
  assert.equal(r.optimized.toolCounts.check, 3);
  assert.deepEqual(r.optimized.statuses, { complete: 0, limit: 1, exit: 2 });
  close(r.optimized.variableCost, 12 * 147.5e-6);
  assert.equal(r.optimized.costPerSuccess, null);
  assert.equal(r.savings, null);
  assert.ok(r.inconclusive && !r.meetsTarget && r.byRepeat.every(t => t.inconclusive));
  assert.deepEqual(report.qualifies, { codex: true, claude: false });
});

test('aggregate improvements cannot hide an accuracy loss or a cost miss in one repeat', () => {
  const data = mutate(d => {
    // One loss in the first repeat offset by one gain in the next.
    for (const n of [1, 2]) {
      const row = d.blocks[n].trials[2];
      row.grade = row.pass = false;
    }
    for (const call of d.blocks[1].trials[1].calls) call.input += 90;
  });
  const report = verify(study, data);
  const { classification, extraction } = report.results.observed.codex;
  assert.equal(classification.baseline.first, classification.optimized.first);
  assert.ok(classification.savings >= 0.3 && !classification.meetsTarget);
  assert.match(classification.byRepeat[0].reasons.join(' '), /accuracy/);
  assert.ok(extraction.savings >= 0.3 && !extraction.meetsTarget);
  assert.match(extraction.byRepeat[0].reasons.join(' '), /Savings/);
  assert.deepEqual(report.qualifies, { codex: false, claude: true });
});

test('a workload must pass at both full and discounted input prices', () => {
  const data = mutate(d => {
    for (const b of d.blocks.filter(t => t.agent === 'claude' && t.arm === 'optimized')) {
      for (const call of b.trials[1].calls) call.cacheRead = 250;
    }
  });
  const report = verify(study, data);
  assert.equal(report.results.observed.claude.extraction.meetsTarget, true);
  assert.equal(report.results.cold.claude.extraction.meetsTarget, false);
  assert.deepEqual(report.qualifies, { codex: true, claude: false });
});

test('missing, duplicate, reordered or expanded evidence and inconsistent paid calls fail verification', () => {
  for (const change of [
    d => { d.prompt = 'private'; },
    d => d.blocks.pop(),
    d => d.blocks.reverse(),
    d => { d.blocks[0] = d.blocks[1]; },
    d => { d.blocks[0].toolsHash = 'other'; },
    d => { d.blocks[0].planSha256 = 'other'; },
    d => d.blocks[0].trials.reverse(),
    d => { first(d).answer = 'private'; },
    d => { first(d).status = 'limit'; },
    d => { first(d).grade = false; },
    d => { first(d).tools[0].tool = 'other'; },
    d => { first(d).tools[0].ok = false; },
    d => { first(d).tools[0].arguments = {}; },
    d => { first(d).calls.length = 0; },
    d => { first(d).calls.length = 9; },
    d => { first(d).calls[0].output = 0; },
    d => { first(d).calls[0].output = plan.context; },
    d => { first(d).calls[0].input = -1; },
    d => { first(d).calls[0].cacheRead = null; },
    d => { first(d).calls[0].cacheWrite = 1.5; },
    d => { first(d).calls[0].extraCost = 1; },
    d => { first(d).calls[0].body = 'private'; },
    d => { d.blocks[0].trials[3].tools[0].tool = 'write_file'; },
    d => d.reviews.push(d.reviews[0]),
    d => { d.reviews[0][0] = '0000'; },
    d => { d.blocks[0].trials[4].review = d.blocks[0].trials[5].review; },
  ]) assert.throws(() => verify(study, mutate(change)), undefined, String(change));
});

test('record checks writing forms and the private order before publishing', async () => {
  const modified = reviews(runs);
  modified[0].checks = '0000';
  await assert.rejects(record(study, runs, modified), /panel/);
  const reversed = fixture().reverse();
  reversed[0].trials.reverse();
  await assert.rejects(record(study, reversed, reviews(runs)), /Unmatched/);
  await assert.rejects(record(study, runs.slice(1), reviews(runs)), /Missing/);
  const amended = fixture();
  amended[0].trials[4].answer = 'changed private answer';
  await assert.rejects(record(study, amended, reviews(runs)), /panel|binary checks/);
});
