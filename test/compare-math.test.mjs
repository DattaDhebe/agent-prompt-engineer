import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import taskBills from '../docs/compare/math.js';

const { compare } = taskBills;
const counts = { tasks: '4', first: '2', success: '3', attempts: '6' };
const round = (base, improved) => ({
  baseline: { ...counts, spend: base }, optimized: { ...counts, spend: improved },
});
const plan = (...rounds) => ({
  matched: true, volume: '200', setup: { baseline: '0', optimized: '0' }, rounds,
});

test('the offline script matches Node and returns plain JSON without changing the inputs', async () => {
  const source = await readFile(new URL('../docs/compare/math.js', import.meta.url), 'utf8');
  const input = plan(round('1.5', '.5'), round('2', '1'));
  const copy = structuredClone(input);
  const browser = runInNewContext(source + '\nJSON.stringify(taskBills.compare(input))', { input });
  assert.deepEqual(JSON.parse(browser), compare(input));
  assert.deepEqual(input, copy);
});

test('failed tasks and retries contribute to spend, setup scales with tasks and success is separate', () => {
  const input = plan(round('2', '1'), round('3', '1.5'));
  input.setup = { baseline: '1', optimized: '10' };
  input.rounds[1].optimized.success = '4';
  const r = compare(input);
  assert.deepEqual(r.baseline, {
    tasks: 8, first: 4, success: 6, attempts: 12, spend: 5, total: 5.04, costPerSuccess: 0.84,
  });
  assert.deepEqual(r.optimized, {
    tasks: 8, first: 4, success: 7, attempts: 12, spend: 2.5, total: 2.9, costPerSuccess: 29 / 70,
  });
  assert.equal(r.byRepeat[0].optimized.total, 1.2);
  assert.equal(r.byRepeat[1].optimized.total, 1.7);
  assert.ok(Math.abs(r.savings - (1 - 2.9 / 7 / 0.84)) < 1e-14);
  assert.equal(r.meetsTarget, true);
  assert.equal(r.stretch, false);
  assert.equal(r.inconclusive, false);
  assert.deepEqual(r.reasons, []);
});

test('inclusive 30% and 50% gates use exact amounts even below display precision', () => {
  for (const [delta, target, stretch] of [
    ['40000000', true, true], ['40000000.000000001', true, false],
    ['56000000', true, false], ['56000000.000000001', false, false],
  ]) {
    const pair = round('80000000', delta);
    const r = compare(plan(pair, pair));
    assert.equal(r.meetsTarget, target);
    assert.equal(r.stretch, stretch);
    assert.equal(r.byRepeat[0].meetsTarget, target);
  }
  // Setup is amortized over three uses and cannot be rounded to whole nanodollars.
  const input = plan(round('0', '0'), round('0', '0'));
  input.volume = '3';
  input.setup = { baseline: '.000000010', optimized: '.000000007' };
  assert.equal(compare(input).savings, 0.3);
  assert.equal(compare(input).meetsTarget, true);
  input.setup.optimized = '.000000008';
  assert.equal(compare(input).meetsTarget, false);
});

test('neither a cheaper pool nor later recoveries hide a failing repeat', () => {
  const input = plan(round('10', '1'), round('1', '1.1'));
  const r = compare(input);
  assert.ok(r.savings > 0.5);
  assert.equal(r.byRepeat[1].savings, -0.1);
  assert.equal(r.meetsTarget, false);
  assert.match(r.reasons.join(' '), /30%/);
  input.rounds[1].optimized.spend = '.1';
  input.rounds[1].optimized.first = '1';
  input.rounds[0].optimized.first = '3';
  const loss = compare(input);
  assert.equal(loss.optimized.first, loss.baseline.first);
  assert.equal(loss.optimized.success, loss.baseline.success);
  assert.equal(loss.meetsTarget, false);
  assert.equal(loss.stretch, false);
  assert.match(loss.reasons.join(' '), /accuracy/);
});

test('each repeat can pass while pooled savings fall short because pass counts vary', () => {
  const input = plan(round('100', '70'), round('1', '0.175'));
  input.rounds[1].baseline = { ...input.rounds[1].baseline, first: '1', success: '4', attempts: '7' };
  input.rounds[1].optimized = { ...input.rounds[1].optimized, first: '1', success: '1' };
  const r = compare(input);
  assert.ok(r.byRepeat.every(row => row.meetsTarget));
  assert.ok(r.savings < 0.3);
  assert.equal(r.meetsTarget, false);
});

test('zero successes, free baselines, single trials and unmatched comparisons cannot qualify', () => {
  for (const arm of ['baseline', 'optimized']) {
    const input = plan(round('1', '.5'), round('1', '.5'));
    Object.assign(input.rounds[1][arm], { first: '0', success: '0' });
    const r = compare(input);
    assert.equal(r.byRepeat[1][arm].costPerSuccess, null);
    assert.equal(r.byRepeat[1].savings, null);
    assert.equal(r.inconclusive, true);
    assert.equal(r.meetsTarget, false);
    assert.ok(r.reasons.length);
    input.rounds[0] = input.rounds[1];
    assert.equal(compare(input).savings, null);
  }
  const sample = round('1', '0');
  const one = compare(plan(sample));
  assert.equal(one.inconclusive, true);
  assert.equal(one.savings, 1);
  assert.equal(one.meetsTarget, false);
  assert.equal(compare(plan(sample, sample)).stretch, true);
  for (const input of [plan(round('0', '0'), round('0', '0')), { ...plan(sample, sample), matched: false }]) {
    const r = compare(input);
    assert.equal(r.savings, null);
    assert.equal(r.byRepeat[0].savings, null);
    assert.equal(r.inconclusive, true);
    assert.equal(r.meetsTarget, false);
    assert.equal(r.stretch, false);
    assert.ok(r.reasons.length);
  }
});

test('rejects malformed entries, mismatched task counts and impossible retry histories', () => {
  const sample = round('1', '.3');
  const input = plan(sample);
  for (const bad of [null, {}, plan(), plan(...Array(9).fill(sample)), plan(null),
    { ...input, setup: null }, { ...input, matched: 'yes' }, { ...input, volume: 100 },
    { ...input, volume: '0' }, { ...input, volume: '1000001' }, { ...input, rounds: Array(2) }]) {
    assert.throws(() => compare(bad), Error);
  }
  for (const spend of [0, '', null, '-1', '+1', '0.0000000001', '1e3', '1,000', 'Infinity', '0x10', ' ']) {
    assert.throws(() => compare(plan(round(spend, '1'))), /USD/);
  }
  for (const patch of [{ first: '4' }, { success: '5' }, { attempts: '4' }, { tasks: '0' },
    { tasks: '5' }, { first: '1.2' }, { attempts: '-1' }, { attempts: '1000001' }]) {
    const pair = round('1', '.5');
    Object.assign(pair.optimized, patch);
    assert.throws(() => compare(plan(pair)), /Repeat|task count/);
  }
  const different = round('1', '.5');
  different.baseline.tasks = different.optimized.tasks = '5';
  assert.throws(() => compare(plan(sample, different)), /task count/);
  assert.equal(compare(plan(...Array(8).fill(sample))).byRepeat.length, 8);
});
