import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';

const root = new URL('../eval/agent/', import.meta.url);
const load = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const code = await load('guided/code.json');
const exact = await load('guided/exact.json');
const writing = await load('guided/writing.json');
const tasks = [...code, ...exact, ...writing];
const named = task => Object.keys(task.files).filter(path => task.request.includes(path));
const source = task => task.inline ? task.request : task.files[named(task)[0]];

test('guided fixtures use new requests, solutions and project paths', async () => {
  const previous = [];
  for (const relative of await readdir(root, { recursive: true })) {
    const path = relative.replaceAll('\\', '/');
    if (path.startsWith('guided/') ||
        !/(^|\/)(heldout|development|code|exact|writing|tasks|json-requests)\.json$/.test(path)) continue;
    const rows = await load(path);
    if (Array.isArray(rows)) previous.push(...rows);
  }
  const requests = new Set(previous.map(t => t.request?.trim()).filter(Boolean));
  const paths = new Set(previous.flatMap(t => Object.keys(t.files ?? {})));
  const solutions = new Set(previous.map(t => t.reference).filter(Boolean));
  assert.ok(requests.size > 100 && paths.size > 100 && solutions.size >= 18);
  for (const { id, request, files, reference } of tasks) {
    assert.ok(request.trim() && request === request.trim() && !requests.has(request), id);
    assert.doesNotMatch(request, /[\r\n]|\b(?:benchmark|gradeCode|mcp|read_file|list_files|write_file|codex|claude)\b/i);
    requests.add(request);
    if (reference) {
      assert.ok(!solutions.has(reference), id);
      solutions.add(reference);
    }
    for (const path of Object.keys(files)) {
      assert.ok(!paths.has(path), path);
      paths.add(path);
    }
  }
});

