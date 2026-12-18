import assert from 'node:assert/strict';
import test from 'node:test';
import { limits } from '../eval/agent/desk/bounds.mjs';
import { published } from '../eval/agent/desk/evidence.mjs';

const rates = { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 };
const base = { input: 2, output: 1, cacheRead: 15, cacheWrite: 2, setup: 0, extraCost: 0,
  success: 1, unknownCalls: 0 };
const short = { ...base, input: 1, output: 3, cacheRead: 10, cacheWrite: 0, success: 2, unknownCalls: 1 };

function trial(a = {}, b = {}, prices = rates) {
  const code = { baseline: { ...base, ...a }, optimized: { ...short, ...b }, rates: prices, byRepeat: [] };
  return limits({ results: { observed: { codex: { code } } } }).observed.codex.code.pooled;
}

test('the ceiling prices disjoint token counters and allows different numbers of successful tasks', () => {
  assert.deepEqual(trial(), { maxSavings: 0.3, allowance: 0.000014, known: 0.000014, remaining: 0, ruledOut: false });
  const more = trial({}, { cacheRead: 11 });
  assert.equal(more.remaining, -0.0000001);
  assert.equal(more.ruledOut, true);
  assert.equal(trial({}, { success: 1 }).maxSavings, -0.4);
  assert.equal(trial({}, { cacheRead: 9 }).remaining, 0.0000001);
});

test('the decision is exact even when allowance and known cost round to the same display value', () => {
  const a = { input: 9_000_000_000_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };
  const b = { input: 6_300_000_000_000_000, output: 0, cacheRead: 0, success: 1 };
  assert.equal(trial(a, b).ruledOut, false);
  const over = trial(a, { ...b, cacheRead: 1 });
  assert.equal(over.known, over.allowance);
  assert.equal(over.remaining, -0.0000001);
  assert.equal(over.ruledOut, true);
});

test('undefined comparisons, complete short bills and other cost models yield no diagnostic', () => {
  for (const change of [{ unknownCalls: 1 }, { variableCostIsMinimum: true },
    { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }]) assert.equal(trial(change), null);
  for (const change of [{ setup: 1 }, { extraCost: 0.1 }, { success: 0 },
    { input: -1 }, { output: 0.5 }, { cacheRead: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.equal(trial(change), null);
    assert.equal(trial({}, change), null);
  }
  assert.equal(trial({}, { unknownCalls: 0 }), null);
  assert.equal(trial({}, {}, { ...rates, cacheRead: 0 }), null);
});

test('public paired records rule out the discounted target in Codex repair repeat 2 only', async () => {
  const report = await published();
  const snapshot = structuredClone(report);
  const result = limits(report);
  assert.deepEqual(report, snapshot);
  const codex = result.observed.codex.code;
  assert.equal(codex.pooled.remaining, 0.00197505);
  assert.deepEqual(codex.byRepeat[1], { maxSavings: 110047 / 373436, allowance: 0.02614052,
    known: 0.0263389, remaining: -0.00019838, ruledOut: true });
  assert.equal(result.cold.codex.code.byRepeat[1].remaining, 0.043153);
  assert.equal(result.observed.claude.code.pooled.remaining, 0.0143629);
  for (const [band, agents] of Object.entries(result)) {
    for (const [agent, groups] of Object.entries(agents)) {
      assert.deepEqual(Object.keys(groups), ['code', 'extraction', 'classification', 'writing']);
      assert.equal(groups.code.pooled.ruledOut, false);
      assert.deepEqual(groups.code.byRepeat.map(t => t?.ruledOut ?? null),
        [null, band === 'observed' && agent === 'codex', false]);
      const measured = report.results[band][agent].code;
      assert.equal(measured.savings, null);
      assert.equal(measured.meetsTarget, false);
      for (const name of ['extraction', 'classification', 'writing']) {
        assert.deepEqual(groups[name], { pooled: null, byRepeat: [null, null, null] });
      }
    }
  }
});
