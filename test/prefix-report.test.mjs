import assert from 'node:assert/strict';
import test from 'node:test';
import { atReadRate } from '../eval/agent/cache/pricing.mjs';
import { protocol } from '../eval/agent/prefix/run.mjs';
import { source } from '../eval/agent/prefix/probe.mjs';
import { compare, majority, passingPrices, price, reviewPanel, validate, verify } from '../eval/agent/prefix/report.mjs';

const study = await protocol();
const data = async () => JSON.parse(await source('results.json'));
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12);
const rates = study.plan.rates;
const demo = { ids: ['single'], repeats: 3, uses: 200, rates };
const plain = { input: 1000, cacheRead: 0, cacheWrite: 0, output: 50, extraCost: 0 };
const cached = { ...plain, input: 100, cacheRead: 900 };
const setups = [1, 2, 3].map(() => ({ baseline: 0.001, optimized: 0.001 }));
const pair = (repeat, arm, tokens) => ({ arm, id: 'single', repeat, first: true, success: true, ...tokens });
const attempts = [1, 2, 3].flatMap(k => [pair(k, 'baseline', plain), pair(k, 'optimized', cached)]);

test('one warmup per projection, each repeat charged individually and a costly setup can reverse a pass', () => {
  const x = compare(demo, attempts, setups);
  assert.equal(x.meetsTarget, true);
  const changed = structuredClone(setups);
  changed[1].optimized = 0.12;
  const r = compare(demo, attempts, changed);
  close(r.optimized.setup, (0.12 + 0.002) / 3);
  assert.ok(r.savings > 0.30);
  assert.deepEqual(r.byRepeat.map(t => t.optimized.setup), [0.001, 0.12, 0.001]);
  assert.deepEqual(r.byRepeat.map(t => t.meetsTarget), [true, false, true]);
  assert.equal(r.meetsTarget, false);
  assert.equal(r.inconclusive, true);
  assert.throws(() => compare({ ...demo, repeats: 1 }, attempts.slice(0, 2), setups.slice(0, 1)), /three repeats/);
  assert.throws(() => compare(demo, attempts.slice(1), setups), /Missing planned trials/);
});

test('fresh-input savings cannot hide flat cache reads or zero correct tasks', () => {
  const flat = structuredClone(attempts);
  flat[1].cacheRead = 0;
  const r = compare(demo, flat, setups);
  assert.equal(r.cacheImproved, false);
  assert.equal(r.meetsTarget, false);
  assert.equal(passingPrices(r), null);
  const failed = structuredClone(attempts);
  failed[3].success = failed[3].first = false;
  const zero = compare(demo, failed, setups);
  assert.equal(zero.byRepeat[1].optimized.costPerSuccess, null);
  assert.equal(zero.byRepeat[1].savings, null);
  assert.equal(zero.meetsTarget, false);
  assert.equal(zero.inconclusive, true);
  assert.equal(passingPrices(zero), null);
});

test('price ranges include only passing whole percentages and cannot offset an accuracy loss', () => {
  const r = compare(demo, attempts, setups);
  assert.deepEqual(passingPrices(r), { min: 0, max: 59 });
  r.byRepeat[0].optimized.first = 0;
  assert.equal(passingPrices(r), null);
});

test('writing votes use a separate majority for every criterion and forbid content edits', () => {
  const item = { request: 'Draft a note.', answer: 'Hello', checks: '' };
  const panel = ['0111', '1011', '1101'].map(checks => [{ ...item, checks }]);
  assert.equal(reviewPanel([item], panel)[0].checks, '1111');
  assert.equal(majority(['0001', '1101', '1111']), '1101');
  assert.throws(() => majority(['1111', '1111']), /three sets/);
  panel[2][0].answer = 'Edited';
  assert.throws(() => reviewPanel([item], panel), /Only the checks/);
});

test('verified price slider and repeat cards reconcile with the measured tasks and all twelve warmups', async () => {
  const published = await data();
  const { both, raw, combined } = verify(study, published);
  assert.equal(published.blocks.flatMap(b => b.trials).length, 240);
  for (const agent of ['codex', 'claude']) {
    for (const key of study.plan.workloads) {
      for (const view of [both, raw, combined]) {
        const observed = view.observed[agent][key];
        const { prices } = observed;
        assert.deepEqual(prices, view.cold[agent][key].prices);
        for (let pct = 0; pct <= 100; pct++) {
          const cost = row => (row.setup * row.attempts / 200 +
            (row.input + row.cacheRead * pct / 100 + row.output * 4) / 1e6) / row.success;
          const qualifies = [observed, ...observed.byRepeat].every(({ baseline: a, optimized: b }) =>
            a.success > 0 && b.success > 0 && b.first >= a.first && b.input < a.input &&
            b.cacheRead > a.cacheRead && cost(b) <= 0.7 * cost(a) + 1e-14);
          assert.equal(Boolean(prices && pct >= prices.min && pct <= prices.max), qualifies);
        }
        for (const [mode, rate] of [['observed', 0.1], ['cold', 1]]) {
          const result = view[mode][agent][key];
          const priced = atReadRate(view.observed[agent][key], rate);
          assert.equal(result.meetsTarget, result.cacheImproved && priced.meets);
          assert.equal(result.gained - result.lost, result.optimized.first - result.baseline.first);
          for (const arm of ['baseline', 'optimized']) {
            const blocks = published.blocks.filter(b => b.agent === agent && b.arm === arm);
            const r = result[arm];
            const projectedSetup = blocks.reduce((sum, b) => sum + price(b.setup, result.rates) / 3, 0);
            close(r.setup, projectedSetup);
            assert.equal(r.attempts, 15);
            assert.equal(r.first, r.success);
            const ids = study.items.filter(item => item.workload === key).map(t => t.id);
            for (const [i, b] of blocks.entries()) {
              const one = result.byRepeat[i][arm];
              close(one.setup, price(b.setup, result.rates));
              close(one.variableCost, b.trials.filter(t => ids.includes(t.id)).reduce((sum, t) =>
                sum + (t.input + t.cacheRead * rate + t.output * 4) / 1e6, 0));
            }
            const repriced = arm === 'baseline' ? priced.original : priced.stable;
            if (!r.success) assert.equal(repriced, null);
            else close(repriced, r.costPerSuccess);
            assert.deepEqual(r, (view === raw || (view === combined && arm === 'baseline')
              ? raw : both)[mode][agent][key][arm]);
          }
        }
      }
      if (key !== 'extraction') assert.deepEqual(both.observed[agent][key], raw.observed[agent][key]);
    }
  }
});

test('reject missing work, unexpected fields, changed toggles, unverified votes and metering errors', async () => {
  const original = await data();
  for (const corrupt of [
    d => d.blocks.pop(),
    d => d.blocks[2].trials.pop(),
    d => d.blocks.reverse(),
    d => d.blocks[2].attribution = true,
    d => d.blocks[0].setup.cacheRead = 1,
    d => d.blocks[0].trials[0].output = 0,
    d => d.blocks[0].trials[0].answer = 'private',
    d => d.blocks[0].trials[0].changed = true,
    d => d.reviews[0].pop(),
    d => d.blocks[0].trials.find(t => t.checks).review = -1,
    d => d.blocks[0].trials[0].first = !d.blocks[0].trials[0].first,
  ]) {
    const bad = structuredClone(original);
    corrupt(bad);
    assert.throws(() => validate(study, bad), corrupt.toString());
  }
});
