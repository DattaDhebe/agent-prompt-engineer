import assert from 'node:assert/strict';
import test from 'node:test';
import { contract } from '../profiles/format.mjs';
import { protocol } from '../eval/agent/cache/run.mjs';
import { verify } from '../eval/agent/cache/report.mjs';
import { language } from '../eval/agent/mixed/language.mjs';
import { verify as verifyMixed } from '../eval/agent/mixed/report.mjs';
import { sameSource } from '../eval/agent/versions.mjs';
import { atReadRate } from '../eval/agent/cache/pricing.mjs';

const frozen = await protocol();
const { original, stable } = frozen;

function samples() {
  const baseline = { planSha256: original.planSha256, agents: {} };
  const data = { planSha256: stable.planSha256, baselineSha256: baseline.planSha256,
    controlSha256: frozen.control.planSha256, codexControl: null, agents: {} };
  const usage = { input: 5200, cacheRead: 0, cacheWrite: 0, output: 20, extraCost: 0 };
  for (const agent of Object.keys(original.plan.agents)) {
    const info = { toolsHash: 'c'.repeat(64), developerParts: agent === 'codex' ? 3 : 0, setup: { ...usage } };
    const trials = original.schedule.slice(1).map(({ id, repeat }) => {
      const item = original.items.find(t => t.id === id);
      return { ...usage, id, repeat, first: true, success: true,
        ...(item.workload === 'writing' ? { checks: '1111' } : {}) };
    });
    baseline.agents[agent] = { ...info, trials: trials.map((row, i) => ({
      ...row, topic: contract(original.schedule[i + 1].request)?.topic ?? null,
      changed: false, delivered: true, ...(row.checks ? { deliveredChecks: '1111' } : {}),
    })) };
    data.agents[agent] = { ...info, setup: { ...usage }, trials: trials.map(row =>
      ({ ...row, input: 200, cacheRead: 5000 })) };
    if (agent === 'codex') data.codexControl = { ...info, setup: { ...usage }, trials };
  }
  return { baseline, data };
}

test('the cache trial has an identical schedule and distinct protocol with pinned compatible sources', () => {
  assert.deepEqual(original.schedule, stable.schedule);
  assert.equal(stable.schedule.length, 61);
  assert.notEqual(stable.planSha256, original.planSha256);
  assert.equal(sameSource('a', 'b'), false);
  assert.equal(sameSource(undefined, undefined), false);
  assert.equal(sameSource(original.plan.suiteSha256, stable.planSha256), false);
});

test('separate cache discounts from actual reductions in total tokens', async () => {
  const { baseline, data } = samples();
  const { observed, cold } = await verify(frozen, baseline, data);
  for (const [agent, reports] of Object.entries(observed)) {
    for (const [key, report] of Object.entries(reports)) {
      assert.equal(report.meetsTarget, true);
      assert.equal(report.baseline.attempts, 15);
      assert.equal(report.optimized.attempts, 15);
      assert.equal(report.baseline.setup, report.optimized.setup);
      assert.equal(report.baseline.input, report.optimized.input + report.optimized.cacheRead);
      assert.equal(cold[agent][key].savings, 0);
      assert.equal(cold[agent][key].meetsTarget, false);
    }
  }
});

test('a first-pass regression or no extra cache reads invalidates the corresponding comparison', async () => {
  const { baseline, data } = samples();
  const task = original.items.find(t => t.workload === 'classification');
  const row = data.agents.codex.trials.find(r => r.id === task.id);
  row.first = row.success = false;
  data.agents.claude.trials.forEach(r => { r.cacheRead = 0; r.input = 4096; });
  const { observed } = await verify(frozen, baseline, data);
  assert.equal(observed.codex.classification.meetsTarget, false);
  assert.equal(atReadRate(observed.codex.classification, 0).lostAccuracy, true);
  assert.equal(atReadRate(observed.codex.classification, 0).meets, false);
  assert.ok(observed.codex.classification.savings > 0.3);
  assert.equal(observed.codex.code.meetsTarget, true);
  assert.ok(observed.claude.code.reasons.includes('No increase in cache reads.'));
});

