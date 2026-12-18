import assert from 'node:assert/strict';
import test from 'node:test';
import { blind } from '../eval/agent/report.mjs';
import { record, verify } from '../eval/agent/checked/report.mjs';

const plan = { agents: { codex: 'one', claude: 'two' }, runtime: { digest: 'local' },
  toolHashes: { codex: 'a', claude: 'b' }, repeats: 3, uses: 200, context: 5000, limit: 8,
  workloads: ['code', 'writing'], rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 } };
const items = [
  { id: 'repair', workload: 'code', request: 'Fix the increment.',
    publicTests: [{ input: 1, expected: 2 }], tests: [{ input: 0, expected: 1 }] },
  { id: 'note', workload: 'writing', inline: true, request: 'Draft a welcome note.',
    rubric: ['length', 'tone', 'opening', 'closing'] },
];
const blocks = [];
for (const repeat of [1, 2, 3]) {
  for (const agent of Object.keys(plan.agents)) {
    for (const arm of repeat === 2 ? ['short', 'optimized', 'baseline'] : ['baseline', 'short', 'optimized']) {
      blocks.push({ agent, arm, repeat, schedule: items });
    }
  }
}
const study = { plan, planSha256: 'study', items, blocks };
const charge = input => ({ input, cacheRead: 10, cacheWrite: 1, output: 2, extraCost: 0 });
const tools = [
  { tool: 'write_file', ok: true, bytes: 40, checked: 'fail' },
  { tool: 'write_file', ok: false, bytes: 8 },
  { tool: 'write_file', ok: true, bytes: 24, checked: 'pass' },
  { tool: 'check', ok: true, bytes: 17 },
];
const privateRuns = blocks.map(({ arm }) => {
  const input = { baseline: 900, short: 300, optimized: 100 }[arm];
  return { trials: [
    { id: 'repair', status: 'complete', answer: 'function solve(x) { return x + 1; }',
      calls: [charge(input), charge(4)], tools: arm === 'optimized' ? structuredClone(tools) :
        [{ tool: 'write_file', ok: true, bytes: 6 }] },
    { id: 'note', status: 'complete', answer: 'Private welcome ' + arm, calls: [charge(input)], tools: [] },
  ] };
});
const panel = runs => blind(items, runs).map(row => ({ ...row, checks: '1111', votes: ['1111', '1111', '1111'] }));
const original = await record(study, privateRuns, panel(privateRuns));
const block = (data, arm) => data.blocks.find(b => b.repeat === 2 && b.arm === arm && b.agent === 'claude');

