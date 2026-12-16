import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseUses, projectUsage } from '../eval/budget.mjs';

const record = name => JSON.parse(readFileSync(new URL('../eval/' + name + '-results.json', import.meta.url)));
const tokens = (input, output) => ({ input, output, total: input + output });

test('uses must be an explicit positive whole number with at most 12 digits', () => {
  assert.equal(parseUses('1'), 1);
  assert.equal(parseUses('999999999999'), 999999999999);
  for (const value of [undefined, null, 2, '', '0', '000', '-4', '2.1', '1e3', ' 1', '1000000000000']) {
    assert.throws(() => parseUses(value), /--uses/);
  }
});

test('recorded ticket batches recover setup after 101 uses, without model calls or assumed rates', () => {
  const report = record('triage-revised');
  const project = uses => projectUsage(report, report.cases.length, uses);
  const small = project(100);
  assert.equal(small.netTokens, -16);
  assert.equal(small.netCost, null);
  assert.match(small.reasons[0], /token savings/);
  assert.deepEqual(project(101), { uses: 101, netTokens: 21, netCost: null, reasons: [] });
  assert.equal(project(200).netTokens, 3684);
});

test('CI replay can recover tokens before it recovers the cost of the original rewrite', () => {
  const report = record('replay');
  const setup = record('logs').setup;
  const project = uses => projectUsage({ ...report, setup, rates: { input: 1, output: 4 } }, report.cases.length, uses);
  assert.equal(project(180).netTokens, 253);
  assert.equal(project(180).netCost, -0.000011);
  assert.equal(project(180).reasons.length, 1);
  assert.match(project(180).reasons[0], /cost savings/);
  assert.equal(project(181).netCost, 0.000001);
  assert.deepEqual(project(200), { uses: 200, netTokens: 493, netCost: 0.000229, reasons: [] });
});

test('rate and token ties do not pass, including decimal prices and fractional batch averages', () => {
  const totals = { baseline: tokens(10, 2), guided: tokens(7, 3) };
  const setup = tokens(1, 0);
  for (const rates of [{ input: 0.1, output: 0.2 }, { input: 1e-7, output: 2e-7 }]) {
    const atCost = projectUsage({ totals, setup, rates }, 3, 3);
    assert.equal(atCost.netTokens, 1);
    assert.equal(atCost.netCost, 0);
    assert.equal(atCost.reasons.length, 1);
    assert.match(atCost.reasons[0], /cost savings/);
    assert.equal(projectUsage({ totals, setup, rates }, 3, 4).netTokens, 5 / 3);
  }
  const tie = projectUsage({ totals, setup, rates: { input: 1, output: 1 } }, 2, 1);
  assert.equal(tie.netTokens, 0);
  assert.equal(tie.netCost, 0);
  assert.equal(tie.reasons.length, 2);
});

test('invalid counts, volumes and prices fail instead of returning an optimistic decision', () => {
  const report = record('reviews');
  for (const n of [0, -1, '1', NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => projectUsage(report, n, 1), /sample count/);
    assert.throws(() => projectUsage(report, 1, n), /--uses/);
  }
  for (const setup of [tokens(0, -1), tokens(1, 1.2), { ...tokens(1, 2), total: 4 }]) {
    assert.throws(() => projectUsage({ ...report, setup }, 1, 1), /token counts/);
  }
  for (const rates of [{ input: 0, output: 0 }, { input: -1, output: 3 }, { input: 1, output: Infinity }]) {
    assert.throws(() => projectUsage({ ...report, rates }, 1, 1), /prices/);
  }
});
