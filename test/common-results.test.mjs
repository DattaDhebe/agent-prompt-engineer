import test from 'node:test';
import assert from 'node:assert/strict';
import { protocol, source } from '../eval/agent/common/run.mjs';
import { verify } from '../eval/agent/common/report.mjs';
import { comparison, reprice } from '../eval/agent/common/prices.mjs';

const study = await protocol();
const data = JSON.parse(await source('results.json'));
const { results, qualifies } = verify(study, data);
const same = (left, right) => assert.ok(Math.abs(left - right) < 1e-12);

test('custom pricing matches both price views, including zero successes and warmups', async () => {
  const { warmups } = await comparison();
  for (const [agent, tasks] of Object.entries(results.observed)) {
    for (const [key, task] of Object.entries(tasks)) {
      for (const [mode, cacheRead] of [['observed', 0.1], ['cold', 1]]) {
        const expected = results[mode][agent][key];
        const scenario = reprice(task, warmups[agent], { input: 1, output: 4, cacheRead });
        assert.equal(scenario.meets, expected.meetsTarget);
        const rounds = [expected, ...expected.byRepeat];
        for (const [i, result] of scenario.runs.entries()) {
          for (const arm of ['baseline', 'optimized']) {
            const cost = rounds[i][arm].costPerSuccess;
            if (cost === null) assert.equal(result[arm], null);
            else same(cost, result[arm]);
          }
        }
      }
      const freeReads = reprice(task, warmups[agent], { input: 3, cacheRead: 0, output: 12 });
      for (const arm of ['baseline', 'optimized']) {
        if (!task[arm].success) continue;
        const row = task[arm];
        const setup = warmups[agent][arm].reduce((n, r) => n + 3 * r.input + 12 * r.output, 0) / 3;
        same(freeReads.runs[0][arm], (3 * row.input + 12 * row.output + setup * row.attempts / 200) / 1e6 / row.success);
      }
      for (const change of [{ input: null }, { input: 0 }, { cacheRead: NaN }, { cacheRead: -1 },
        { output: undefined }, { output: Infinity }, { output: 1e7 }]) {
        assert.equal(reprice(task, warmups[agent], { input: 1, cacheRead: 1, output: 1, ...change }), null);
      }
    }
  }
});

test('288 paired attempts and 12 cold warmups account for all spending and first passes', () => {
  assert.equal(data.blocks.length, 12);
  assert.equal(data.blocks.flatMap(b => b.trials).length, 288);
  for (const [agent, ok] of Object.entries(qualifies)) {
    let pass = true;
    for (const [mode, rate] of [['observed', 0.1], ['cold', 1]]) {
      const cost = row => (row.input + row.cacheRead * rate + 4 * row.output + row.cacheWrite * 1.25) / 1e6 + row.extraCost;
      for (const task of study.plan.workloads) {
        const report = results[mode][agent][task];
        const ids = study.items.filter(t => t.workload === task).map(t => t.id);
        assert.equal(report.activated, 18);
        assert.equal(report.byRepeat.length, 3);
        assert.equal(report.optimized.first - report.baseline.first, report.gained - report.lost);
        let workloadPass = true;
        for (const [repeat, r] of [report, ...report.byRepeat].entries()) {
          for (const arm of ['baseline', 'optimized']) {
            const blocks = data.blocks.filter(b => b.agent === agent && b.arm === arm && (!repeat || repeat === b.repeat));
            assert.equal(blocks.length, repeat ? 1 : 3);
            assert.ok(blocks.every(b => b.setup.cacheRead === 0 && b.compact === (arm === 'optimized')));
            const rows = blocks.flatMap(b => b.trials).filter(t => ids.includes(t.id));
            const passes = rows.filter(t => t.delivered).length;
            const setup = blocks.reduce((sum, b) => sum + cost(b.setup), 0) / blocks.length;
            const spend = rows.reduce((sum, t) => sum + cost(t), 0);
            assert.equal(rows.length, repeat ? 6 : 18);
            assert.equal(r[arm].attempts, rows.length);
            assert.equal(r[arm].first, passes);
            assert.equal(r[arm].success, passes);
            for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost']) {
              assert.equal(r[arm][key], rows.reduce((sum, row) => sum + row[key], 0));
            }
            same(r[arm].variableCost, spend);
            same(r[arm].setup, setup);
            if (passes) same(r[arm].costPerSuccess, (spend + setup * rows.length / 200) / passes);
            else assert.equal(r[arm].costPerSuccess, null);
          }
          if (r.baseline.success && r.optimized.success) {
            same(r.savings, 1 - r.optimized.costPerSuccess / r.baseline.costPerSuccess);
          } else assert.equal(r.savings, null);
          const meets = r.savings !== null && r.savings >= 0.30 && r.optimized.first >= r.baseline.first;
          if (repeat) assert.equal(r.meetsTarget, meets);
          workloadPass &&= meets;
        }
        assert.equal(report.meetsTarget, workloadPass);
        pass &&= workloadPass;
      }
    }
    assert.equal(ok, pass);
  }
});

test('the public evidence contains only planned measurements and independent writing votes', () => {
  const votes = data.reviews;
  const rows = data.blocks.flatMap(b => b.trials).filter(t => t.review !== undefined);
  assert.equal(rows.length, 72);
  assert.equal(new Set(rows.map(t => t.review)).size, votes.length);
  for (const row of rows) {
    const review = votes[row.review];
    assert.equal(review.length, 3);
    const grades = [0, 1, 2, 3].map(i => review.filter(vote => vote[i] === '1').length > 1);
    assert.equal(row.delivered, grades.every(Boolean));
  }
  for (const change of [
    d => { d.prompt = 'private'; },
    d => { d.blocks[0].setup.source = 'private'; },
    d => { d.blocks[1].trials[0].answer = 'private'; },
    d => { d.blocks[1].compact = false; },
    d => d.blocks.pop(),
    d => d.blocks[2].trials.reverse(),
    d => { d.blocks[3].toolsHash = 'changed'; },
    d => { d.blocks[1].setup.cacheRead = 5; },
    d => { d.blocks[0].trials[0].input = -1; },
    d => { d.blocks[1].trials[0].first = !d.blocks[1].trials[0].success; },
    d => { d.blocks[1].trials[0].changed = true; },
    d => { d.reviews[0][1] = 'private'; },
    d => d.reviews.push(['1111', '1111', '1111']),
  ]) {
    const altered = structuredClone(data);
    change(altered);
    assert.throws(() => verify(study, altered));
  }
});