test('all three comparisons use the original graded sessions and share only the required votes', () => {
  assert.equal(original.reviews.length, 3);
  assert.deepEqual(original.blocks.map(b => b.arm), blocks.map(b => b.arm));
  assert.doesNotMatch(JSON.stringify(original), /Private welcome|solve\(|opening|answer|request/);
  const data = structuredClone(original);
  const { combined, role, feedback } = verify(study, data);
  assert.deepEqual(data, original);
  for (const band of ['observed', 'cold']) {
    const both = combined.results[band].claude;
    const short = role.results[band].claude;
    const checked = feedback.results[band].claude;
    for (const group of plan.workloads) {
      assert.deepEqual(both[group].baseline, short[group].baseline);
      assert.deepEqual(both[group].optimized, checked[group].optimized);
      assert.deepEqual(short[group].optimized, checked[group].baseline);
      assert.equal(both[group].optimized.first, 3);
      assert.equal(both[group].meetsTarget, true);
    }
    const actual = both.code.optimized;
    assert.equal(actual.initialInput, 3 * 111);
    assert.equal(short.code.optimized.initialInput, 3 * 311);
    assert.equal(both.code.baseline.initialInput, 3 * 911);
    assert.equal(actual.autoPass, 3);
    assert.equal(actual.autoFail, 3);
    assert.equal(actual.unavailable, 0);
    assert.equal(actual.checked, 3);
    assert.equal(actual.tools, 12);
    assert.equal(actual.toolFailures, 3);
    assert.equal(actual.bytes, 3 * 89);
    assert.equal(actual.calls, 6);
    assert.equal(actual.input, 3 * 104);
    assert.equal(both.code.byRepeat[1].optimized.autoPass, 1);
    assert.equal(both.writing.optimized.autoFail, 0);
  }
});

test('unavailable feedback vetoes affected comparisons for only that client and workload', () => {
  const data = structuredClone(original);
  block(data, 'optimized').trials[0].tools[0].checked = 'unavailable';
  const { combined, role, feedback } = verify(study, data);
  assert.equal(role.qualifies.claude, true);
  for (const report of [combined, feedback]) {
    assert.deepEqual(report.qualifies, { codex: true, claude: false });
    for (const band of Object.values(report.results)) {
      assert.equal(band.claude.writing.meetsTarget, true);
      const group = band.claude.code;
      assert.equal(group.optimized.unavailable, 1);
      assert.equal(group.byRepeat[1].optimized.unavailable, 1);
      for (const row of [group, ...group.byRepeat]) {
        assert.equal(row.meetsTarget, false);
        assert.equal(row.inconclusive, true);
        assert.match(row.reasons.join(' '), /unavailable/);
      }
    }
  }
});

test('unknown calls retain known charges, task order and failure status with no invented history', async () => {
  const rows = structuredClone(privateRuns);
  const i = original.blocks.indexOf(block(original, 'short'));
  rows[i].trials = [
    { id: 'repair', status: 'unmetered', calls: [charge(20)], problem: 'tool-json' },
    { id: 'note', status: 'unmetered', calls: [], problem: 'no-final' },
  ];
  const completed = rows.map(b => ({ trials: b.trials.filter(t => t.status !== 'unmetered') }));
  const data = await record(study, rows, panel(completed));
  assert.deepEqual(data.blocks[i].trials, rows[i].trials);
  const { combined, role, feedback } = verify(study, data);
  assert.equal(combined.qualifies.claude, true);
  for (const [report, side] of [[role, 'optimized'], [feedback, 'baseline']]) {
    const { code, writing } = report.results.observed.claude;
    assert.equal(report.qualifies.claude, false);
    assert.equal(code.savings, null);
    assert.equal(code[side].first, 2);
    assert.equal(code[side].attempts, 3);
    assert.equal(code[side].unknownCalls, 1);
    assert.equal(code[side].initialInput, 2 * 311 + 31);
    assert.equal(code.byRepeat[1][side].variableCost, (20 + 1 + 1.25 + 8) / 1e6);
    assert.equal(writing[side].initialInput, null);
    assert.equal(writing.byRepeat[1][side].initialInput, null);
    assert.equal(writing.byRepeat[0][side].initialInput, 311);
  }
  for (const change of [{ problem: 'private error' }, { answer: '' }, { id: 'note' },
    { calls: Array(8).fill(charge(20)) }, { calls: [{ ...charge(20), output: 0 }] }]) {
    const copy = structuredClone(data);
    Object.assign(copy.blocks[i].trials[0], change);
    assert.throws(() => verify(study, copy));
  }
});

test('wrong arm, client, order, unused votes and untrusted feedback fields fail validation', () => {
  for (const mutate of [
    (b, r) => { b.arm = 'short'; },
    b => { b.agent = 'codex'; },
    b => { b.trials.reverse(); },
    b => { b.trials.pop(); },
    (b, r) => { delete r.tools[0].checked; },
    (b, r) => { r.tools[0].checked = 'private'; },
    (b, r) => { r.tools[1].checked = 'fail'; },
    (b, r) => { r.tools[3].checked = 'pass'; },
    (b, r) => { r.tools[0].arguments = 'private'; },
    (b, r, data) => { data.reviews.push(['1111', '1111', '1111']); },
    (b, r, data) => { block(data, 'short').trials[0].tools[0].checked = 'pass'; },
  ]) {
    const copy = structuredClone(original);
    const b = block(copy, 'optimized');
    mutate(b, b.trials[0], copy);
    assert.throws(() => verify(study, copy));
  }
});
