import test from 'node:test';
import assert from 'node:assert/strict';
import { verify } from '../eval/agent/desk/report.mjs';
import { verifyAttempts } from '../eval/agent/desk/account.mjs';

const plan = { agents: { codex: 'one', claude: 'two' }, runtime: { digest: 'local' },
  toolHashes: { codex: 'a', claude: 'b' }, repeats: 3, uses: 200, context: 1000, limit: 4,
  workloads: ['code', 'classification'], rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 } };
const items = [
  { id: 'a', workload: 'code' }, { id: 'b', workload: 'code' },
  { id: 'c', workload: 'classification', inline: true },
  { id: 'd', workload: 'classification', inline: false },
];
const blocks = [];
for (const agent of Object.keys(plan.agents)) {
  for (const repeat of [1, 2, 3]) {
    for (const arm of ['baseline', 'optimized']) blocks.push({ agent, arm, repeat, schedule: items });
  }
}
const study = { plan, planSha256: 'test', items, blocks };
const charge = () => ({ input: 100, output: 10, cacheRead: 50, cacheWrite: 2, extraCost: 0 });
function sample() {
  return { reviews: [], blocks: blocks.map(({ agent, arm, repeat }) => ({
    agent, arm, repeat, version: plan.agents[agent], modelDigest: plan.runtime.digest,
    toolsHash: plan.toolHashes[agent], planSha256: study.planSha256,
    trials: items.map(({ id, workload, inline }) => ({
      id, status: 'complete', calls: arm === 'baseline' ? [charge(), charge()] : [charge()],
      tools: inline ? [] : [{ tool: workload === 'code' ? 'write_file' : 'read_file', ok: true, bytes: 1 }],
      empty: false, grade: true, pass: true,
    })),
  })) };
}
function interrupt(data, arm, index, n) {
  const { trials } = data.blocks.find(b => b.agent === 'claude' && b.repeat === 2 && b.arm === arm);
  return trials[index] = { id: items[index].id, status: 'unmetered', calls: Array.from({ length: n }, charge) };
}

test('fully billed attempts match frozen scoring at both prices', () => {
  const data = sample();
  const expected = verify(study, data);
  for (const band of Object.values(expected.results)) for (const agent of Object.values(band)) {
    for (const group of Object.values(agent)) for (const view of [group, ...group.byRepeat]) {
      for (const arm of [view.baseline, view.optimized]) {
        arm.unknownCalls = 0;
        arm.statuses.unmetered = 0;
      }
    }
  }
  assert.deepEqual(verifyAttempts(study, data), expected);
});

test('known calls on failed requests are charged once and incomplete bills withhold savings', () => {
  const data = sample();
  interrupt(data, 'optimized', 0, 2);
  const before = structuredClone(data);
  const report = verifyAttempts(study, data);
  assert.deepEqual(data, before);
  assert.deepEqual(report.qualifies, { codex: true, claude: false });
  for (const [price, { claude, codex }] of Object.entries(report.results)) {
    assert.equal(codex.code.meetsTarget, true);
    for (const group of Object.values(claude)) {
      for (const row of [group, group.byRepeat[1]]) {
        assert.equal(row.inconclusive, true);
        assert.equal(row.meetsTarget, false);
      }
      assert.equal(group.byRepeat[0].meetsTarget, true);
      assert.equal(group.byRepeat[2].meetsTarget, true);
    }
    assert.equal(claude.classification.savings, 0.5);
    for (const group of [claude.code, claude.code.byRepeat[1]]) {
      const arm = group.optimized;
      const n = group === claude.code ? 6 : 2;
      assert.equal(arm.attempts, n);
      assert.equal(arm.first, n - 1);
      assert.equal(arm.success, n - 1);
      assert.equal(arm.fileTasks, n);
      assert.equal(arm.edited, n - 1);
      assert.equal(arm.tools, n - 1);
      assert.equal(group.losses.file, 1);
      assert.equal(arm.unknownCalls, 1);
      assert.equal(arm.statuses.unmetered, 1);
      assert.equal(arm.calls, n + 1);
      assert.equal(arm.variableCostIsMinimum, true);
      assert.equal(arm.variableCost, (n + 1) * (price === 'cold' ? 192 : 147.5) / 1e6);
      assert.equal(arm.costPerSuccess, null);
      assert.equal(arm.projectedCost, null);
      assert.ok(group.baseline.costPerSuccess > 0);
      assert.equal(group.savings, null);
      assert.match(group.reasons.join(' '), /unverified/);
    }
  }
});

test('a missing first call does not imply a free bill or a missed file read', () => {
  const data = sample();
  interrupt(data, 'baseline', 2, 0);
  interrupt(data, 'baseline', 3, 0);
  const row = verifyAttempts(study, data).results.observed.claude.classification.byRepeat[1];
  const arm = row.baseline;
  assert.equal(arm.calls, 0);
  assert.equal(arm.variableCost, 0);
  assert.equal(arm.variableCostIsMinimum, true);
  assert.equal(arm.unknownCalls, 2);
  assert.equal(arm.noLookup, 0);
  assert.equal(arm.modelReads, 0);
  assert.equal(arm.first, 0);
  assert.equal(arm.inline, 1);
  assert.equal(arm.fileTasks, 1);
  assert.equal(arm.costPerSuccess, null);
  assert.equal(row.savings, null);
});

test('unknown charges cannot bypass trial identity, recorded grade or meter validation', () => {
  for (const corrupt of [
    row => { row.id = 'c'; }, row => { row.pass = true; }, row => { row.answer = ''; },
    row => { row.tools = []; }, row => { row.review = 0; }, row => { row.grade = false; },
    row => { delete row.calls[0]; }, row => { row.calls = Array.from({ length: 4 }, charge); },
    row => { row.calls[0].output = 0; }, row => { row.calls[0].input = 995; },
    row => { row.calls[0].cacheRead = -1; }, row => { row.calls[0].extraCost = 0.1; },
    row => { row.calls[0].unexpected = 0; }, row => { row.calls[0].input = 1.5; },
    (_, data) => { data.blocks[0].trials[1].pass = false; },
    (_, data) => { data.blocks[0].trials.pop(); },
  ]) {
    const data = sample();
    corrupt(interrupt(data, 'optimized', 1, 1), data);
    assert.throws(() => verifyAttempts(study, data));
  }
});
