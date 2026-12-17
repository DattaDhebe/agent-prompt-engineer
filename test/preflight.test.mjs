import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { preflight } from '../eval/agent/preflight.mjs';

const cli = fileURLToPath(new URL('../eval/agent/preflight.mjs', import.meta.url));
const plan = {
  ids: Array.from({ length: 10 }, (_, i) => 'task' + i), uses: 200, repeats: 2,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 }, setup: { baseline: 0.05 },
};
function trials(n) {
  return [1, 2].flatMap(repeat => plan.ids.map((id, i) => ({
    id, repeat, arm: 'baseline', first: i < n, success: i < n, selected: i >= n,
    input: 10 + repeat, output: 5, cacheRead: 12, cacheWrite: 2, extraCost: 0.01,
  })));
}

test('a selector can just cover 30% with seven passes and three reachable failures', () => {
  const rows = trials(7);
  const result = preflight(plan, rows);
  assert.equal(result.status, 'worth testing');
  assert.equal(result.minimumUniformSpendReduction, 0);
  assert.equal(result.aggregate.bestSavingsAtEqualSpend, 0.3);
  assert.equal(result.aggregate.reachable, 6);
  assert.equal(rows.filter(r => r.success).length, 14);
  const input = JSON.stringify({ plan, rows });
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, [cli, '--stdin'], { input })), result);
});

test('an unselected failure in one repeat can rule out accuracy alone', () => {
  const rows = trials(6);
  rows.at(-1).selected = rows.at(-2).selected = false;
  const result = preflight(plan, rows);
  assert.equal(result.status, 'needs lower spend');
  assert.equal(result.aggregate.requiredSpendReduction, 0);
  assert.equal(result.minimumUniformSpendReduction, 1 / 15);
  assert.equal(preflight(plan, trials(10)).minimumUniformSpendReduction, 0.3);
});

test('no evidence of success, repeated trials or nonzero cost gives no conclusion', () => {
  const none = preflight(plan, trials(0));
  assert.equal(none.status, 'inconclusive');
  assert.equal(none.aggregate.bestSavingsAtEqualSpend, null);
  assert.equal(none.minimumUniformSpendReduction, null);
  assert.equal(preflight({ ...plan, repeats: 1 }, trials(6).slice(0, 10)).status, 'inconclusive');
  const free = { ...plan, setup: { baseline: 0 }, rates: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  assert.equal(preflight(free, trials(5).map(row => ({ ...row, extraCost: 0 }))).status, 'inconclusive');
});

test('preflight rejects missing data, retries and candidate rows', () => {
  for (const change of [{ selected: null }, { first: false }, { arm: 'optimized' }, { cacheRead: -1 }]) {
    const rows = trials(6);
    Object.assign(rows[0], change);
    assert.throws(() => preflight(plan, rows));
  }
  assert.throws(() => preflight(plan, trials(6).slice(1)));
});

test('the recorded classification selector reached no baseline failures', () => {
  const out = execFileSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(out.match(/minimumUniformSpendReduction: 0\.3,/g)?.length, 2);
  assert.equal(out.match(/reachable: 0,/g)?.length, 8);
});
