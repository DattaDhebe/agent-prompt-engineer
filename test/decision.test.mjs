import assert from 'node:assert/strict';
import test from 'node:test';
import { prepare } from '../profiles/decision.mjs';
import { protocol } from '../eval/agent/decision/run.mjs';
import { verify } from '../eval/agent/decision/report.mjs';
import { accuracyBudget } from '../eval/agent/decision/impact.mjs';

const request = 'Classify this delivery as Early or Late. Return only the label.\r\nData: due at ten, arrived at nine.';
test('the savings calculator handles thresholds, repeat bottlenecks and zero passes', () => {
  const round = (first, reachedFailures) => ({
    baseline: { first, attempts: 10, projectedCost: 1, costPerSuccess: first ? 1 / first : null },
    optimized: { projectedCost: 1 }, reachedFailures,
  });
  const report = {
    baseline: { first: 14, attempts: 20, projectedCost: 1, costPerSuccess: 1 / 14 },
    optimized: { projectedCost: 1 }, uses: 20, developmentCost: 0.1,
    byRepeat: [round(7, 3), round(7, 3)],
  };
  const result = accuracyBudget(report, 30);
  assert.equal(result.need, 6);
  assert.equal(result.possible, true);
  assert.equal(result.beyondPerfect, false);
  assert.ok(Math.abs(result.best - 0.3) < 1e-12);
  assert.equal(accuracyBudget(report, 30, true).need, 8);
  assert.equal(accuracyBudget(report, 30, true).possible, false);
  assert.throws(() => accuracyBudget(report, -1));
  report.byRepeat = [round(8, 2), round(6, 4)];
  assert.equal(accuracyBudget(report, 30).possible, false);
  assert.equal(accuracyBudget(report, 30).beyondPerfect, true);
  report.byRepeat = [round(0, 10), round(6, 4)];
  assert.equal(accuracyBudget(report, 30).need, null);
  report.baseline = round(0, 10).baseline;
  assert.equal(accuracyBudget(report, 30).best, null);
});

test('the decision example preserves the exact request and never duplicates itself', () => {
  const text = prepare(request);
  assert.ok(text.startsWith(request + '\n\n'));
  assert.ok(text.length < request.length + 200);
  assert.equal(prepare(text), text);
  const similar = 'Choose Blue when wet, Red otherwise. It is wet. Give just one label.';
  assert.equal(prepare(similar).slice(similar.length), text.slice(request.length));
});

test('leave unclear requests, payload instructions and conflicting formats untouched', () => {
  for (const value of [
    '', undefined, 'Pick red or blue.', 'Tell me about classification.',
    'Review this. Message: ' + request, '"' + request + '"', '> ' + request,
    'Write a prompt. ' + request, 'Do not ' + request, 'Classify these. ' + request,
    request + ' Return an explanation too.', request + ' Also give confidence.',
    request + ' One per row.', request + ' Return JSON.', request + ' Then add details.',
    request + ' Badge required.', request.replace('Early or Late', 'X or Y'),
    request + '\u202e', request.repeat(100),
  ]) assert.equal(prepare(value), value);
});

test('both blocks keep the same warmup, ordering, guide and runtime', async () => {
  const { baseline, optimized } = await protocol();
  assert.notEqual(baseline.planSha256, optimized.planSha256);
  assert.deepEqual(baseline.plan, optimized.plan);
  assert.equal(baseline.guide, optimized.guide);
  assert.equal(baseline.schedule.length, 31);
  assert.deepEqual(baseline.schedule[0], optimized.schedule[0]);
  for (const [i, row] of baseline.schedule.slice(1).entries()) {
    const k = Math.floor(i / 10);
    const { id, request } = baseline.items[(i + k) % 10];
    assert.deepEqual(row, { id, request, repeat: k + 1 });
    assert.deepEqual(optimized.schedule[i + 1], { ...row, request: prepare(request) });
  }
});

function artificial(study) {
  const data = { planSha256: study.planSha256, agents: {} };
  for (const [agent, developerParts] of [['codex', 3], ['claude', 0]]) {
    const record = data.agents[agent] = { developerParts, toolsHash: 'a'.repeat(64) };
    for (const arm of ['baseline', 'optimized']) {
      const setup = { input: 5500, output: 2, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
      const trials = study[arm].schedule.slice(1).map(({ id, repeat }) => ({
        id, repeat, ...setup, first: false, success: false,
      }));
      record[arm] = { setup, trials };
    }
  }
  return data;
}

test('zero successes cannot give a saving and altered or identifying records are rejected', async () => {
  const study = await protocol();
  const data = artificial(study);
  const { results } = await verify(study, data);
  for (const view of Object.values(results)) {
    for (const { classification: r } of Object.values(view)) {
      assert.equal(r.savings, null);
      assert.equal(r.meetsTarget, false);
      assert.equal(r.inconclusive, true);
    }
  }
  for (const mutate of [
    r => { r.developerParts = 2; },
    r => { r.optimized.setup.cacheRead = 1; },
    r => { r.baseline.trials[0].answer = 'raw'; },
    r => { r.optimized.trials[1].success = true; },
    r => { r.optimized.trials[0].input = -5; },
    r => { r.baseline.trials.reverse(); },
    r => { r.optimized.trials.pop(); },
  ]) {
    const bad = structuredClone(data);
    mutate(bad.agents.codex);
    await assert.rejects(verify(study, bad));
  }
});

test('random gains on untouched prompts cannot hide a loss on selected prompts', async () => {
  const study = structuredClone(await protocol());
  study.optimized.schedule = study.baseline.schedule.map((row, i) =>
    i % 10 === 1 ? { ...row, request: row.request + ' extra' } : row);
  const data = artificial(study);
  const { baseline, optimized } = data.agents.codex;
  for (const [i, row] of baseline.trials.entries()) {
    if (i % 10 === 0) row.success = row.first = true;
    else optimized.trials[i].success = optimized.trials[i].first = true;
  }
  const r = (await verify(study, data)).results.observed.codex.classification;
  assert.ok(r.savings > 0.3);
  assert.equal(r.matched, 3);
  assert.equal(r.gained, 27);
  assert.equal(r.selectedGains, 0);
  assert.equal(r.selectedLosses, 3);
  assert.ok(r.reasons.some(s => s.includes('declined on selected')));
  assert.equal(r.meetsTarget, false);
});
