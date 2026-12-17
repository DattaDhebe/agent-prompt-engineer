import assert from 'node:assert/strict';
import test from 'node:test';
import { published } from '../eval/agent/records/evidence.mjs';
import { readText } from '../eval/run.mjs';

test('lookup totals include all metered model calls and the correct count of zero-token completions', async () => {
  const { intent, results } = await published();
  assert.deepEqual(intent, { answered: 3, wrong: 0, falseSelections: 0, eligible: 40, unrelated: 60 });
  const { agents } = JSON.parse(await readText(new URL('../eval/agent/records/results.json', import.meta.url)));
  for (const [name, record] of Object.entries(agents)) {
    for (const view of Object.values(results)) {
      const report = view[name].extraction;
      assert.equal(report.localErrors, 0);
      assert.equal(report.resolved, 12);
      assert.equal(report.optimized.first - report.baseline.first, report.localGains + report.otherGains - report.otherLosses);
      for (const arm of ['baseline', 'optimized']) {
        const run = report[arm];
        const calls = record[arm].calls;
        const local = arm === 'optimized' ? 12 : 0;
        assert.equal(run.attempts, 54);
        assert.equal(calls.length + local, run.attempts);
        assert.equal(run.first, calls.filter(c => c.pass).length + local);
        assert.equal(run.first, run.success);
        const price = call => Object.entries(report.rates).reduce((sum, [k, p]) => sum + call[k] * p, 0) / 1e6 + call.extraCost;
        const spend = calls.reduce((sum, c) => sum + price(c), 0);
        assert.ok(Math.abs(spend - run.variableCost) < 1e-12);
        const expected = (spend + price(record[arm].setup) * 54 / 200) / run.success;
        assert.ok(Math.abs(expected - run.costPerSuccess) < 1e-12);
      }
      if (name === 'codex') {
        assert.equal(report.inconclusive, true);
        assert.equal(report.meetsTarget, false);
        assert.equal(report.interruption.unmetered, 1);
      }
    }
  }
});


test('neither client passes the complete cost and accuracy checks', async () => {
  const { results } = await published();
  for (const view of Object.values(results)) {
    assert.equal(view.codex.extraction.meetsTarget, false);
    assert.equal(view.claude.extraction.meetsTarget, false);
    assert.equal(view.claude.extraction.baseline.first, 32);
    assert.equal(view.claude.extraction.optimized.first, 34);
    assert.ok(view.claude.extraction.byRepeat[0].optimized.first < view.claude.extraction.byRepeat[0].baseline.first);
  }
});
