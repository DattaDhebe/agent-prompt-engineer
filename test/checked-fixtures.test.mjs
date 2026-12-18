import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';

const root = new URL('../eval/agent/', import.meta.url);
const load = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const code = await load('checked/code.json');
const exact = await load('checked/exact.json');
const writing = await load('checked/writing.json');
const tasks = [...code, ...exact, ...writing];
const named = task => Object.keys(task.files).filter(path => task.request.includes(path));
const source = task => task.inline ? task.request : task.files[named(task)[0]];

test('checked projects do not reuse prior tasks, development requests, solutions or file paths', async () => {
  const previous = [];
  for (const relative of await readdir(root, { recursive: true })) {
    const path = relative.replaceAll('\\', '/');
    if (path.startsWith('checked/') ||
        !/(^|\/)(heldout|development|code|exact|writing|tasks|json-requests)\.json$/.test(path)) continue;
    const rows = await load(path);
    if (Array.isArray(rows)) previous.push(...rows);
  }
  const requests = new Set(previous.map(t => t.request?.trim()).filter(Boolean));
  const paths = new Set(previous.flatMap(t => Object.keys(t.files ?? {})));
  const solutions = new Set(previous.map(t => t.reference).filter(Boolean));
  assert.ok(requests.size > 100 && paths.size > 100 && solutions.size >= 10);
  for (const { id, request, files, reference } of tasks) {
    assert.ok(request.trim() && request === request.trim() && !requests.has(request), id);
    assert.doesNotMatch(request, /[\r\n]|\b(?:benchmark|gradeCode|mcp|read_file|list_files|write_file|codex|claude)\b/i);
    requests.add(request);
    if (reference) {
      assert.ok(!solutions.has(reference));
      solutions.add(reference);
    }
    for (const path of Object.keys(files)) {
      assert.ok(!paths.has(path), path);
      paths.add(path);
    }
  }
});

test('16 three-file projects balance named and discovery repairs, self-contained and project requests', () => {
  const groups = ['code', 'extraction', 'classification', 'writing'];
  assert.deepEqual(tasks.map(t => t.id), groups.flatMap(w =>
    Array.from({ length: 4 }, (_, i) => 'checked-' + w + '-0' + (i + 1))));
  for (const [i, task] of tasks.entries()) {
    const { id, workload, files, request, file, inline, reference } = task;
    assert.equal(workload, groups[Math.floor(i / 4)]);
    const fields = ['id', 'workload', 'files', 'request'];
    if (workload === 'code') {
      fields.push('file', 'reference', 'publicTests', 'tests');
      assert.deepEqual(Object.keys(files).filter(name => name.endsWith('.js')), [file]);
      assert.deepEqual(named(task), i < 2 ? [file] : []);
      if (i >= 2) assert.doesNotMatch(request, /\.js\b/);
    } else {
      fields.push('inline', workload === 'writing' ? 'rubric' : 'expected');
      assert.equal(inline, i % 4 < 2);
      assert.equal(named(task).length, inline ? 0 : 1);
    }
    assert.deepEqual(Object.keys(task).sort(), fields.sort());
    assert.equal(Object.keys(files).length, 3);
    for (const [path, text] of Object.entries(files)) {
      assert.match(path, /^[a-z]+\/[a-z-]+\.(js|md|csv|txt|json)$/);
      assert.ok(text.trim() && text.endsWith('\n') && Buffer.byteLength(text) <= 1536);
      assert.ok(!text.includes(id) && !text.includes(request) && (!reference || !text.includes(reference)));
      assert.doesNotMatch(text, /\b(?:rubric|expected|grader|answer key)\b/i);
      if (path.endsWith('.json')) assert.ok(JSON.parse(text));
    }
  }
});