test('a price change preserves measured attempts and rejects undefined repeat costs', async () => {
  const { baseline, data } = samples();
  const { observed } = await verify(frozen, baseline, data);
  const report = observed.codex.code;
  assert.equal(atReadRate(report, 0).meets, true);
  assert.equal(atReadRate(report, 1).meets, false);
  assert.ok(Math.abs(atReadRate(report, 1).savings) < 1e-12);
  for (const rate of [NaN, -1, 1.01, Infinity, '0']) assert.throws(() => atReadRate(report, rate));
  report.byRepeat[0].baseline.success = 0;
  assert.equal(atReadRate(report, 0).undefinedRun, true);
  assert.equal(atReadRate(report, 0).meets, false);
  assert.equal(report.baseline.success, 15);
});

test('the additional Codex control is present, validated and used instead of the mixed arm', async () => {
  const { baseline, data } = samples();
  const original = data.codexControl.trials[0];
  original.input += 5;
  const result = await verify(frozen, baseline, data);
  const task = original.id;
  const group = frozen.original.items.find(t => t.id === task).workload;
  assert.equal(result.observed.codex[group].baseline.input, 5200 * 15 + 5);
  const invalid = structuredClone(data);
  invalid.codexControl.trials[0].answer = 'do not publish';
  await assert.rejects(verify(frozen, baseline, invalid));
  await assert.rejects(verify(frozen, baseline, { ...data, controlSha256: data.baselineSha256 }));
});

test('verify original raw grades, repeated order, evidence isolation and cache counters', async () => {
  for (const alter of [
    (base, arm, row) => { row.answer = 'private'; },
    (base, arm, row) => { row.input = 12288; },
    (base, arm, row) => { row.cacheRead = -1; },
    (base, arm, row) => { row.id = 'other'; },
    (base, arm, row) => { row.first = false; },
    (base, arm) => { arm.setup.cacheRead = 1; },
    (base, arm) => { arm.trials.pop(); },
    (base, arm) => { arm.toolsHash = '0'.repeat(64); },
    (base, arm) => { arm.developerParts = 0; },
    base => { base.trials[0].topic = 'unknown'; },
    base => { base.trials[0].delivered = false; },
    base => { base.trials[0].request = 'private'; },
    base => { base.trials.find(r => r.checks).deliveredChecks = '0000'; },
  ]) {
    const { baseline, data } = samples();
    const arm = data.agents.codex;
    alter(baseline.agents.codex, arm, arm.trials[0]);
    await assert.rejects(verify(frozen, baseline, data));
  }
});

test('the formatting study includes changed and unchanged replies and blocks misrouting', async () => {
  const { baseline } = samples();
  const changed = baseline.agents.codex.trials.find(row => row.topic === 'extraction');
  changed.success = changed.first = false;
  changed.changed = true;
  const { results, intent } = await verifyMixed(original, baseline);
  const report = results.observed.codex.extraction;
  assert.equal(report.gained, 1);
  assert.equal(report.changed, 1);
  assert.equal(report.lost, 0);
  assert.equal(report.baseline.projectedCost, report.optimized.projectedCost);
  assert.equal(report.meetsTarget, false);
  assert.ok(intent.stats.code.falseSelections > 0);
  assert.equal(results.observed.codex.code.meetsTarget, false);
});

test('two independent language panels show coverage and false selections separately', async () => {
  const panels = await language();
  for (const [key, counts] of Object.entries({ first: [6, 1, 11, 0], second: [5, 1, 6, 2] })) {
    const sum = values => Object.values(values).reduce((a, b) => a + b);
    const panel = panels[key];
    assert.deepEqual([panel.original, panel.candidate].flatMap(r => [sum(r.good), sum(r.falseSelections)]), counts);
    assert.equal(panel.original.unrelated, key === 'first' ? 36 : 30);
    assert.equal(sum(panel.original.eligible), panel.original.unrelated);
  }
});
