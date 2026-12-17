import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol, source } from '../eval/agent/dispatch/run.mjs';
import { verify } from '../eval/agent/dispatch/interrupted.mjs';

const study = await protocol();
const ledger = JSON.parse(await source('results.json'));
const { results, qualifies, audit, rounds } = verify(study, ledger);
const passes = rows => rows.filter(t => t.delivered).length;
const close = (value, expected) => expected === null ? assert.equal(value, null) :
  assert.ok(Number.isFinite(value) && Math.abs(value - expected) < 1e-12, value + ' vs ' + expected);

for (const agent of ['codex', 'claude']) {
  test(agent + ' dispatch charges all attempts and checks selected requests separately', () => {
    const paired = agent === 'codex' ? [1] : [1, 2, 3];
    assert.deepEqual(rounds[agent], paired);
    const blocks = ledger.blocks.filter(b => b.agent === agent && paired.includes(b.repeat));
    const selected = new Map(blocks.filter(b => b.arm === 'compact' && b.repeat === 1)
      .flatMap(b => b.trials.filter(t => t.topic).map(t => [t.id, t.topic])));
    const wrong = study.items.filter(t => selected.has(t.id) && selected.get(t.id) !== t.workload).length;
    assert.equal(audit.wrong, wrong);
    let eligible = true;
    for (const mode of ['observed', 'cold']) for (const workload of study.plan.workloads) {
      const report = results[mode][agent][workload];
      const ids = study.items.filter(t => t.workload === workload).map(t => t.id);
      assert.equal(audit.selected[workload], ids.filter(id => selected.get(id) === workload).length);
      assert.deepEqual(report.byRepeat.map(b => b.repeat), paired);
      // Cents per million tokens. Each of the eight tasks pays 1/200 of its own block's warmup.
      const price = t => 100 * t.input + 400 * t.output + (mode === 'cold' ? 100 : 10) * t.cacheRead +
        (mode === 'cold' ? 100 : 125) * t.cacheWrite + 1e8 * t.extraCost;
      const runs = [report, ...report.byRepeat].map((row, index) => {
        const repeat = index ? row.repeat : 0;
        function cost(summary, arm) {
          const group = blocks.filter(b => b.arm === arm && (!repeat || b.repeat === repeat));
          const rows = group.flatMap(b => b.trials.filter(t => ids.includes(t.id)));
          const subset = rows.filter(t => selected.has(t.id));
          const warmups = group.reduce((sum, b) => sum + price(b.setup), 0);
          const spent = rows.reduce((sum, t) => sum + price(t), 0);
          const total = 200 * spent + 8 * warmups;
          const success = passes(rows);
          assert.equal(rows.length, repeat ? 8 : paired.length * 8);
          assert.equal(summary.attempts, rows.length);
          assert.equal(summary.first, success);
          assert.equal(summary.success, success);
          close(summary.variableCost, spent / 1e8);
          close(summary.setup, warmups / group.length / 1e8);
          close(summary.costPerSuccess, success ? total / (200 * success * 1e8) : null);
          return { total, success, hits: passes(subset), count: subset.length };
        }
        const a = cost(row.baseline, 'small'), b = cost(row.optimized, 'compact');
        const ratio = a.success && b.success ? b.total * a.success / (a.total * b.success) : null;
        const pass = ratio !== null && ratio <= 0.7 && b.success >= a.success;
        close(row.savings, ratio === null ? null : 1 - ratio);
        if (repeat) assert.equal(row.meetsTarget, pass);
        else {
          assert.equal(report.activated, b.count);
          assert.deepEqual(report.selected, { attempts: b.count, before: a.hits, after: b.hits });
        }
        return { ratio, pass, selectedPass: b.count > 0 && b.hits >= a.hits };
      });
      const all = paired.length === 3 && !wrong && runs.every(r => r.pass && r.selectedPass);
      assert.equal(report.meetsTarget, all);
      assert.equal(report.inconclusive, paired.length < 3 || runs.some(r => r.ratio === null || r.pass !== runs[0].pass));
      eligible &&= all;
    }
    assert.equal(qualifies[agent], eligible);
  });
}

