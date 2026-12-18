import assert from 'node:assert/strict';
import test from 'node:test';
import { published, saveOutcomes } from '../eval/agent/checked/evidence.mjs';
import { protocol, source } from '../eval/agent/checked/run.mjs';

const pairs = {
  combined: ['baseline', 'optimized'],
  role: ['baseline', 'short'],
  feedback: ['short', 'optimized'],
};

test('each failing first save counts once even with multiple edits and incomplete delivery', () => {
  const saved = checked => ({ tool: 'write_file', ok: true, checked });
  const failed = { tool: 'write_file', ok: false };
  assert.deepEqual(saveOutcomes([
    { tools: [failed, saved('fail'), saved('fail'), saved('pass')], pass: true },
    { tools: [saved('fail'), saved('pass')], pass: false },
    { tools: [saved('fail'), failed], pass: false },
    { tools: [saved('unavailable'), saved('pass')], pass: true },
    { tools: [saved('pass'), saved('fail')], pass: false },
    { tools: [] },
    { status: 'unmetered' },
  ]), { missing: 1, failedFirst: 3, revised: 2, recovered: 1, lastPublicPass: 3, accepted: 2 });
});
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
const close = (actual, expected) => {
  if (expected === null) assert.equal(actual, null);
  else assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10,
    'Expected ' + expected + ', received ' + actual);
};

// Price each known call directly from its disjoint token counts, including
// calls preceding a provider failure. One session is one attempted task.
function auditArm(actual, trials, arm, band, workload, inline) {
  const finished = trials.filter(t => t.status !== 'unmetered');
  const unknown = trials.length - finished.length;
  const passes = trials.filter(t => t.pass);
  assert.equal(actual.attempts, trials.length);
  assert.equal(actual.first, passes.length);
  assert.equal(actual.success, passes.length);
  assert.equal(actual.firstAccuracy, passes.length / trials.length);
  assert.equal(actual.eventualAccuracy, actual.firstAccuracy);
  assert.equal(actual.unknownCalls, unknown);
  for (const status of ['complete', 'exit', 'limit', 'unmetered']) {
    assert.equal(actual.statuses[status], trials.filter(t => t.status === status).length);
  }
  const calls = trials.flatMap(t => t.calls);
  const first = trials.map(t => t.calls[0]);
  assert.equal(actual.initialInput, first.every(Boolean) ?
    sum(first, 'input') + sum(first, 'cacheRead') + sum(first, 'cacheWrite') : null);
  assert.equal(actual.calls, calls.length);
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost']) {
    assert.equal(actual[key], sum(calls, key));
  }
  const cost = calls.reduce((total, c) => {
    const cache = band === 'observed' ? c.cacheRead * 0.1 + c.cacheWrite * 1.25 : c.cacheRead + c.cacheWrite;
    return total + (c.input + cache + 4 * c.output) / 1e6 + c.extraCost;
  }, 0);
  assert.equal(actual.setup, 0);
  assert.equal(Boolean(actual.variableCostIsMinimum), unknown > 0);
  close(actual.variableCost, cost);
  close(actual.projectedCost, unknown ? null : cost * 200 / trials.length);
  const perSuccess = unknown || !passes.length ? null : cost / passes.length;
  close(actual.costPerSuccess, perSuccess);

  const inside = t => inline.has(t.id);
  const lookup = t => t.tools.some(a => a.ok && a.bytes && ['search', 'read_file'].includes(a.tool));
  const write = a => a.tool === 'write_file' && a.ok && a.bytes;
  assert.equal(actual.inline, trials.filter(inside).length);
  assert.equal(actual.fileTasks, trials.length - actual.inline);
  assert.equal(actual.inlinePassed, passes.filter(inside).length);
  assert.equal(actual.filePassed, passes.length - actual.inlinePassed);
  assert.equal(actual.modelReads, finished.filter(lookup).length);
  assert.equal(actual.noLookup, workload === 'code' ? 0 :
    finished.filter(t => !inside(t) && !lookup(t)).length);
  assert.ok(passes.every(t => workload === 'code' ? t.tools.some(write) : inside(t) || lookup(t)));
  assert.equal(actual.edited, finished.filter(t => t.tools.some(write)).length);
  assert.equal(actual.checked, finished.filter(t => t.tools.some(a => a.tool === 'check')).length);
  const tools = finished.flatMap(t => t.tools);
  assert.equal(actual.tools, tools.length);
  assert.equal(actual.toolFailures, tools.filter(a => !a.ok).length);
  assert.equal(actual.bytes, sum(tools, 'bytes'));
  for (const [tool, count] of Object.entries(actual.toolCounts)) {
    assert.equal(count, tools.filter(a => a.tool === tool).length);
  }
  const checks = arm === 'optimized' ? tools.filter(write) : [];
  if (workload === 'code' && arm === 'optimized') {
    const saves = finished.map(t => ({ events: t.tools.filter(write), pass: t.pass }));
    const failed = saves.filter(t => t.events[0]?.checked === 'fail');
    const green = saves.filter(t => t.events.at(-1)?.checked === 'pass');
    assert.deepEqual(actual.saves, {
      missing: unknown, failedFirst: failed.length,
      revised: failed.filter(t => t.events.length >= 2).length,
      recovered: failed.filter(t => t.events.length >= 2 && t.pass).length,
      lastPublicPass: green.length, accepted: green.filter(t => t.pass).length,
    });
  } else assert.equal(actual.saves, undefined);
  assert.equal(actual.autoPass, checks.filter(a => a.checked === 'pass').length);
  assert.equal(actual.autoFail, checks.filter(a => a.checked === 'fail').length);
  assert.equal(actual.unavailable, checks.filter(a => a.checked === 'unavailable').length);
  assert.equal(actual.autoPass + actual.autoFail + actual.unavailable, checks.length);
  return perSuccess;
}

