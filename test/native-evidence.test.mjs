import assert from 'node:assert/strict';
import test from 'node:test';
import { taskAdvice } from '../profiles/task-hook.mjs';
import { verify } from '../eval/agent/guided/report.mjs';
import { decision } from '../eval/agent/native/audit.mjs';
import { published } from '../eval/agent/native/evidence.mjs';
import { protocol, source } from '../eval/agent/native/run.mjs';

const study = await protocol();
const { plan, items, blocks, selection } = study;
const tasks = new Map(items.map(t => [t.id, t]));
const topics = ['code', 'extraction', 'classification', 'writing'];
const rounds = [1, 2, 3, 4];
const prices = { observed: { input: 1, cacheRead: 0.1, cacheWrite: 1.25, output: 4 },
  cold: { input: 1, cacheRead: 1, cacheWrite: 1, output: 4 } };

test('native protocol pairs all 16 projects, rotates cold starts and balances agent and arm order', () => {
  assert.equal(study.planSha256, '94c754dca5ce5e5525e6513d2502e65e1ea43945e6f74d5a710956f6300a3249');
  assert.deepEqual([plan.repeats, plan.uses, plan.limit, plan.output, plan.temperature], [4, 200, 8, 2048, 0]);
  assert.deepEqual(plan.rates, prices.observed);
  assert.deepEqual([tasks.size, blocks.length], [16, 16]);
  for (const t of items) assert.equal(t.selected, taskAdvice(t.request)?.topic ?? null);
  for (const r of rounds) {
    const [a, b] = r % 2 ? ['codex', 'claude'] : ['claude', 'codex'];
    const batch = blocks.slice(4 * (r - 1), 4 * r);
    assert.deepEqual(batch.map(t => [t.agent, t.arm, t.repeat]),
      [[a, 'baseline', r], [a, 'optimized', r], [b, 'optimized', r], [b, 'baseline', r]]);
    for (const { schedule } of batch) {
      assert.deepEqual(schedule, batch[0].schedule);
      assert.deepEqual(new Set(schedule.map(t => t.id)), new Set(tasks.keys()));
      assert.equal(schedule.length, 16);
      schedule.forEach(({ id, request }, i) => {
        assert.equal(tasks.get(id).request, request);
        assert.equal(tasks.get(id).workload, topics[(r + i - 1) % 4]);
        assert.equal(Number(id.slice(-2)), rounds[(r + Math.floor(i / 4) - 1) % 4]);
      });
    }
  }
});

test('native audit checks both intent and source mode and can veto an otherwise successful comparison', async () => {
  const audit = JSON.parse(await source('../../../test/fixtures/native-intent.json'));
  assert.equal(new Set([...audit, ...items].map(t => t.request)).size, 112);
  const tally = {};
  for (const topic of [...topics, null]) {
    const choices = audit.filter(t => t.topic === topic).map(t => taskAdvice(t.request));
    const requests = choices.length;
    assert.equal(requests, topic ? 12 : 48);
    const unchanged = choices.filter(c => !c).length;
    const correctGuide = choices.filter((c, i) => c && c.topic === topic &&
      c.fromFile === (topic !== 'code' && i >= 6)).length;
    tally[topic ?? 'controls'] = { requests, correctGuide, unchanged, wrong: requests - unchanged - correctGuide };
  }
  const eligible = topics.every(t => tally[t].correctGuide >= 6) && Object.values(tally).every(t => !t.wrong);
  assert.deepEqual(selection, { tally, eligible });
  const all = { qualifies: { codex: true, claude: true } };
  const neither = { codex: false, claude: false };
  assert.deepEqual(decision({ ...study, selection: { eligible: false } }, all).qualifies, neither);
  const doc = items.find(t => t.source && t.selected);
  const wrongSource = decision({ items: [{ ...doc, inline: true }], selection: { eligible: true } }, all);
  assert.equal(wrongSource.sources, false);
  assert.deepEqual(wrongSource.qualifies, neither);
});

