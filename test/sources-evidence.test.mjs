import assert from 'node:assert/strict';
import test from 'node:test';
import { published } from '../eval/agent/sources/evidence.mjs';
import { protocol, source } from '../eval/agent/sources/run.mjs';

test('the approved file study charges all attempts and keeps attachments separate from model actions', async () => {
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
        for (const r of [report, ...report.byRepeat]) {
          const a = r.baseline.costPerSuccess;
          const b = r.optimized.costPerSuccess;
          if (a === null || b === null) {
            assert.equal(r.savings, null);
            assert.equal(r.meetsTarget, false);
          } else assert.ok(Math.abs(r.savings - (1 - b / a)) < 1e-10);
          if (r.meetsTarget) {
            assert.ok(r.savings >= 0.3);
            assert.ok(r.optimized.first >= r.baseline.first);
          }
        }
        for (const arm of ['baseline', 'optimized']) {
          const trials = blocks.filter(b => b.agent === agent && b.arm === arm)
            .flatMap(b => b.trials.filter(t => ids.includes(t.id)));
          const actual = report[arm];
          assert.equal(trials.length, 12);
          assert.equal(actual.first, trials.filter(t => t.pass).length);
          assert.equal(actual.success, actual.first);
          assert.equal(actual.correct, trials.filter(t => t.status === 'complete' && t.grade).length);
          assert.ok(actual.correct >= actual.first);
          assert.equal(actual.attempts, trials.length);
          assert.equal(actual.setup, 0);
          const tools = trials.flatMap(t => t.tools);
          const usedTool = t => t.tools.some(op => op.ok && op.bytes &&
            (op.tool === 'search' || op.tool === 'read_file'));
          assert.equal(actual.noLookup, trials.filter(t => !t.reference?.correct && !usedTool(t)).length);
          assert.equal(actual.modelReads, trials.filter(usedTool).length);
          const attached = trials.flatMap(t => t.reference ? [t.reference] : []);
          if (arm === 'baseline') assert.equal(attached.length, 0);
          for (const ref of attached) assert.deepEqual(Object.keys(ref).sort(), ['bytes', 'correct']);
          assert.equal(actual.attached, attached.length);
          assert.equal(actual.sourceBytes, sum(attached, 'bytes'));
          assert.equal(actual.wrongSource, attached.filter(t => !t.correct).length);
          eligible &&= actual.wrongSource === 0;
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
          for (const k of ['attempts', 'calls', 'tools', 'input', 'output', 'cacheRead', 'cacheWrite',
            'first', 'correct', 'noLookup', 'edited', 'modelReads', 'attached', 'sourceBytes', 'wrongSource']) {
            assert.equal(sum(report.byRepeat.map(r => r[arm]), k), actual[k]);
          }
        }
      }
    }
    assert.equal(report.qualifies[agent], eligible);
  }
});
