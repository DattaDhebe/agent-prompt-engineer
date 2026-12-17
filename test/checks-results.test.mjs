import test from 'node:test';
import assert from 'node:assert/strict';
import { protocol, source } from '../eval/agent/checks/run.mjs';
import { verify } from '../eval/agent/checks/interrupted.mjs';
import { reprice } from '../eval/agent/common/prices.mjs';
import { verifiedChecks } from '../scripts/export-agent-results.mjs';

const study = await protocol();
const data = JSON.parse(await source('results.json'));
const { results, qualifies, rounds } = verify(study, data);
const same = (left, right) => assert.ok(Math.abs(left - right) < 1e-12);

test('the calculator uses the task check warmups and measured outcomes at both prices', async () => {
  const { warmups, results: exported } = await verifiedChecks();
  assert.deepEqual(exported, results);
  for (const block of data.blocks) {
    const index = rounds[block.agent].indexOf(block.repeat);
    if (index !== -1) assert.deepEqual(warmups[block.agent][block.arm][index], block.setup);
  }
  for (const [agent, tasks] of Object.entries(results.observed)) {
    for (const [id, task] of Object.entries(tasks)) {
      for (const [view, cacheRead] of [['observed', 0.1], ['cold', 1]]) {
        const report = results[view][agent][id];
        const scenario = reprice(task, warmups[agent], { input: 1, cacheRead, output: 4 });
        assert.equal(scenario.meets && !report.interruption, report.meetsTarget);
        for (const [index, run] of [report, ...report.byRepeat].entries()) {
          for (const arm of ['baseline', 'optimized']) {
            const actual = scenario.runs[index][arm];
            const expected = run[arm].costPerSuccess;
            if (expected === null) assert.equal(actual, null);
            else same(actual, expected);
          }
        }
      }
    }
  }
});

test('task checks preserve the interruption, grade 275 replies and use only complete pairs', () => {
  assert.equal(data.blocks.length, 12);
  assert.equal(data.blocks.flatMap(b => b.trials).length, 275);
  assert.deepEqual(rounds, { codex: [1, 2, 3], claude: [2, 3] });
  assert.equal(data.blocks[3].trials.length, 11);
  assert.equal(data.interrupted.length, 1);
  assert.equal(data.interrupted[0].usage, null);
  assert.equal(data.interrupted[0].id, study.blocks[3].schedule[12].id);
  assert.equal(qualifies.claude, false);
  for (const [agent, ok] of Object.entries(qualifies)) {
    const n = rounds[agent].length;
    let pass = n === study.plan.repeats;
    for (const [mode, rate] of [['observed', 0.1], ['cold', 1]]) {
      const cost = row => (row.input + row.cacheRead * rate + 4 * row.output + row.cacheWrite * 1.25) / 1e6 + row.extraCost;
      for (const task of study.plan.workloads) {
        const report = results[mode][agent][task];
        const ids = study.items.filter(t => t.workload === task).map(t => t.id);
        assert.equal(report.activated, n * 6);
        assert.equal(report.byRepeat.length, n);
        assert.equal(report.optimized.first - report.baseline.first, report.gained - report.lost);
        let workloadPass = true;
        for (const [repeat, r] of [report, ...report.byRepeat].entries()) {
          for (const arm of ['baseline', 'optimized']) {
            const blocks = data.blocks.filter(b => b.agent === agent && b.arm === arm &&
              rounds[agent].includes(b.repeat) && (!repeat || rounds[agent][repeat - 1] === b.repeat));
            assert.equal(blocks.length, repeat ? 1 : n);
            assert.ok(blocks.every(b => b.setup.cacheRead === 0 && b.compact === (arm === 'optimized')));
            const rows = blocks.flatMap(b => b.trials).filter(t => ids.includes(t.id));
            const passes = rows.filter(t => t.delivered).length;
            const setup = blocks.reduce((sum, b) => sum + cost(b.setup), 0) / blocks.length;
            const spend = rows.reduce((sum, t) => sum + cost(t), 0);
            assert.equal(rows.length, repeat ? 6 : n * 6);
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
        if (n < 3) assert.ok(report.interruption && report.inconclusive);
        assert.equal(report.meetsTarget, n === 3 && workloadPass);
        pass &&= workloadPass;
      }
    }
    assert.equal(ok, pass);
  }
});

test('each extra reminder agrees with the frozen selector and each split reconciles', () => {
  for (const [agent, tasks] of Object.entries(results.observed)) {
    for (const [id, task] of Object.entries(tasks)) {
      assert.equal(task.reminder.attempts, study.audit.counts[id] * rounds[agent].length);
      assert.equal(task.reminder.attempts + task.noReminder.attempts, task.baseline.attempts);
      for (const [field, arm] of [['before', 'baseline'], ['after', 'optimized']]) {
        const rows = data.blocks.filter(b => b.agent === agent && b.arm === arm && rounds[agent].includes(b.repeat))
          .flatMap(b => b.trials).filter(t => t.id.startsWith('checks-' + id + '-'));
        for (const t of rows) assert.equal(t.check, arm === 'optimized' ? study.choices[t.id] : null);
        assert.equal(task.reminder[field], rows.filter(t => study.choices[t.id] && t.delivered).length);
        assert.equal(task.noReminder[field], rows.filter(t => !study.choices[t.id] && t.delivered).length);
        assert.equal(task.reminder[field] + task.noReminder[field], task[arm].first);
      }
    }
  }
});

test('the task check evidence contains only planned measurements and independent writing votes', () => {
  const votes = data.reviews;
  const rows = data.blocks.flatMap(b => b.trials).filter(t => t.review !== undefined);
  assert.equal(rows.length, 68);
  assert.equal(new Set(rows.map(t => t.review)).size, votes.length);
  for (const row of rows) {
    const review = votes[row.review];
    assert.equal(review.length, 3);
    const grades = [0, 1, 2, 3].map(i => review.filter(vote => vote[i] === '1').length > 1);
    assert.equal(row.delivered, grades.every(Boolean));
  }
  for (const change of [
    d => { d.prompt = 'private'; },
    d => { d.interrupted[0].usage = 0; },
    d => { d.interrupted[0].id = 'checks-code-01'; },
    d => { d.interrupted[0].prompt = 'private'; },
    d => { delete d.interrupted; },
    d => d.blocks[3].trials.pop(),
    d => { d.blocks[3].trials[0].answer = 'private'; },
    d => { d.blocks[0].setup.source = 'private'; },
    d => { d.blocks[1].trials[0].answer = 'private'; },
    d => { d.blocks[1].compact = !d.blocks[1].compact; },
    d => { d.blocks[1].fixedPath = !d.blocks[1].fixedPath; },
    d => { d.blocks[0].trials[0].check = 'extraction'; },
    d => { delete d.blocks[1].trials[0].check; },
    d => { d.blocks.flatMap(b => b.trials).find(t => t.check).check = null; },
    d => d.blocks.pop(),
    d => d.blocks[2].trials.reverse(),
    d => { d.blocks[3].toolsHash = 'changed'; },
    d => { d.blocks[1].setup.cacheRead = 5; },
    d => { d.blocks[0].trials[0].input = -1; },
    d => { d.blocks[1].trials[0].first = !d.blocks[1].trials[0].success; },
    d => { d.blocks.flatMap(b => b.trials).find(t => t.id.startsWith('checks-code')).changed = true; },
    d => { d.reviews[0][1] = 'private'; },
    d => d.reviews.push(['1111', '1111', '1111']),
  ]) {
    const altered = structuredClone(data);
    change(altered);
    assert.throws(() => verify(study, altered));
  }
});
