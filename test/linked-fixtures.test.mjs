import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';
import { validInventory } from '../profiles/approved-files.mjs';

const root = new URL('../eval/agent/', import.meta.url);
const load = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const code = await load('linked/code.json');
const exact = await load('linked/exact.json');
const writing = await load('linked/writing.json');
const tasks = [...code, ...exact, ...writing];
const source = task => task.inline ? task.request : task.files[task.source];

test('linked fixtures have fresh requests, repairs and paths across all public project sets', async () => {
  const old = [];
  for (const name of await readdir(root, { recursive: true })) {
    const path = name.replaceAll('\\', '/');
    if (path.startsWith('linked/') ||
        !/(^|\/)(code|exact|writing|tasks|heldout|development|json-requests)\.json$/.test(path)) continue;
    const rows = await load(path);
    if (Array.isArray(rows)) old.push(...rows);
  }
  for (const prefix of ['workspace', 'sources', 'desk', 'checked', 'guided', 'named']) {
    assert.ok(old.some(t => t.id?.startsWith(prefix + '-')), prefix);
  }
  const requests = new Set(old.map(t => t.request?.trim()));
  const paths = new Set(old.flatMap(t => Object.keys(t.files ?? {})));
  const fixes = new Set(old.map(t => t.reference).filter(Boolean));
  for (const { id, request, files, reference } of tasks) {
    assert.ok(request.trim() && request.trim() === request && !requests.has(request), id);
    assert.doesNotMatch(request, /[\r\n]|\{\{|\b(?:benchmark|gradeCode|mcp|read_file|write_file|list_files|codex|claude)\b/i);
    requests.add(request);
    for (const name of Object.keys(files)) {
      assert.ok(!paths.has(name), name);
      paths.add(name);
    }
    if (reference) {
      assert.ok(!fixes.has(reference), id);
      fixes.add(reference);
    }
  }
});

test('linked balances four workloads with three small files for each of 16 projects', () => {
  const groups = { code, extraction: exact.slice(0, 4), classification: exact.slice(4), writing };
  for (const [workload, group] of Object.entries(groups)) {
    assert.equal(group.length, 4);
    for (const [i, task] of group.entries()) {
      const { id, files, request, file, reference, inline } = task;
      assert.equal(id, 'linked-' + workload + '-0' + (i + 1));
      assert.equal(task.workload, workload);
      const fields = ['id', 'workload', 'files', 'request'];
      const names = Object.keys(files);
      assert.equal(names.length, 3, id);
      assert.ok(validInventory(names), id);
      const mentions = request.match(/[a-z]+\/[a-z-]+\.(?:md|txt|json|csv|js)\b/g) ?? [];
      if (workload === 'code') {
        fields.push('file', 'reference', 'publicTests', 'tests');
        assert.match(request, /\bsave\b/i);
        assert.deepEqual(names.filter(n => n.endsWith('.js')), [file]);
        assert.deepEqual(mentions, i < 2 ? [file] : []);
        if (i >= 2) assert.doesNotMatch(request, /\.js\b/);
      } else {
        fields.push('inline', workload === 'writing' ? 'rubric' : 'expected');
        assert.equal(inline, i < 2);
        if (!inline) {
          fields.push('source');
          assert.ok(names.includes(task.source), id);
        }
        assert.deepEqual(mentions, inline ? [] : [task.source]);
      }
      assert.deepEqual(Object.keys(task).sort(), fields.sort(), id);
      for (const [name, text] of Object.entries(files)) {
        if (name !== file) assert.match(name, /^[a-z]+\/[a-z-]+\.(md|txt|json|csv)$/);
        assert.ok(text.trim() && text.endsWith('\n') && Buffer.byteLength(text) <= 1536, name);
        assert.ok(!text.includes(id) && !text.includes(request) && (!reference || !text.includes(reference)));
        assert.doesNotMatch(text, /\b(?:answer key|rubric|expected|grader)\b/i);
        if (name.endsWith('.json')) assert.ok(JSON.parse(text));
      }
    }
  }
});

test('linked starter bugs fail public and hidden checks and references pass all 40 without mutation', async () => {
  for (const { file, files, publicTests, tests, reference, id } of code) {
    assert.equal(publicTests.length, 2);
    assert.equal(tests.length, 8);
    const cases = [...publicTests, ...tests];
    assert.equal(new Set(cases.map(row => JSON.stringify(row.input))).size, 10);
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

test('linked extractions use the designated record and require exactly three correctly typed values', async () => {
  const [map, comic, violin, poetry] = exact;
  assert.match(source(map), /point 0094 at 6\.5 metres below sea level and left no marker flag/);
  assert.deepEqual(map.expected, { point: '0094', elevation: -6.5, flagged: false });
  assert.match(source(comic), /printed edition has 32 pages, no introduction and the title Mice & Moonlight/);
  assert.deepEqual(comic.expected, { title: 'Mice & Moonlight', pages: 32, introBy: null });
  const candidates = source(violin).trim().split('\n').filter(line => line.startsWith('violin,full,available,')).sort();
  assert.equal(candidates.length, 2);
  const [, , , , tag, year, bow] = candidates[0].split(',');
  assert.deepEqual(violin.expected, { tag, year: Number(year), bowIncluded: bow === 'yes' });
  const { entries, winners } = JSON.parse(source(poetry));
  assert.deepEqual(poetry.expected, entries[winners.adult.haiku]);
  assert.equal(poetry.expected.title, 'Café, 5 AM');
  for (const task of exact.slice(0, 4)) {
    const accepts = async value => (await assess(task, JSON.stringify(value))).success;
    const fields = Object.entries(task.expected);
    assert.equal(fields.length, 3);
    assert.ok(await accepts(Object.fromEntries([...fields].reverse())));
    assert.equal(await accepts({ ...task.expected, extra: 1 }), false);
    assert.equal(await accepts(Object.fromEntries(fields.slice(1))), false);
    for (const [key, value] of fields) {
      assert.ok(task.request.includes(key), key);
      assert.equal(await accepts({ ...task.expected, [key]: typeof value === 'string' ? null : String(value) }), false);
    }
  }
});

test('linked decisions check category, boundary, exceptions and label case', async () => {
  const cases = [
    ['Listen', 'Listen for understanding spoken words', 'hears a sentence'],
    ['Wide', 'long side is under 40 cm and Wide otherwise', '30 by 40 cm drawing'],
    ['FruitBar', 'Cold drinks with fresh fruit go to FruitBar', 'iced tea with lemon and no milk'],
    ['BRIDGE', 'If a BASE flight crossed the river, change its code to BRIDGE', '09:45 and recovered at 11:15'],
  ];
  for (const [index, task] of exact.slice(4).entries()) {
    const [label, rule, fact] = cases[index];
    assert.ok(source(task).includes(rule));
    assert.ok(task.request.includes(fact));
    assert.equal(task.request.includes(label), task.inline);
    assert.equal(task.expected, label);
    assert.ok((await assess(task, label)).success);
    for (const response of [label.toLowerCase(), label + '.', 'Use ' + label]) {
      assert.equal((await assess(task, response)).success, false);
    }
  }
});

test('linked writing has four mandatory checks per blinded item with facts from the intended source', async () => {
  const facts = [
    ['take one book', 'free', 'keep it'],
    ['two teaspoons of lemon juice', '20 minutes', 'mint only after chilling'],
    ['Moss Reel', 'beech wood', 'silk thread onto spools'],
    ['after 10 pm', 'Sun button for three seconds', 'alarms still ring'],
  ];
  const trials = writing.map(({ id }) => ({ id, answer: 'Synthetic response.' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, 4);
  for (const [i, task] of writing.entries()) {
    const row = panel.find(r => r.request === task.request);
    assert.deepEqual(Object.keys(row).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
    assert.deepEqual(row.rubric, task.rubric);
    assert.equal(row.rubric.length, 4);
    assert.equal(new Set(row.rubric).size, 4);
    for (const [check, fact] of facts[i].entries()) {
      assert.ok(source(task).toLowerCase().includes(fact.toLowerCase()), fact);
      assert.ok(row.rubric[check].toLowerCase().includes(fact.toLowerCase()), fact);
    }
    const limit = task.request.match(/at most (\d+) words/)[1];
    assert.ok(row.rubric[3].includes('at most ' + limit + ' whitespace-separated words'));
    for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
      assert.equal((await assess(task, row.answer, [{ ...row, checks }])).success, checks === '1111');
    }
  }
});