function auditWorkload(group, blocks, arms, band, workload, items) {
  const ids = items.filter(t => t.workload === workload).map(t => t.id);
  const inline = new Set(items.filter(t => t.inline).map(t => t.id));
  assert.deepEqual(group.byRepeat.map(r => r.repeat), [1, 2, 3]);
  for (const row of [group, ...group.byRepeat]) {
    const selected = blocks.filter(b => row === group || b.repeat === row.repeat);
    const [a, b] = arms.map((arm, i) => {
      const trials = selected.filter(block => block.arm === arm)
        .flatMap(block => block.trials.filter(t => ids.includes(t.id)));
      assert.equal(trials.length, row === group ? 12 : 4);
      return auditArm(i ? row.optimized : row.baseline, trials, arm, band, workload, inline);
    });
    const savings = a && b !== null ? 1 - b / a : null;
    close(row.savings, savings);
    const interrupted = selected.some(block => block.trials.some(t => t.status === 'unmetered'));
    if (interrupted || group.optimized.unavailable || savings === null) {
      assert.equal(row.inconclusive, true);
      assert.equal(row.meetsTarget, false);
    }
    for (const subset of ['inline', 'file']) {
      const key = subset + 'Passed';
      const lost = Math.max(0, row.baseline[key] - row.optimized[key]);
      assert.equal(row.losses[subset], lost);
      if (lost) assert.equal(row.meetsTarget, false);
    }
    if (row.meetsTarget) {
      assert.ok(savings >= 0.3 - 1e-12);
      assert.ok(row.optimized.first >= row.baseline.first);
    } else assert.equal(group.meetsTarget, false);
  }
}

test('all three comparisons reconcile to 288 original sessions at both input prices', async () => {
  const { plan, items } = await protocol();
  const { blocks } = JSON.parse(await source('evidence.json'));
  const reports = await published();
  assert.equal(blocks.length, 18);
  assert.equal(blocks.flatMap(b => b.trials).length, 288);
  for (const [name, arms] of Object.entries(pairs)) {
    const { results, qualifies } = reports[name];
    for (const agent of Object.keys(plan.agents)) {
      const selected = blocks.filter(b => b.agent === agent && arms.includes(b.arm));
      let eligible = true;
      for (const band of ['observed', 'cold']) {
        for (const workload of plan.workloads) {
          const group = results[band][agent][workload];
          auditWorkload(group, selected, arms, band, workload, items);
          eligible &&= group.meetsTarget && !group.inconclusive;
        }
      }
      assert.equal(qualifies[agent], eligible);
    }
  }
});
