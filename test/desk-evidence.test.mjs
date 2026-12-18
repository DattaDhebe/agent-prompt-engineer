import assert from 'node:assert/strict';
import test from 'node:test';
import { published } from '../eval/agent/desk/evidence.mjs';
import { protocol, source } from '../eval/agent/desk/run.mjs';

test('short role estimates match all 288 sessions including retries, project reads and checks', async () => {
  const { plan, items } = await protocol();
  const { blocks } = JSON.parse(await source('evidence.json'));
  const report = await published();
  const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
  assert.equal(blocks.flatMap(b => b.trials).length, 288);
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
          for (const group of ['inline', 'file']) {
            const k = group + 'Passed';
            const loss = Math.max(0, r.baseline[k] - r.optimized[k]);
            assert.equal(r.losses[group], loss);
            if (loss) {
              assert.equal(r.meetsTarget, false);
              assert.equal(report.meetsTarget, false);
              eligible = false;
            }
          }
          if (r.meetsTarget) {
            assert.ok(r.savings >= 0.3);
            assert.ok(r.optimized.first >= r.baseline.first);
          }
        }
        for (const arm of ['baseline', 'optimized']) {
          const trials = blocks.filter(b => b.agent === agent && b.arm === arm)
            .flatMap(b => b.trials.filter(t => ids.includes(t.id)));
          const actual = report[arm];
          assert.equal(trials.length, 18);
          assert.equal(actual.first, trials.filter(t => t.pass).length);
          assert.equal(actual.success, actual.first);
          assert.equal(actual.attempts, trials.length);
          assert.equal(actual.setup, 0);
          const finished = trials.filter(t => t.status !== 'unmetered');
          const unknown = trials.length - finished.length;
          assert.equal(actual.unknownCalls, unknown);
          assert.equal(actual.statuses.unmetered, unknown);
          if (unknown) {
            assert.equal(actual.variableCostIsMinimum, true);
            assert.equal(report.savings, null);
            assert.equal(report.meetsTarget, false);
            assert.equal(report.inconclusive, true);
          }
          const tools = finished.flatMap(t => t.tools);
          const usedTool = t => t.tools.some(op => op.ok && op.bytes &&
            (op.tool === 'search' || op.tool === 'read_file'));
          const inside = new Set(items.filter(t => t.inline).map(t => t.id));
          const inline = trials.filter(t => inside.has(t.id));
          const project = trials.filter(t => !inside.has(t.id));
          assert.equal(actual.inline, inline.length);
          assert.equal(actual.inline, workload === 'code' ? 0 : 12);
          assert.equal(actual.fileTasks, project.length);
          assert.equal(actual.inlinePassed, inline.filter(t => t.pass).length);
          assert.equal(actual.filePassed, project.filter(t => t.pass).length);
          assert.equal(actual.first, actual.inlinePassed + actual.filePassed);
          assert.equal(actual.noLookup, workload === 'code' ? 0 : project.filter(t => t.tools && !usedTool(t)).length);
          assert.equal(actual.modelReads, finished.filter(usedTool).length);
          assert.equal(actual.checked, finished.filter(t => t.tools.some(op => op.tool === 'check')).length);
          if (workload !== 'code') assert.ok(project.every(t => !t.pass || usedTool(t)));
          assert.equal(actual.edited, finished.filter(t => t.tools.some(op => op.tool === 'write_file' && op.ok)).length);
          if (workload !== 'code') assert.equal(actual.edited, 0);
          assert.ok(actual.first <= (workload === 'code' ? actual.edited : actual.attempts - actual.noLookup));
          assert.equal(actual.tools, tools.length);
          assert.equal(actual.bytes, sum(tools, 'bytes'));
          assert.equal(actual.toolFailures, tools.filter(t => !t.ok).length);
          assert.equal(Object.values(actual.statuses).reduce((a, b) => a + b, 0), trials.length);
          const calls = trials.flatMap(t => t.calls);
          assert.equal(actual.calls, calls.length);
          const first = trials.map(t => t.calls[0]);
          assert.equal(actual.initialInput, sum(first, 'input') + sum(first, 'cacheRead') + sum(first, 'cacheWrite'));
          const cached = band === 'cold' ? 1 : 0.1;
          const write = band === 'cold' ? 1 : 1.25;
          const total = (sum(calls, 'input') + sum(calls, 'cacheRead') * cached +
            sum(calls, 'cacheWrite') * write + sum(calls, 'output') * 4) / 1e6;
          assert.ok(Math.abs(actual.variableCost - total) < 1e-10);
          if (actual.success && !unknown) assert.ok(Math.abs(actual.costPerSuccess - total / actual.success) < 1e-10);
          else assert.equal(actual.costPerSuccess, null);
          for (const k of ['attempts', 'calls', 'unknownCalls', 'initialInput', 'tools', 'input', 'output', 'cacheRead', 'cacheWrite',
            'first', 'noLookup', 'edited', 'checked', 'modelReads', 'inline', 'inlinePassed', 'fileTasks', 'filePassed']) {
            assert.equal(sum(report.byRepeat.map(r => r[arm]), k), actual[k]);
          }
        }
      }
    }
    assert.equal(report.qualifies[agent], eligible);
  }
});
test('the interrupted Claude baseline stays separate from the 288 paired sessions', async () => {
  const { blocks, pending } = JSON.parse(await source('partial.json'));
  const { partial, results, qualifies, interrupted, interruptedPrefix } = await published();
  assert.deepEqual(interrupted, { agent: 'claude', arm: 'baseline', repeat: 1 });
  assert.equal(qualifies.claude, false);
  assert.equal(interruptedPrefix.calls, 38);
  assert.equal(interruptedPrefix.attempts, 15);
  assert.equal(interruptedPrefix.unknownCalls, 1);
  assert.ok(Math.abs(interruptedPrefix.knownCost - 0.044074) < 1e-10);
  assert.ok(Math.abs(interruptedPrefix.knownFullCost - 0.071857) < 1e-10);
  assert.equal(partial.attempts, 20);
  assert.equal(partial.first, blocks[0].trials.filter(r => r.pass).length);
  assert.equal(pending.calls.length, 2);
  assert.equal(partial.calls, 37);
  assert.equal(partial.unknownCalls, 1);
  assert.equal(partial.incomplete, 1);
  assert.ok(Math.abs(partial.knownCost - 0.0634164) < 1e-10);
  assert.ok(Math.abs(partial.knownFullCost - 0.09573) < 1e-10);
  for (const reports of Object.values(results)) {
    for (const group of Object.values(reports.claude)) {
      assert.equal(group.byRepeat[1].inconclusive, true);
      assert.equal(group.byRepeat[1].meetsTarget, false);
      for (const row of [group, group.byRepeat[0]]) {
        assert.equal(row.meetsTarget, false);
        assert.equal(row.inconclusive, true);
        assert.ok(row.reasons.some(reason => reason.includes('replacement block')));
      }
    }
  }
});