test('dispatch rejects mismatched identities, altered selection, missing charges and private text', () => {
  for (const change of [
    b => { b.planSha256 = 'other'; },
    b => { b.modelDigest = 'other'; },
    b => { b.toolsHash = 'other'; },
    b => { b.setup.topic = 'code'; },
    b => { delete b.setup.input; },
    b => { b.trials[0].topic = b.trials[0].topic ? null : 'writing'; },
    b => { b.trials[0].stable = !b.trials[0].stable; },
    b => { b.trials[0].answer = 'private'; },
    b => { b.trials.pop(); },
    (_, votes) => { votes[0].pop(); },
  ]) {
    const copy = structuredClone(ledger);
    change(copy.blocks.find(b => b.arm === 'compact'), copy.reviews);
    assert.throws(() => verify(study, copy));
  }
});

test('all attempts and charges remain visible even outside complete pairs', () => {
  const rows = [
    ['codex', 'small', 83, 33, 143265, 300537, 14087, 15996],
    ['codex', 'compact', 73, 26, 120287, 241910, 8679, 16000],
    ['claude', 'small', 96, 41, 146077, 13841, 5033, 4761],
    ['claude', 'compact', 96, 41, 138472, 11369, 4957, 4761],
  ];
  for (const [agent, arm, attempted, success, fresh, reads, output, warmups] of rows) {
    const match = b => b.agent === agent && b.arm === arm;
    const blocks = ledger.blocks.filter(match);
    const trials = blocks.flatMap(b => b.trials);
    const setup = blocks.map(b => b.setup);
    const sum = (group, key) => group.reduce((n, t) => n + t[key], 0);
    assert.equal(trials.length + ledger.interrupted.filter(match).length, attempted);
    assert.equal(passes(trials), success);
    assert.equal(sum(trials, 'changed'), 0);
    assert.equal(sum(trials, 'input'), fresh);
    assert.equal(sum(trials, 'cacheRead'), reads);
    assert.equal(sum(trials, 'output'), output);
    assert.equal(sum(setup, 'cacheRead') + sum([...setup, ...trials], 'cacheWrite'), 0);
    assert.equal(sum(setup, 'input') + 4 * sum(setup, 'output'), warmups);
  }
  assert.equal(ledger.reviews.length, 63);
  assert.equal(ledger.reviews.filter(v => new Set(v).size === 1).length, 61);
  for (const [mode, expected] of [['observed', '4.8'], ['cold', '5.7']]) {
    const pooled = arm => Object.values(results[mode].claude)
      .reduce((cost, r) => cost + r[arm].costPerSuccess * r[arm].success, 0) / 41;
    assert.equal((100 * (1 - pooled('optimized') / pooled('baseline'))).toFixed(1), expected);
  }
});

test('both interrupted blocks and their matching controls remain in the public record', () => {
  assert.deepEqual(ledger.interrupted, [{ agent: 'codex', arm: 'compact', repeat: 2, completed: 8,
    id: 'dispatch-extraction-04', reason: 'client-exit-1', usage: null },
  { agent: 'codex', arm: 'small', repeat: 3, completed: 18,
    id: 'dispatch-code-07', reason: 'client-exit-1', usage: null }]);
  assert.equal(ledger.blocks.length, 12);
  assert.equal(ledger.blocks.flatMap(b => b.trials).length, 346);
  assert.equal(ledger.blocks[6].trials.length, 8);
  assert.equal(ledger.blocks[7].trials.length, 32);
  assert.equal(ledger.blocks[8].trials.length, 18);
  assert.equal(ledger.blocks[9].trials.length, 32);
  assert.equal(qualifies.codex, false);
  for (const change of [
    data => { data.interrupted[0].usage = 0; },
    data => { delete data.interrupted; },
    data => { data.blocks[6].trials.pop(); },
    data => { data.blocks[7].trials.pop(); },
    data => { data.blocks[8].trials.pop(); },
    data => { data.blocks[9].trials.pop(); },
    data => { data.blocks[6].trials[0].answer = 'private'; },
  ]) {
    const copy = structuredClone(ledger);
    change(copy);
    assert.throws(() => verify(study, copy));
  }
});
