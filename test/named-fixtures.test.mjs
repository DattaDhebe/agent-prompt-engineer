import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';
import { validInventory } from '../profiles/approved-files.mjs';

const root = new URL('../eval/agent/', import.meta.url);
const load = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const code = await load('named/code.json');
const exact = await load('named/exact.json');
const writing = await load('named/writing.json');
const tasks = [...code, ...exact, ...writing];
const sourceText = task => task.inline ? task.request : task.files[task.source];

test('named projects have distinct requests, paths and repairs across the public fixtures', async () => {
  const prior = [];
  for (const relative of await readdir(root, { recursive: true })) {
    const path = relative.replaceAll('\\', '/');
    if (path.startsWith('named/') ||
        !/(^|\/)(heldout|development|code|exact|writing|tasks|json-requests)\.json$/.test(path)) continue;
    const rows = await load(path);
    if (Array.isArray(rows)) prior.push(...rows);
  }
  const requests = new Set(prior.map(t => t.request?.trim()).filter(Boolean));
  const paths = new Set(prior.flatMap(t => Object.keys(t.files ?? {})));
  const solutions = new Set(prior.map(t => t.reference).filter(Boolean));
  assert.ok(requests.size > 100 && paths.size > 100 && solutions.size >= 24);
  for (const { id, request, files, reference } of tasks) {
    assert.ok(request.trim() && request.trim() === request && !requests.has(request), id);
    assert.doesNotMatch(request, /[\r\n]|\{\{|\b(?:benchmark|gradeCode|mcp|read_file|list_files|write_file|codex|claude)\b/i);
    requests.add(request);
    for (const path of Object.keys(files)) {
      assert.ok(!paths.has(path), path);
      paths.add(path);
    }
    if (reference) {
      assert.ok(!solutions.has(reference), id);
      solutions.add(reference);
    }
  }
});

test('16 named projects balance repair discovery and inline versus single-file requests', () => {
  const groups = ['code', 'extraction', 'classification', 'writing'];
  assert.deepEqual(tasks.map(t => t.id), groups.flatMap(group =>
    [1, 2, 3, 4].map(i => 'named-' + group + '-0' + i)));
  for (const [index, task] of tasks.entries()) {
    const { id, workload, request, files, file, inline, source, reference } = task;
    assert.equal(workload, groups[Math.floor(index / 4)]);
    const names = Object.keys(files);
    assert.equal(names.length, 3, id);
    assert.ok(validInventory(names), id);
    const mentions = request.match(/[a-z]+\/[a-z-]+\.(?:md|txt|csv|json|js)\b/g) ?? [];
    const fields = ['id', 'workload', 'request', 'files'];
    if (workload === 'code') {
      fields.push('file', 'reference', 'publicTests', 'tests');
      assert.match(request, /\bsave\b/i);
      assert.deepEqual(names.filter(name => name.endsWith('.js')), [file]);
      assert.deepEqual(mentions, index < 2 ? [file] : []);
      if (index >= 2) assert.doesNotMatch(request, /\.js\b/);
    } else {
      fields.push('inline', workload === 'writing' ? 'rubric' : 'expected');
      assert.equal(inline, index % 4 < 2);
      if (!inline) {
        fields.push('source');
        assert.ok(Object.hasOwn(files, source), id);
      }
      assert.deepEqual(mentions, inline ? [] : [source]);
    }
    assert.deepEqual(Object.keys(task).sort(), fields.sort(), id);
    for (const [path, text] of Object.entries(files)) {
      if (path !== file) assert.match(path, /^[a-z]+\/[a-z-]+\.(md|csv|txt|json)$/);
      assert.ok(text.trim() && text.endsWith('\n') && Buffer.byteLength(text) <= 1536, path);
      assert.ok(!text.includes(id) && !text.includes(request) && (!reference || !text.includes(reference)));
      assert.doesNotMatch(text, /\b(?:rubric|expected|grader|answer key)\b/i);
      if (path.endsWith('.json')) assert.ok(JSON.parse(text));
    }
  }
});

test('four starters expose the bug publicly and privately and fixes pass 40 cases without mutation', async () => {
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

test('extractions preserve exact JSON types, tie order, zero values and literal gift text', async () => {
  const [single, kite, race, picnic] = exact;
  assert.match(sourceText(single), /pressing 00812, 45 rpm, mono/);
  assert.deepEqual(single.expected, { pressing: '00812', rpm: 45, stereo: false });
  assert.match(sourceText(kite), /named Comet.*kept the name, increased the wingspan to 1\.75 m and left the tail off/);
  assert.deepEqual(kite.expected, { name: 'Comet', spanM: 1.75, tail: null });
  const contenders = sourceText(race).trim().split('\n')
    .filter(line => line.startsWith('junior,') && line.endsWith(',true'))
    .map(line => line.split(',')).sort((a, b) => a[3] - b[3] || a[2] - b[2]);
  const [, bib, run, seconds] = contenders[0];
  assert.equal(contenders[1][3], seconds);
  assert.deepEqual(race.expected, { bib, run: Number(run), seconds: Number(seconds) });
  const { original, changes } = JSON.parse(sourceText(picnic)).beach.M;
  assert.deepEqual(changes, { cups: 0, blanket: false });
  assert.deepEqual(picnic.expected, { ...original, ...changes });
  for (const task of exact.slice(0, 4)) {
    const result = async value => (await assess(task, JSON.stringify(value))).success;
    const entries = Object.entries(task.expected);
    assert.equal(entries.length, 3);
    assert.ok(await result(Object.fromEntries([...entries].reverse())));
    assert.equal(await result({ ...task.expected, extra: 0 }), false);
    assert.equal(await result(Object.fromEntries(entries.slice(1))), false);
    for (const [key, value] of entries) {
      assert.ok(task.request.includes(key));
      assert.equal(await result({ ...task.expected, [key]: typeof value === 'string' ? null : String(value) }), false);
    }
  }
});

test('classifications follow the selected rules and require verbatim labels', async () => {
  const matches = [
    ['Cross', 'Cross for two intersecting grooves', 'two grooves crossing at right angles'],
    ['Silver', 'Silver for 8 through 11', '13 puzzles they solved counts once, but 2 were team solves'],
    ['CrewLab', 'CrewLab until they have sailed alone at least once', 'passed the steering test but has never sailed alone'],
    ['HERON', 'HERON for 14 or fewer', '18 birdwatchers, including four guides, booked on a weekday'],
  ];
  for (const [i, task] of exact.slice(4).entries()) {
    const [label, rule, facts] = matches[i];
    assert.ok(sourceText(task).includes(rule));
    assert.ok(task.request.includes(facts));
    assert.equal(task.request.includes(label), task.inline);
    assert.equal(task.expected, label);
    assert.ok((await assess(task, label)).success);
    for (const wrong of [label.toLowerCase(), label + '.', 'Answer ' + label]) {
      assert.equal((await assess(task, wrong)).success, false);
    }
  }
});

test('writing requires all four independent checks and uses only designated facts in blinded reviews', async () => {
  const facts = [
    ['two otters', 'side by side', 'blue ball'],
    ['Harbor scarf', 'repeat row 8 twice more', 'row 9'],
    ['Finch Go', 'up to 14 hours at half volume', 'wrist strap'],
    ['Zuri', 'spelling mistake', 'within 10 days of delivery'],
  ];
  const trials = writing.map(t => ({ id: t.id, answer: 'Sample.' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, 4);
  for (const [index, task] of writing.entries()) {
    const row = panel.find(r => r.request === task.request);
    assert.deepEqual(Object.keys(row).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
    assert.deepEqual(row.rubric, task.rubric);
    assert.equal(row.rubric.length, 4);
    assert.equal(new Set(row.rubric).size, 4);
    for (const [check, fact] of facts[index].entries()) {
      assert.ok(sourceText(task).includes(fact));
      assert.ok(row.rubric[check].includes(fact));
    }
    const limit = task.request.match(/at most (\d+) words/)[1];
    assert.ok(row.rubric[3].includes('at most ' + limit + ' whitespace-separated words'));
    for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
      assert.equal((await assess(task, row.answer, [{ ...row, checks }])).success, checks === '1111');
    }
  }
});
