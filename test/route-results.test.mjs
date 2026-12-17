import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol, source } from '../eval/agent/route/run.mjs';
import { verify } from '../eval/agent/route/report.mjs';

const study = await protocol();
const data = JSON.parse(await source('results.json'));
const { results, switchModel, qualifies } = verify(study, data);
const close = (value, expected) => expected === null ? assert.equal(value, null) :
  assert.ok(Number.isFinite(value) && Math.abs(value - expected) < 1e-12, value + ' vs ' + expected);

function checkArm(summary, agent, arm, repeat, ids, mode) {
  const blocks = data.blocks.filter(b => b.agent === agent && b.arm === arm && (!repeat || b.repeat === repeat));
  const rows = blocks.flatMap(b => b.trials.filter(t => ids.includes(t.id)));
  const passes = rows.filter(t => t.delivered).length;
  assert.equal(rows.length, repeat ? 6 : 18);
  assert.equal(summary.attempts, rows.length);
  assert.equal(summary.first, passes);
  assert.equal(summary.success, passes);
  // Integer cents per million tokens. Every six attempts pay 6/200 of that block's warmup.
  const price = t => 100 * t.input + 400 * t.output + (mode === 'cold' ? 100 : 10) * t.cacheRead +
    (mode === 'cold' ? 100 : 125) * t.cacheWrite + 1e8 * t.extraCost;
  const warmups = blocks.reduce((sum, b) => sum + price(b.setup), 0);
  const spent = rows.reduce((sum, t) => sum + price(t), 0);
  const total = 200 * spent + 6 * warmups;
  close(summary.variableCost, spent / 1e8);
  close(summary.setup, warmups / blocks.length / 1e8);
  close(summary.costPerSuccess, passes ? total / (200 * passes * 1e8) : null);
  return { passes, total };
}

function checkLimits(report, runs) {
  const status = runs.some(r => r.undefinedCost) ? 'undefined' :
    runs.some(r => r.declined) ? 'accuracy' : 'bounded';
  for (const [limit, fraction] of [[report.limit, 0.7], [report.stretch, 0.5]]) {
    assert.equal(limit.status, status);
    if (status === 'bounded') {
      const bounds = runs.map(r => fraction / r.ratio);
      close(limit.maxRateMultiplier, Math.min(...bounds));
      close(bounds[limit.limitingRepeat], limit.maxRateMultiplier);
    } else {
      assert.equal(limit.maxRateMultiplier, null);
      assert.equal(limit.limitingRepeat, null);
    }
  }
}

for (const agent of ['codex', 'claude']) {
  test(agent + ' comparisons charge all attempts and test both targets at each cache price', () => {
    let eligible = true;
    for (const mode of ['observed', 'cold']) for (const workload of study.plan.workloads) {
      const ids = study.items.filter(t => t.workload === workload).map(t => t.id);
      for (const [view, before, after] of [[results, 'small', 'compact'], [switchModel, 'original', 'small']]) {
        const report = view[mode][agent][workload];
        assert.equal(report.byRepeat.length, 3);
        const runs = [report, ...report.byRepeat].map((row, repeat) => {
          const a = checkArm(row.baseline, agent, before, repeat, ids, mode);
          const b = checkArm(row.optimized, agent, after, repeat, ids, mode);
          const undefinedCost = !a.passes || !b.passes;
          const declined = b.passes < a.passes;
          const ratio = undefinedCost ? null : (b.total * a.passes) / (a.total * b.passes);
          close(row.savings, undefinedCost ? null : 1 - ratio);
          const pass = !undefinedCost && !declined && ratio <= 0.7;
          if (repeat) assert.equal(row.meetsTarget, pass);
          return { undefinedCost, declined, ratio, pass };
        });
        const all = runs.every(r => r.pass);
        assert.equal(report.meetsTarget, all);
        assert.equal(report.inconclusive, runs.some(r => r.undefinedCost || r.pass !== runs[0].pass));
        if (view === switchModel) checkLimits(report, runs);
        else eligible &&= all;
      }
    }
    assert.equal(qualifies[agent], eligible);
  });
}