const close = (actual, expected) => expected === null ? assert.equal(actual, null) :
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10);
const count = (rows, field) => rows.filter(t => t[field]).length;
const unknown = rows => rows.filter(t => t.status === 'unmetered').length;
function totals(rows, rates) {
  const calls = rows.flatMap(t => t.calls);
  const sum = key => calls.reduce((n, c) => n + c[key], 0);
  const spend = Object.keys(rates).reduce((n, k) => n + sum(k) * rates[k], 0) / 1e6 + sum('extraCost');
  const tokens = Object.keys(rates).reduce((n, k) => n + sum(k), 0);
  return { attempts: rows.length, first: count(rows, 'pass'), unknown: unknown(rows), spend, tokens };
}

test('native public counters reconcile all 256 attempts, both prices, fallback costs and first passes', async () => {
  const data = JSON.parse(await source('evidence.json'));
  // The frozen validator checks every field, header, vote, lookup, edit and interrupted charge.
  const checked = verify(study, data);
  assert.equal(data.blocks.flatMap(b => b.trials).length, 256);
  const tainted = structuredClone(data);
  tainted.blocks[0].trials[0].answer = 'private';
  assert.throws(() => verify(study, tainted));
  const report = await published();
  assert.deepEqual(report.selection, selection);
  assert.equal(report.sources, items.every(t => !t.selected || taskAdvice(t.request).fromFile === !!t.source));
  for (const agent of ['codex', 'claude']) {
    const agentBlocks = data.blocks.filter(b => b.agent === agent);
    let qualifies = selection.eligible && report.sources;
    for (const [price, rates] of Object.entries(prices)) for (const topic of topics) {
      const group = report.results[price][agent][topic];
      assert.deepEqual(group.byRepeat.map(v => v.repeat), rounds);
      let meets = true;
      for (const row of [...group.byRepeat, group]) {
        const batch = agentBlocks.filter(b => row === group || b.repeat === row.repeat);
        for (const arm of ['baseline', 'optimized']) {
          const rows = batch.filter(b => b.arm === arm).flatMap(b => b.trials).filter(t => tasks.get(t.id).workload === topic);
          const total = row[arm];
          const { attempts, first, spend, unknown: missing } = totals(rows, rates);
          assert.equal(attempts, row === group ? 16 : 4);
          assert.deepEqual([total.attempts, total.first, total.success, total.unknownCalls], [attempts, first, first, missing]);
          assert.deepEqual([total.firstAccuracy, total.eventualAccuracy], [first / attempts, first / attempts]);
          assert.equal(total.setup, 0);
          close(total.variableCost, spend);
          for (const outcome of ['passed', 'failed']) {
            const chosen = rows.filter(t => (t.pass === true) === (outcome === 'passed'));
            for (const position of ['first', 'later']) {
              const slice = chosen.map(t => ({
                calls: position === 'first' ? t.calls.slice(0, 1) : t.calls.slice(1),
              }));
              close(total.spendByCall[outcome][position], totals(slice, rates).spend);
            }
          }
          close(total.projectedCost, missing ? null : spend * 200 / attempts);
          close(total.costPerSuccess, missing || !first ? null : spend / first);
          for (const key of ['selected', 'fallback']) {
            const subset = rows.filter(t => Boolean(tasks.get(t.id).selected) === (key === 'selected'));
            if (!subset.length) assert.equal(total[key], undefined);
            else {
              const expected = totals(subset, rates);
              close(total[key].spend, expected.spend);
              assert.deepEqual({ ...total[key], spend: expected.spend }, expected);
            }
          }
        }
        const { baseline: a, optimized: b } = row;
        const savings = a.costPerSuccess && b.costPerSuccess !== null ? 1 - b.costPerSuccess / a.costPerSuccess : null;
        close(row.savings, savings);
        const uncertain = batch.some(block => unknown(block.trials)) || !b.guided || b.wrong || savings === null;
        if (uncertain) assert.equal(row.inconclusive, true);
        const pass = !uncertain && savings >= 0.3 - 8 * Number.EPSILON &&
          b.inlinePassed >= a.inlinePassed && b.filePassed >= a.filePassed && b.first >= a.first;
        assert.equal(row.meetsTarget, pass && (row !== group || meets));
        meets &&= pass;
      }
      assert.equal(checked.results[price][agent][topic].meetsTarget, meets);
      qualifies &&= meets && !group.inconclusive;
    }
    assert.equal(report.qualifies[agent], qualifies);
  }
});
