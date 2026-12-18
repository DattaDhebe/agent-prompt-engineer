import assert from 'node:assert/strict';
import test from 'node:test';
import { published } from '../eval/agent/workspace/evidence.mjs';
import { protocol, source } from '../eval/agent/workspace/run.mjs';

test('public project comparisons account for every session, tool and model call exactly once', async () => {
  const { plan, items } = await protocol();
  const { blocks } = JSON.parse(await source('evidence.json'));
  const report = await published();
  const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
  assert.equal(blocks.flatMap(b => b.trials).length, 192);
  for (const agent of Object.keys(plan.agents)) {
    let eligible = true;
    for (const [band, reports] of Object.entries(report.results)) {
      for (const [workload, report] of Object.entries(reports[agent])) {
        eligible &&= report.meetsTarget && !report.inconclusive;
        const ids = items.filter(t => t.workload === workload).map(t => t.id);
        for (const arm of ['baseline', 'optimized']) {
          const trials = blocks.filter(b => b.agent === agent && b.arm === arm)
            .flatMap(b => b.trials.filter(t => ids.includes(t.id)));
          const actual = report[arm];
          assert.equal(trials.length, 12);
          assert.equal(actual.first, trials.filter(t => t.pass).length);
          assert.equal(actual.success, actual.first);
          assert.equal(actual.attempts, trials.length);
          assert.equal(actual.setup, 0);
          const tools = trials.flatMap(t => t.tools);
          assert.equal(actual.noLookup, trials.filter(t => !t.tools.some(op =>
            op.ok && op.bytes && (op.tool === 'search' || op.tool === 'read_file'))).length);
          assert.equal(actual.edited, trials.filter(t => t.tools.some(op => op.tool === 'write_file' && op.ok)).length);
          if (workload !== 'code') assert.equal(actual.edited, 0);
          assert.ok(actual.first <= (workload === 'code' ? actual.edited : actual.attempts - actual.noLookup));
          assert.equal(actual.tools, tools.length);
          assert.equal(actual.bytes, sum(tools, 'bytes'));
          assert.equal(actual.toolFailures, tools.filter(t => !t.ok).length);
          assert.equal(Object.values(actual.statuses).reduce((a, b) => a + b, 0), trials.length);
          const calls = trials.flatMap(t => t.calls);
          assert.equal(actual.calls, calls.length);
          const cached = band === 'cold' ? 1 : 0.1;
          const write = band === 'cold' ? 1 : 1.25;
          const total = (sum(calls, 'input') + sum(calls, 'cacheRead') * cached +
            sum(calls, 'cacheWrite') * write + sum(calls, 'output') * 4) / 1e6;
          assert.ok(Math.abs(actual.variableCost - total) < 1e-10);
          if (actual.success) assert.ok(Math.abs(actual.costPerSuccess - total / actual.success) < 1e-10);
          else assert.equal(actual.costPerSuccess, null);
          for (const k of ['attempts', 'calls', 'tools', 'input', 'output', 'cacheRead', 'cacheWrite', 'first', 'noLookup', 'edited']) {
            assert.equal(sum(report.byRepeat.map(r => r[arm]), k), actual[k]);
          }
        }
      }
    }
    assert.equal(report.qualifies[agent], eligible);
  }
});