test('24 guided projects balance six tasks per workload and three per source type', () => {
  const groups = ['code', 'extraction', 'classification', 'writing'];
  assert.deepEqual(tasks.map(t => t.id), groups.flatMap(w =>
    Array.from({ length: 6 }, (_, i) => 'guided-' + w + '-0' + (i + 1))));
  for (const [i, task] of tasks.entries()) {
    const { id, workload, request, files, inline, file, reference } = task;
    assert.equal(workload, groups[Math.floor(i / 6)]);
    const fields = ['id', 'workload', 'request', 'files'];
    if (workload === 'code') {
      fields.push('file', 'reference', 'publicTests', 'tests');
      assert.deepEqual(Object.keys(files).filter(path => path.endsWith('.js')), [file]);
      assert.deepEqual(named(task), i < 3 ? [file] : []);
      if (i >= 3) assert.doesNotMatch(request, /\.js\b/);
    } else {
      fields.push('inline', workload === 'writing' ? 'rubric' : 'expected');
      assert.equal(inline, i % 6 < 3);
      assert.equal(named(task).length, inline ? 0 : 1);
    }
    assert.deepEqual(Object.keys(task).sort(), fields.sort(), id);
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

test('each starter fails one public case and the hidden suite, while fixes pass all 60 cases intact', async () => {
  for (const { id, publicTests, tests, files, file, reference } of code) {
    assert.equal(publicTests.length, 2);
    assert.equal(tests.length, 8);
    const cases = [...publicTests, ...tests];
    assert.equal(new Set(cases.map(c => JSON.stringify(c.input))).size, 10);
    for (const row of cases) {
      assert.deepEqual(Object.keys(row).sort(), ['expected', 'input', 'preserveInput']);
      assert.equal(row.preserveInput, true);
    }
    const starter = files[file];
    for (const fn of [starter, reference]) assert.match(fn, /^function solve\(input\) \{/);
    assert.equal(await gradeCode(starter, [publicTests[0]]), false, id);
    assert.equal(await gradeCode(starter, [publicTests[1]]), true, id);
    assert.equal(await gradeCode(starter, tests), false, id);
    assert.equal(await gradeCode(reference, cases), true, id);
  }
});

test('the six typed JSON objects match the specified source, record and correction', async () => {
  const [take, puzzle, orchard, ride, kiosk, choir] = exact;
  assert.match(source(take), /take 0006 as usable\. It runs for 42\.5 seconds/);
  assert.deepEqual(take.expected, { take: '0006', seconds: 42.5, usable: true });
  assert.match(source(puzzle), /published version is called Glass Path, allows 28 moves and has no time limit/);
  assert.deepEqual(puzzle.expected, { title: 'Glass Path', moves: 28, timeLimit: null });
  assert.match(source(orchard), /block B-08.*signed count for the same block was 49 trees without irrigation/);
  assert.deepEqual(orchard.expected, { block: 'B-08', trees: 49, irrigated: false });
  const [latest] = source(ride).trim().split('\n').filter(row => row.includes(',V8,completed,')).sort().reverse();
  const [date, , , distance, assisted] = latest.split(',');
  assert.deepEqual(ride.expected, { date, distanceKm: Number(distance), assisted: JSON.parse(assisted) });
  assert.deepEqual(kiosk.expected, JSON.parse(source(kiosk)).checkout.fr);
  assert.match(source(choir), /Alto lead Rina Patel,/);
  assert.match(source(choir), /Director's correction for alto only: 15 singers, row 04\./);
  assert.deepEqual(choir.expected, { lead: 'Rina Patel', singers: 15, row: '04' });
  for (const task of exact.slice(0, 6)) {
    const { request, expected } = task;
    const result = async value => (await assess(task, JSON.stringify(value))).success;
    const entries = Object.entries(expected);
    assert.equal(entries.length, 3);
    assert.ok(await result(Object.fromEntries([...entries].reverse())));
    assert.equal(await result({ ...expected, extra: 'x' }), false);
    assert.equal(await result(Object.fromEntries(entries.slice(1))), false);
    for (const [key, value] of entries) {
      assert.ok(request.includes(key));
      assert.equal(await result({ ...expected, [key]: typeof value === 'string' ? null : String(value) }), false);
    }
  }
});

test('the six decisions require a single exact case-sensitive label from the correct rules', async () => {
  const labels = exact.slice(6);
  assert.deepEqual(labels.map(t => t.expected), ['Reference', 'Standard', 'Hold', 'Adult', 'Pantry', 'Query']);
  const rules = [
    'Reference for dictionaries', 'Standard from 90 through 300 seconds', 'disputed owner always requires Hold',
    '16 or older uses an Adult', 'front shelves are full, in which case use Pantry',
    'missing author credit overrides either label with Query',
  ];
  const facts = ['bilingual dictionary', 'exactly five minutes', 'two donors claim ownership',
    '16-year-old', 'unsliced rye loaves baked today', 'no author credit'];
  for (const [index, task] of labels.entries()) {
    const { request, expected, inline } = task;
    assert.ok(source(task).includes(rules[index]));
    assert.ok(request.includes(facts[index]));
    assert.equal(request.includes(expected), inline);
    assert.ok((await assess(task, expected)).success);
    for (const wrong of [expected.toLowerCase(), expected + '.', 'Label ' + expected]) {
      assert.equal((await assess(task, wrong)).success, false);
    }
  }
});

test('blinded reviews use the designated writing facts, length limits and four required checks', async () => {
  const facts = [
    ['Shift+Enter', 'line break', 'message'],
    ['Omar', 'mural design', 'May 8', 'email', 'decision', 'won'],
    ['15%', 'helmets', 'June 30', 'clearance items', 'PEDAL9'],
    ['used costumes', 'green hamper', 'belts', 'brass hooks', 'before leaving the theater'],
    ['signed in', 'across devices', 'reconnects to the internet', 'original device', 'after sign-in', 'ElmTester'],
    ['stone arch', '6 pm', 'each child', 'battery lantern', 'rains', 'inside the pavilion', '555-0147'],
  ];
  const trials = writing.map(t => ({ id: t.id, answer: 'Synthetic reply.' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, writing.length);
  for (const [index, task] of writing.entries()) {
    const row = panel.find(r => r.request === task.request);
    assert.deepEqual(Object.keys(row).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
    assert.deepEqual(row.rubric, task.rubric);
    assert.equal(row.rubric.length, 4);
    assert.equal(new Set(row.rubric).size, 4);
    for (const fact of facts[index]) {
      assert.ok(source(task).toLowerCase().includes(fact.toLowerCase()), fact);
      assert.ok(row.rubric.slice(0, 3).join(' ').toLowerCase().includes(fact.toLowerCase()), fact);
    }
    const limit = task.request.match(/at most (\d+) words/)[1];
    assert.ok(row.rubric[3].includes('at most ' + limit + ' whitespace-separated words'));
    for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
      assert.equal((await assess(task, row.answer, [{ ...row, checks }])).success, checks === '1111');
    }
  }
});
