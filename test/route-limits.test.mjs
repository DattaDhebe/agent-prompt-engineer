import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { compare } from '../eval/agent/brief/report.mjs';
import { routeLimit } from '../eval/agent/route/limits.mjs';
import { score } from '../eval/agent/score.mjs';

const plan = {
  ids: ['a', 'b'], repeats: 3, uses: 20, setup: { baseline: 0, optimized: 0 },
  rates: { input: 1e6, output: 4e6, cacheRead: 1e5, cacheWrite: 1.25e6 },
};
const trials = () => ['baseline', 'optimized'].flatMap(arm =>
  [1, 2, 3].flatMap(repeat => plan.ids.map(id => ({
    id, arm, repeat, first: true, success: true, topic: null,
    input: arm === 'baseline' ? 100 : 70, output: 0, cacheRead: 0, cacheWrite: 0, extraCost: 0,
  }))));
const unavailable = { status: 'undefined', maxRateMultiplier: null, limitingRepeat: null };

test('the browser function scales the full secondary price, including each repeat’s warmup', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'optimized') {
    Object.assign(row, { input: 30, output: 5, cacheRead: 100, cacheWrite: 8 });
  }
  const report = compare(plan, rows, [0, 800, 0].map(optimized => ({ baseline: 200, optimized })));
  const browser = runInNewContext('(' + routeLimit.toString() + ')');
  // Repeat 2 costs 100 + 200/20 vs 70 + 800/20 per success. Both are 110.
  for (const target of [0.30, 0.50]) {
    const expected = { status: 'bounded', maxRateMultiplier: 1 - target, limitingRepeat: 2 };
    assert.deepEqual(routeLimit(report, target), expected);
    assert.deepEqual(JSON.parse(JSON.stringify(browser(report, target))), expected);
  }
});

test('equal rates qualify at the inclusive boundary, and a cheaper route can afford a premium', () => {
  const rows = trials();
  assert.deepEqual(routeLimit(score(plan, rows)), { status: 'bounded', maxRateMultiplier: 1, limitingRepeat: 0 });
  for (const row of rows) if (row.arm === 'optimized') row.input = 25;
  assert.equal(routeLimit(score(plan, rows), 0.50).maxRateMultiplier, 2);
});

test('the pool can be stricter than every repeat when success counts differ', () => {
  const rows = trials();
  for (const row of rows) {
    if (row.arm === 'optimized') row.input = row.repeat === 1 ? 200 : 100;
    else if (row.id === 'a' && row.repeat === 1) row.first = row.success = false;
  }
  const result = routeLimit(score(plan, rows));
  assert.equal(result.status, 'bounded');
  assert.equal(result.limitingRepeat, 0);
  assert.ok(Math.abs(result.maxRateMultiplier - 0.7 * (600 / 5) / (800 / 6)) < 1e-12);
});

test('retries and offsetting gains cannot hide a first-attempt regression', () => {
  const rows = trials();
  for (const row of rows) if (row.arm === 'optimized' && row.repeat === 3) row.first = false;
  const blocked = { ...unavailable, status: 'accuracy' };
  assert.deepEqual(routeLimit(score(plan, rows)), blocked);
  for (const row of rows) if (row.arm === 'baseline' && row.repeat === 1) row.first = false;
  const report = score(plan, rows);
  assert.equal(report.baseline.first, report.optimized.first);
  assert.deepEqual(routeLimit(report), blocked);
});

test('no threshold for zero successes, unpriced arms or non-token charges in either arm', () => {
  for (const arm of ['baseline', 'optimized']) {
    for (const patch of [{ first: false, success: false }, { input: 0 }, { extraCost: 1 }]) {
      const rows = trials();
      for (const row of rows) if (row.arm === arm && row.repeat === 2) Object.assign(row, patch);
      assert.deepEqual(routeLimit(score(plan, rows)), unavailable);
    }
  }
});

test('missing repeats, malformed summaries and unsupported numbers yield JSON-safe results', () => {
  const report = score(plan, trials());
  assert.deepEqual(routeLimit(null), unavailable);
  for (const target of [0, 1, -0.3, '0.3', NaN, Infinity]) assert.deepEqual(routeLimit(report, target), unavailable);
  for (const change of [
    r => r.byRepeat.pop(),
    r => { r.byRepeat[1].repeat = 1; },
    r => { r.optimized = null; },
    r => { r.baseline.attempts++; },
    r => { r.optimized.first = -1; },
    r => { r.optimized.setup = Infinity; },
    r => { r.baseline.variableCost = -1; },
    r => { r.byRepeat[0].baseline.costPerSuccess = NaN; },
    r => { r.optimized.costPerSuccess = Number.MIN_VALUE; },
  ]) {
    const bad = structuredClone(report);
    change(bad);
    assert.deepEqual(routeLimit(bad), unavailable);
  }
});
