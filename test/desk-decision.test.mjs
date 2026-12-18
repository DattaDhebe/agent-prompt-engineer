import assert from 'node:assert/strict';
import test from 'node:test';
import { interrupted } from '../eval/agent/desk/decision.mjs';

function sample() {
  function score(n) {
    return {
      meetsTarget: true, inconclusive: false, reasons: [], savings: 0.45,
      baseline: { first: n, costPerSuccess: 0.01 }, optimized: { first: n, costPerSuccess: 0.0055 },
    };
  }
  const workloads = () => Object.fromEntries(['code', 'extraction', 'classification', 'writing'].map(key =>
    [key, { ...score(12), byRepeat: [2, 1, 3].map(repeat => ({ repeat, ...score(4) })) }]));
  const price = () => ({ codex: workloads(), claude: workloads() });
  return { results: { observed: price(), cold: price() }, qualifies: { codex: true, claude: true } };
}

test('a replacement prevents qualification without altering estimates or unaffected repeats', () => {
  const original = sample();
  const result = interrupted(original);
  assert.deepEqual(original, sample());
  assert.deepEqual(result.interrupted, { agent: 'claude', arm: 'baseline', repeat: 1 });
  assert.deepEqual(result.qualifies, { codex: true, claude: false });
  for (const [price, band] of Object.entries(result.results)) {
    assert.deepEqual(band.codex, original.results[price].codex);
    assert.notEqual(band.codex.code.baseline, original.results[price].codex.code.baseline);
    for (const [key, group] of Object.entries(band.claude)) {
      const before = original.results[price].claude[key];
      const reason = group.reasons.at(-1);
      assert.match(reason, /replacement.*charge is unknown.*published estimates/);
      const gated = row => ({ ...row, meetsTarget: false, inconclusive: true, reasons: [reason] });
      assert.deepEqual(group, {
        ...gated(before), byRepeat: before.byRepeat.map(row => row.repeat === 1 ? gated(row) : row),
      });
    }
  }
  assert.deepEqual(interrupted(result), result);
});

test('existing failures and undefined savings remain visible beside the interruption', () => {
  const original = sample();
  const group = original.results.cold.claude.code;
  for (const row of [group, group.byRepeat[1]]) {
    row.meetsTarget = false;
    row.inconclusive = true;
    row.reasons.push('Zero successful tasks in an arm.');
    row.savings = null;
  }
  const updated = interrupted(original).results.cold.claude.code;
  for (const row of [updated, updated.byRepeat[1]]) {
    assert.equal(row.savings, null);
    assert.equal(row.reasons.length, 2);
    assert.equal(row.reasons[0], 'Zero successful tasks in an arm.');
  }
});

test('reject a missing or ambiguous replacement identity', () => {
  for (const repeats of [[2, 3], [1, 1, 3]]) {
    const original = sample();
    original.results.observed.claude.code.byRepeat = repeats.map(repeat => ({ repeat }));
    assert.throws(() => interrupted(original), /exactly one replacement/);
  }
});
