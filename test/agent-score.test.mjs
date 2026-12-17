import assert from 'node:assert/strict';
import test from 'node:test';
import { score } from '../eval/agent/score.mjs';

const plan = {
  ids: ['a', 'b'], repeats: 3, uses: 200,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
  setup: { baseline: 0, optimized: 0 },
};
const trials = (arms = ['baseline', 'optimized']) => arms.flatMap(arm =>
  [1, 2, 3].flatMap(repeat => plan.ids.map(id => ({
    id, repeat, arm, first: true, success: true,
    input: arm === 'baseline' ? 100 : 70, output: 0, cacheRead: 0, cacheWrite: 0, extraCost: 0,
  }))));
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' != ' + b);

test('baseline-only estimate prices disjoint token types, failures, retries and setup once', () => {
  const rows = trials(['baseline']).map(row => ({
    ...row, first: false, success: row.id === 'a', output: 10, cacheRead: 20, cacheWrite: 8, extraCost: 0.000008,
  }));
  const result = score({ ...plan, setup: { baseline: 0.01, optimized: 0 } }, rows);
  const b = result.baseline;
  assert.equal(b.attempts, 6);
  assert.equal(b.firstAccuracy, 0);
  assert.equal(b.eventualAccuracy, 0.5);
  close(b.variableCost, 6 * 0.00016);
  close(b.projectedCost, 0.01 + 200 * 0.00016);
  close(b.costPerSuccess, b.projectedCost / 100);
  assert.equal(result.optimized, null);
  assert.equal(result.savings, null);
  assert.equal(result.meetsTarget, false);
  assert.equal(result.inconclusive, true);
});

test('30% is inclusive, and setup and tool charges can reverse the decision', () => {
  const rows = trials().reverse();
  const report = score(plan, rows);
  assert.equal(report.savings, 0.3);
  assert.equal(report.meetsTarget, true);
  assert.equal(report.inconclusive, false);
  assert.deepEqual(report.byRepeat.map(r => r.repeat), [1, 2, 3]);
  const setup = { baseline: 0, optimized: 0.001 };
  const adjusted = score({ ...plan, setup }, rows);
  close(adjusted.savings, 0.25);
  assert.equal(adjusted.meetsTarget, false);
  for (const row of rows) if (row.arm === 'optimized') row.extraCost = 0.00005;
  const pricey = score(plan, rows);
  close(pricey.savings, -0.2);
  assert.equal(pricey.meetsTarget, false);
});

test('a retry cannot hide worse first-attempt accuracy even when eventual success is perfect', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'optimized' && row.id === 'a') row.first = false;
  const result = score(plan, rows);
  assert.equal(result.optimized.firstAccuracy, 0.5);
  assert.equal(result.optimized.eventualAccuracy, 1);
  assert.equal(result.savings, 0.3);
  assert.equal(result.meetsTarget, false);
  assert.match(result.reasons.join(' '), /accuracy/);
});

test('cost per success can fall as more tasks pass even with identical spend', () => {
  const rows = trials();
  for (const row of rows) {
    row.input = 100;
    if (row.arm === 'baseline' && row.id === 'b') row.first = row.success = false;
  }
  const report = score(plan, rows);
  assert.equal(report.baseline.variableCost, report.optimized.variableCost);
  assert.equal(report.savings, 0.5);
  assert.equal(report.meetsTarget, true);
  for (const row of rows) if (row.arm === 'baseline' && row.repeat === 1) row.first = row.success = false;
  const unstable = score(plan, rows);
  assert.ok(unstable.savings > 0.5);
  assert.equal(unstable.byRepeat[0].savings, null);
  assert.equal(unstable.meetsTarget, false);
  assert.equal(unstable.inconclusive, true);
});

test('paired variation and a single run cannot qualify on aggregate savings alone', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'optimized') row.input = row.repeat === 1 ? 100 : 40;
  const report = score(plan, rows);
  close(report.savings, 0.4);
  assert.equal(report.inconclusive, true);
  assert.equal(report.meetsTarget, false);
  assert.deepEqual(report.byRepeat.map(r => r.meetsTarget), [false, true, true]);
  const once = score({ ...plan, repeats: 1 }, trials().filter(r => r.repeat === 1));
  assert.equal(once.inconclusive, true);
  assert.equal(once.meetsTarget, false);
});

test('zero successes or a free baseline cannot produce a relative savings claim', () => {
  for (const arm of ['baseline', 'optimized']) {
    const rows = trials();
    for (const row of rows) if (row.arm === arm) row.first = row.success = false;
    const report = score(plan, rows);
    assert.equal(report[arm].costPerSuccess, null);
    assert.ok(report[arm].variableCost > 0);
    assert.equal(report.savings, null);
    assert.equal(report.inconclusive, true);
    assert.equal(report.meetsTarget, false);
  }
  const free = trials().map(r => ({ ...r, input: 0 }));
  assert.equal(score(plan, free).savings, null);
});

test('partial pairs, duplicate trials, invalid counts, malformed results and bad plans fail', () => {
  const rows = trials();
  for (const invalid of [[], rows.slice(1), trials(['optimized']), [...rows.slice(1), rows[1]]]) {
    assert.throws(() => score(plan, invalid), /Missing|Duplicate/);
  }
  for (const fields of [
    { arm: 'other' }, { id: 'missing' }, { repeat: 0 }, { repeat: 4 }, { first: 1 }, { success: false },
    { output: -1 }, { cacheWrite: undefined }, { cacheRead: 0.1 }, { input: Infinity },
    { extraCost: NaN }, { extraCost: -1 }, { input: Number.MAX_SAFE_INTEGER },
  ]) assert.throws(() => score(plan, [{ ...rows[0], ...fields }, ...rows.slice(1)]));
  for (const fields of [
    { ids: [] }, { ids: ['a', 'a'] }, { repeats: 0 }, { uses: 1.1 }, { setup: { baseline: 0 } },
    { rates: { ...plan.rates, input: -1 } }, { rates: { ...plan.rates, output: Infinity } },
  ]) assert.throws(() => score({ ...plan, ...fields }, rows));
});
