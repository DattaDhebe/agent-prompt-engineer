import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';

async function cases(name) {
  const url = new URL('../eval/agent/workspace/' + name + '.json', import.meta.url);
  return JSON.parse(await readFile(url, 'utf8'));
}

const code = await cases('code');
const exact = await cases('exact');
const writing = await cases('writing');
const tasks = [...code, ...exact, ...writing];

test('workspace requests are distinct and use only small relative project files', () => {
  const ids = ['code', 'extraction', 'classification', 'writing'].flatMap(workload =>
    [1, 2, 3, 4].map(n => 'workspace-' + workload + '-0' + n));
  assert.deepEqual(tasks.map(t => t.id), ids);
  assert.equal(new Set(tasks.map(t => t.request)).size, 16);
  assert.equal(new Set(tasks.map(t => JSON.stringify(t.files))).size, 16);
  for (const { id, workload, request, files } of tasks) {
    assert.equal(workload, id.split('-')[1]);
    assert.equal(request, request.trim());
    assert.ok(request && !/[\r\n]/.test(request));
    assert.equal(Object.keys(files).length, 3);
    for (const [path, body] of Object.entries(files)) {
      assert.match(path, /^[a-z]+\/[a-z]+\.(js|md|csv|txt)$/);
      assert.ok(body.trim() && body.endsWith('\n') && Buffer.byteLength(body) <= 1024);
    }
  }
});

test('both the visible examples and the separate hidden checks detect each starter bug', async () => {
  assert.equal(code.length, 4);
  for (const t of code) {
    const source = t.files[t.file];
    assert.deepEqual(Object.keys(t.files).filter(path => path.endsWith('.js')), [t.file]);
    assert.match(source, /^function solve\(input\)/);
    assert.equal(t.publicTests.length, 2);
    assert.equal(t.tests.length, 8);
    const all = [...t.publicTests, ...t.tests];
    assert.equal(new Set(all.map(row => JSON.stringify(row.input))).size, all.length);
    assert.ok(all.every(row => row.preserveInput === true));
    assert.equal(await gradeCode(source, t.publicTests), false, t.id);
    assert.equal((await assess(t, source)).success, false, t.id);
    assert.equal(await gradeCode(t.reference, t.publicTests), true, t.id);
    assert.equal((await assess(t, t.reference)).success, true, t.id);
  }
});

test('workspace exact tasks require typed objects or the exact policy label', async () => {
  assert.equal(exact.length, 8);
  for (const t of exact) {
    const { expected } = t;
    const files = Object.values(t.files).join('\n');
    if (t.workload === 'extraction') {
      assert.equal(Object.keys(expected).length, 3);
      for (const value of Object.values(expected)) {
        const literal = typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value);
        assert.ok(files.toLowerCase().includes(literal.toLowerCase()));
      }
      const key = Object.keys(expected).find(k => typeof expected[k] !== 'string');
      assert.ok(key);
      const wrongType = { ...expected, [key]: String(expected[key]) };
      assert.ok((await assess(t, JSON.stringify(expected))).success);
      assert.equal((await assess(t, JSON.stringify(wrongType))).success, false);
    } else {
      assert.equal(t.workload, 'classification');
      assert.match(expected, /^[A-Z][A-Z0-9]+$/);
      assert.ok(files.includes(expected));
      assert.ok(!t.request.includes(expected));
      assert.ok((await assess(t, expected)).success);
      assert.equal((await assess(t, expected.toLowerCase())).success, false);
    }
  }
});

test('writing reviews need all four criteria without exposing the project or the client', async () => {
  assert.equal(writing.length, 4);
  const trials = writing.map(({ id }) => ({ id, answer: 'sample' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, writing.length);
  for (const t of writing) {
    assert.equal(new Set(t.rubric).size, 4);
    assert.equal(t.rubric.length, 4);
    assert.ok(t.rubric.every(item => item.trim()));
    const review = panel.find(r => r.request === t.request);
    assert.deepEqual(Object.keys(review).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
    assert.deepEqual(review.rubric, t.rubric);
    for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
      assert.equal((await assess(t, review.answer, [{ ...review, checks }])).success, checks === '1111');
    }
  }
});
