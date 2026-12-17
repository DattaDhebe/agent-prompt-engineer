import assert from 'node:assert/strict';
import test from 'node:test';
import { paired } from '../eval/agent/brief/breakdown.mjs';
import { protocol, source } from '../eval/agent/brief/run.mjs';
import { verify } from '../eval/agent/brief/report.mjs';

const study = await protocol();
const data = JSON.parse(await source('results.json'));
const { results, intent, byRole } = paired(study, data);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12);

test('all 384 calls reconcile with both cache prices, including failed and unchanged tasks', () => {
  assert.equal(data.blocks.flatMap(b => b.trials).length, 384);
  const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key]), 0);
  for (const [mode, read] of [['observed', 0.1], ['cold', 1]]) {
    for (const [agent, groups] of Object.entries(results[mode])) {
      for (const [workload, r] of Object.entries(groups)) {
        const ids = study.items.filter(t => t.workload === workload).map(t => t.id);
        const check = intent[workload];
        assert.equal(r.activated, 3 * check.selected);
        assert.ok(r.activated > 0 && r.activated < 24);
        const buckets = Object.values(byRole[agent][workload]);
        assert.equal(sum(buckets, 'attempts'), 24);
        assert.equal(sum(buckets, 'before'), r.baseline.first);
        assert.equal(sum(buckets, 'after'), r.optimized.first);
        assert.equal(sum(buckets, 'gained'), r.gained);
        assert.equal(sum(buckets, 'lost'), r.lost);
        const spend = row => (row.input + row.cacheRead * read + row.output * 4) / 1e6 + row.extraCost;
        const passes = [];
        for (const [idx, trial] of [r, ...r.byRepeat].entries()) {
          const costs = {};
          for (const arm of ['baseline', 'optimized']) {
            const b = data.blocks.filter(t => t.agent === agent && t.arm === arm && (!idx || t.repeat === idx));
            const rows = b.flatMap(t => t.trials).filter(t => ids.includes(t.id));
            const count = sum(rows, 'delivered');
            const cost = rows.reduce((s, t) => s + spend(t), 0);
            const warm = b.reduce((s, t) => s + spend(t.setup), 0) / b.length;
            const report = trial[arm];
            assert.equal(rows.length, idx ? 8 : 24);
            assert.equal(report.attempts, rows.length);
            assert.equal(report.first, count);
            assert.equal(report.success, count);
            assert.equal(sum(rows, 'cacheWrite'), 0);
            close(report.setup, warm);
            close(report.variableCost, cost);
            close(report.projectedCost, 200 * cost / rows.length + warm);
            costs[arm] = count ? (cost + warm * rows.length / 200) / count : null;
            if (!count) assert.equal(report.costPerSuccess, null);
            else close(report.costPerSuccess, costs[arm]);
          }
          if (costs.baseline === null || costs.optimized === null) assert.equal(trial.savings, null);
          else close(trial.savings, 1 - costs.optimized / costs.baseline);
          const pass = costs.baseline !== null && costs.optimized !== null && trial.optimized.first >= trial.baseline.first &&
            costs.optimized <= 0.7 * costs.baseline + 1e-14;
          if (idx) assert.equal(trial.meetsTarget, pass);
          passes.push(pass);
        }
        assert.equal(r.meetsTarget, passes.every(Boolean) && !check.falseSelections && !check.wrong);
        if (workload === 'extraction') assert.equal(r.meetsTarget, false);
      }
    }
  }
});

test('blind writing scores agree with the majority on every criterion', () => {
  const rows = data.blocks.flatMap(b => b.trials).filter(r => 'review' in r);
  assert.equal(rows.length, 96);
  for (const t of rows) {
    const votes = data.reviews[t.review];
    assert.equal(votes.length, 3);
    const pass = [0, 1, 2, 3].every(i => votes.filter(v => v[i] === '1').length >= 2);
    assert.equal(t.delivered, pass);
  }
});

test('published compact role data rejects changed identities, prompts, usage and grades', () => {
  for (const change of [
    d => d.blocks.pop(),
    d => d.blocks[0].trials.reverse(),
    d => d.blocks[1].trials.pop(),
    d => { d.blocks[0].trials[0].topic = 'code'; },
    d => { d.blocks[1].trials.find(t => t.topic).topic = null; },
    d => { d.blocks[2].trials[2].answer = 'private'; },
    d => { d.blocks[0].setup.request = 'private'; },
    d => { d.blocks[2].planSha256 = 'unexpected'; },
    d => { d.blocks[0].toolsHash = 'different'; },
    d => { d.blocks[2].setup.cacheRead = 1; },
    d => { d.blocks[1].trials[1].extraCost = -1; },
    d => { d.blocks[1].trials[0].changed = true; },
    d => { d.blocks[0].trials.find(t => 'checks' in t).review = -1; },
    d => { d.reviews[0][1] = 'private'; },
  ]) {
    const bad = structuredClone(data);
    change(bad);
    assert.throws(() => verify(study, bad));
  }
});
