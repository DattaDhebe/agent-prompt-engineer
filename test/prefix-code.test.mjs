import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { protocol } from '../eval/agent/prefix/run.mjs';
import { soleBlock } from '../eval/agent/prefix/diagnose.mjs';

test('the five frozen repair tasks distinguish reference functions from the original bugs', async () => {
  const reference = {
    'sound-library': "function solve(name) { const i = name.lastIndexOf('.'); return i > 0 && i < name.length - 1 ? name.slice(0, i) : name; }",
    'repair-bench': 'function solve(moves) { let min = 0, n = 0; for (const x of moves) min = Math.min(min, n += x); return -min; }',
    'gallery-wheel': 'function solve(d) { return ((d.start + d.steps) % d.count + d.count) % d.count; }',
    'costume-rack': 'function solve(loans) { const list = loans.out.slice(); for (const x of loans.back) { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); } return list; }',
    'seed-counter': 'function solve(n) { return Math.min(10, n) * 80 + Math.max(n - 10, 0) * 55; }',
  };
  const tasks = (await protocol()).items.filter(t => t.workload === 'code');
  assert.equal(tasks.flatMap(t => t.tests).length, 40);
  for (const t of tasks) {
    assert.equal(await gradeCode(reference[t.id], t.tests), true, t.id);
    assert.equal(await gradeCode(t.request.split('\n').at(-1), t.tests), false, t.id);
  }
});

test('the separate diagnostic only isolates a single JS or plain fence with extra text', () => {
  const body = 'function solve(x) { return x; }';
  const fence = '```js\n' + body + '\n```';
  assert.equal(soleBlock('A reply\n' + fence), body);
  assert.equal(soleBlock(fence.replace('js', '') + '\nMore text'), body);
  assert.equal(soleBlock(fence), null);
  assert.equal(soleBlock(body), null);
  assert.equal(soleBlock(fence + '\n' + fence), null);
  assert.equal(soleBlock(fence.replace('js', 'python') + '\nExplanation'), null);
});