test('the four bugs fail public and hidden cases, while the reference fixes pass all 40 without input mutation', async () => {
  for (const { id, publicTests, tests, file, files, reference } of code) {
    assert.equal(publicTests.length, 2);
    assert.equal(tests.length, 8);
    const cases = [...publicTests, ...tests];
    assert.ok(cases.every(c => c.preserveInput === true && Object.hasOwn(c, 'expected')));
    assert.equal(new Set(cases.map(c => JSON.stringify(c.input))).size, 10);
    const starter = files[file];
    for (const fn of [starter, reference]) assert.match(fn, /^function solve\(input\) \{/);
    assert.equal(await gradeCode(starter, [publicTests[0]]), false, id);
    assert.equal(await gradeCode(starter, [publicTests[1]]), true, id);
    assert.equal(await gradeCode(starter, tests), false, id);
    assert.equal(await gradeCode(reference, cases), true, id);
  }
});

test('typed extraction and case-sensitive labels follow the given source and exclude unrelated text', async () => {
  const [reservation, receipt, filter, contact] = exact;
  assert.equal(reservation.expected.locker, '0039');
  assert.match(source(reservation), /signed reservation lists locker 0039 for 2 guests, prepaid/);
  assert.deepEqual(receipt.expected, { studio: 'Oak Shed', clayKg: 3.75, coupon: null });
  assert.match(source(receipt), /No coupon was provided/);
  const rows = source(filter).trim().split('\n').filter(line => line.startsWith('K,accepted,'));
  assert.equal(rows.length, 1);
  const [, , batch, pressure, alarm] = rows[0].split(',');
  assert.deepEqual(filter.expected, { batch, pressure: Number(pressure), alarm: JSON.parse(alarm) });
  assert.deepEqual(contact.expected, JSON.parse(source(contact)).Thursday.backup);
  for (const task of exact) {
    const { expected, request } = task;
    if (task.workload === 'classification') {
      assert.match(expected, /^[A-Z][a-z]+$/);
      assert.ok(source(task).includes(expected));
      if (!task.inline) assert.ok(!request.includes(expected));
      assert.ok((await assess(task, expected)).success);
      for (const wrong of [expected.toLowerCase(), expected + '.', 'Label ' + expected]) {
        assert.equal((await assess(task, wrong)).success, false);
      }
    } else {
      const result = async obj => (await assess(task, JSON.stringify(obj))).success;
      const entries = Object.entries(expected);
      assert.equal(entries.length, 3);
      assert.ok(await result(Object.fromEntries([...entries].reverse())));
      assert.equal(await result({ ...expected, extra: 'x' }), false);
      assert.equal(await result(Object.fromEntries(entries.slice(1))), false);
      for (const [k, v] of entries) {
        assert.ok(request.includes(k));
        assert.equal(await result({ ...expected, [k]: typeof v === 'string' ? null : String(v) }), false);
      }
    }
  }
});

test('each blinded writing review has complete source facts and four independently required criteria', async () => {
  const facts = [
    ['9 am', 'Friday', 'automatically', 'staffing', '7 am'],
    ['Nia', 'crooked print', 'tomorrow', 'no cost', 'original', 'delivery date'],
    ['April 12', 'Birch Hall', 'labeled seed packets', 'Oak Barn', 'Toni'],
    ['bulk printing', '16:00 UTC', 'single printing', 'each order separately', 'SQ-47'],
  ];
  const trials = writing.map(t => ({ id: t.id, answer: 'Synthetic reply.' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, writing.length);
  for (const [i, t] of writing.entries()) {
    const row = panel.find(r => r.request === t.request);
    assert.deepEqual(Object.keys(row).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
    assert.deepEqual(row.rubric, t.rubric);
    assert.equal(row.rubric.length, 4);
    assert.equal(new Set(row.rubric).size, 4);
    for (const fact of facts[i]) {
      assert.ok(source(t).toLowerCase().includes(fact.toLowerCase()), fact);
      assert.ok(row.rubric.join(' ').toLowerCase().includes(fact.toLowerCase()), fact);
    }
    const limit = t.request.match(/(\d+) words/)[1];
    assert.ok(row.rubric[3].includes(limit + ' whitespace-separated words'));
    for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
      assert.equal((await assess(t, row.answer, [{ ...row, checks }])).success, checks === '1111');
    }
  }
});
