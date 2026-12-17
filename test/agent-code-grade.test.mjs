import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';

const sample = [{ input: 1, expected: 2 }];
const add = 'function solve(value) { return value + 1; }';

test('a repair can require the original nested input to survive unchanged', async () => {
  const input = { items: [3, 1, 2] };
  const check = { input, expected: [1, 2, 3] };
  const mutates = 'function solve(value) { return value.items.sort(); }';
  const copies = 'function solve(value) { return value.items.slice().sort(); }';
  assert.equal(await gradeCode(mutates, [check]), true);
  assert.equal(await gradeCode(mutates, [{ ...check, preserveInput: true }]), false);
  assert.equal(await gradeCode(copies, [check, { ...check, preserveInput: true }]), true);
  assert.equal(await gradeCode(copies, [{ ...check, preserveInput: 'yes' }]), false);
});

test('checks each solve result as JSON and recognizes a single optional code fence', async () => {
  const cases = [
    { input: { items: [1, 2], label: 'こんにちは\n"quoted"' }, expected: { total: 3, label: 'こんにちは\n"quoted"' } },
    { input: { items: [], label: null }, expected: { total: 0, label: null } },
  ];
  const fn = 'function solve({items, label}) { return {label, total: items.reduce((a,b) => a+b, 0)}; }';
  assert.equal(await gradeCode(fn, cases), true);
  assert.equal(await gradeCode('```javascript\r\n' + fn + ';\r\n```', cases), true);
  assert.equal(await gradeCode(fn, [...cases, { ...cases[0], expected: { total: '3' } }]), false);
  assert.equal(await gradeCode(add, [...sample, { input: 2, expected: 2 }]), false);
});

test('rejects commentary, extra declarations, non-functions, malformed answers and missing inputs', async () => {
  for (const answer of [null, '', 'Answer: ' + add, add + '\nThis works.', 'v => v + 1',
    'const solve = v => v + 1', 'function solve(v) { return (v + ; }',
    add + '\nfunction extra() {}', add + '\n// extra comment', 'x'.repeat(16385)]) {
    assert.equal(await gradeCode(answer, sample), false);
  }
  for (const tests of [null, [], [{}], [null], [{ input: Infinity, expected: null }]]) {
    assert.equal(await gradeCode(add, tests), false);
  }
});

test('each input has fresh globals and receives only a guest JSON value', async () => {
  const fn = `function solve(value) {
    const count = globalThis.count = (globalThis.count || 0) + 1;
    return [count, value instanceof Array, typeof process, typeof require, typeof fetch,
      typeof Buffer, typeof console, typeof WebAssembly, typeof setTimeout];
  }`;
  const expected = [1, true, ...Array(7).fill('undefined')];
  assert.equal(await gradeCode(fn, [{ input: [], expected }, { input: [], expected }]), true);
  assert.equal(await gradeCode('function solve(x) { return eval("x+1"); }', sample), false);
});

test('throws, invalid JSON results, excessive output and runaway execution fail closed', async () => {
  for (const [body, expected] of [
    ['throw new Error()', null], ['return NaN', null], ['return {missing: undefined}', {}],
    ['return Promise.resolve(1)', {}], ['return "x".repeat(70000)', 'x'.repeat(70000)],
    ['while (true) {}', 1], ['Promise.resolve().then(() => {while(true) {}}); return 1', 1],
  ]) assert.equal(await gradeCode('function solve(x) {' + body + '}', [{ input: 1, expected }]), false);
  assert.equal(await gradeCode(add, sample), true);
});
