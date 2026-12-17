import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { switchPrice } from '../eval/agent/route/scenario.mjs';
import { routeLimit } from '../eval/agent/route/limits.mjs';

function diagnostic({ decline = false, zero = false } = {}) {
  const run = (repeat, passes) => {
    const arm = first => ({
      first, success: first, attempts: repeat ? 6 : 18,
      extraCost: 0, setup: 20, projectedCost: 200, variableCost: 180,
      costPerSuccess: first ? 100 : null,
    });
    const first = repeat === 2 && zero ? 0 : passes - (decline ? 1 : 0);
    return { baseline: arm(passes), optimized: arm(first), repeat };
  };
  const report = { ...run(0, 12), repeats: 3, byRepeat: [1, 2, 3].map(i => run(i, 4)) };
  return { ...report, limit: routeLimit(report), stretch: routeLimit(report, 0.5) };
}

test('relative prices include warmups and preserve the fixed reference and all attempt counts', () => {
  const before = diagnostic();
  const original = structuredClone(before);
  const browser = runInNewContext('(' + switchPrice.toString() + ')');
  for (const price of [1, 50, 51, 70, 71, 100, 200]) {
    const scenario = switchPrice(before, price);
    assert.equal(scenario.clears30, price <= 70);
    assert.equal(scenario.clears50, price <= 50);
    assert.deepEqual(JSON.parse(JSON.stringify(browser(before, price))), JSON.parse(JSON.stringify(scenario)));
    for (const row of [scenario, ...scenario.byRepeat]) {
      assert.equal(row.baseline.costPerSuccess, 100);
      assert.equal(row.optimized.setup, 20 * (price / 100));
      assert.equal(row.optimized.projectedCost, 200 * (price / 100));
      assert.equal(row.optimized.costPerSuccess, price);
      assert.equal(row.optimized.first, row.baseline.first);
    }
  }
  assert.deepEqual(before, original);
});

test('even the lowest price cannot erase undefined results or a decline', () => {
  for (const options of [{ decline: true }, { zero: true }]) {
    const result = switchPrice(diagnostic(options), 1);
    assert.equal(result.clears30, false);
    assert.equal(result.clears50, false);
    if (options.zero) {
      assert.equal(result.byRepeat[1].savings, null);
      assert.equal(result.byRepeat[1].optimized.costPerSuccess, null);
    }
  }
  for (const price of [-1, 0, 50.1, '50', 201, Infinity]) assert.throws(() => switchPrice(diagnostic(), price));
  assert.throws(() => switchPrice({}, 100));
  const extra = diagnostic();
  extra.byRepeat[1].optimized.extraCost = 0.1;
  assert.throws(() => switchPrice(extra, 50));
});
