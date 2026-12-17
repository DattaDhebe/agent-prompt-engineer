import assert from 'node:assert/strict';
import test from 'node:test';
import { routing } from '../eval/agent/routing.mjs';

// Synthetic trials only. The input rate gives one currency unit per token.
const plan = {
  ids: ['a', 'b'], repeats: 3, uses: 20,
  rates: { input: 1e6, output: 4e6, cacheRead: 1e5, cacheWrite: 1.25e6 },
  setup: { baseline: 0, secondary: 0 },
};
const trials = () => ['baseline', 'secondary'].flatMap(arm =>
  [1, 2, 3].flatMap(repeat => plan.ids.map(id => ({
    id, arm, repeat, first: true, success: true,
    input: 100, output: 0, cacheRead: 0, cacheWrite: 0, extraCost: 0,
  }))));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12);

test('the multiplier scales all token classes together, leaving setup and extra charges fixed', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'secondary') {
    Object.assign(row, { input: 10, output: 5, cacheRead: 100, cacheWrite: 8, extraCost: 5 });
  }
  const report = routing({ ...plan, setup: { baseline: 200, secondary: 40 } }, rows.reverse());
  assert.equal(report.status, 'bounded');
  close(report.maxRateMultiplier, (110 * 0.7 - 7) / 50);
});

test('a single costly repeat can cap the route below the aggregate limit', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'secondary') row.input = row.repeat === 1 ? 140 : 35;
  const report = routing(plan, rows);
  assert.equal(report.aggregate.maxRateMultiplier, 1);
  assert.match(report.aggregate.reason, /0% premium/);
  assert.deepEqual(report.byRepeat.map(run => run.maxRateMultiplier), [0.5, 2, 2]);
  assert.equal(report.maxRateMultiplier, 0.5);
});

test('the aggregate can be stricter than every repeat when success counts differ', () => {
  const rows = trials();
  for (const row of rows) if (row.repeat === 1) {
    if (row.arm === 'secondary') row.input = 200;
    else if (row.id === 'a') row.first = row.success = false;
  }
  const report = routing(plan, rows);
  for (const run of report.byRepeat) close(run.maxRateMultiplier, 0.7);
  close(report.maxRateMultiplier, 0.7 * (600 / 5) / (800 / 6));
});

test('an accuracy regression cannot be priced away or concealed by retries', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'secondary') row.first = false;
  const blocked = routing(plan, rows);
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.maxRateMultiplier, null);
  assert.match(blocked.reason, /accuracy/);
  for (const row of rows) row.first = (row.arm === 'secondary') === (row.repeat !== 1);
  const mixed = routing(plan, rows);
  assert.equal(mixed.aggregate.status, 'bounded');
  assert.equal(mixed.byRepeat[0].status, 'blocked');
  assert.equal(mixed.status, 'inconclusive');
  assert.equal(mixed.maxRateMultiplier, null);
});

test('free tokens, excessive fixed costs and no priced tokens are distinct cases', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'secondary') row.extraCost = 70;
  const free = routing(plan, rows);
  assert.equal(free.maxRateMultiplier, 0);
  assert.match(free.reason, /Only free/);
  const blocked = routing({ ...plan, setup: { baseline: 0, secondary: 1 } }, rows);
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.maxRateMultiplier, null);
  for (const row of rows) if (row.arm === 'secondary') row.input = 0;
  const unbounded = routing(plan, rows);
  assert.equal(unbounded.status, 'unbounded');
  assert.equal(unbounded.maxRateMultiplier, null);
});

test('undefined costs in either arm and unreplicated trials give no rate limit', () => {
  for (const arm of ['baseline', 'secondary']) {
    const rows = trials();
    for (const row of rows) if (row.repeat === 1 && row.arm === arm) row.first = row.success = false;
    const report = routing(plan, rows);
    assert.equal(report.status, 'inconclusive');
    assert.equal(report.maxRateMultiplier, null);
    assert.match(report.reason, /successful tasks/);
  }
  const free = trials().map(row => ({ ...row, input: 0 }));
  assert.match(routing(plan, free).reason, /Baseline cost is zero/);
  const once = routing({ ...plan, repeats: 1 }, trials().filter(row => row.repeat === 1));
  assert.equal(once.maxRateMultiplier, null);
  assert.match(once.reason, /repeated trials/);
});

test('require measured secondary rows, complete pairs and explicit setup costs', () => {
  const rows = trials();
  assert.throws(() => routing(plan, rows.filter(row => row.arm === 'baseline')), /measured secondary/);
  assert.throws(() => routing(plan, [...rows, { ...rows[0], arm: 'optimized' }]), /baseline or secondary/);
  assert.throws(() => routing(plan, rows.slice(1)), /Missing/);
  assert.throws(() => routing(plan, [...rows, rows[0]]), /Duplicate/);
  assert.throws(() => routing({ ...plan, setup: { baseline: 0 } }, rows), /setup/);
});
