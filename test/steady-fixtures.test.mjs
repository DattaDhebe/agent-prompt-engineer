import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';
import { validInventory } from '../profiles/approved-files.mjs';

const root = new URL('../eval/agent/', import.meta.url);
const load = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const code = await load('steady/code.json');
const exact = await load('steady/exact.json');
const writing = await load('steady/writing.json');
const tasks = [...code, ...exact, ...writing];
const source = task => task.inline ? task.request : task.files[task.source];

test('steady fixtures have fresh requests, repairs and paths across all public project sets', async () => {
  const old = [];
  for (const name of await readdir(root, { recursive: true })) {
    const path = name.replaceAll('\\', '/');
    if (path.startsWith('steady/') ||
        !/(^|\/)(code|exact|writing|tasks|heldout|development|json-requests)\.json$/.test(path)) continue;
    const rows = await load(path);
    if (Array.isArray(rows)) old.push(...rows);
  }
  for (const prefix of ['workspace', 'sources', 'desk', 'checked', 'guided', 'named', 'linked']) {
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

test('steady balances four workloads with three small files for each of 24 projects', () => {
  const groups = { code, extraction: exact.slice(0, 6), classification: exact.slice(6), writing };
  for (const [workload, group] of Object.entries(groups)) {
    assert.equal(group.length, 6);
    for (const [i, task] of group.entries()) {
      const { id, files, request, file, reference, inline } = task;
      assert.equal(id, 'steady-' + workload + '-0' + (i + 1));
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
        assert.deepEqual(mentions, i < 3 ? [file] : []);
        if (i >= 3) assert.doesNotMatch(request, /\.js\b/);
      } else {
        fields.push('inline', workload === 'writing' ? 'rubric' : 'expected');
        assert.equal(inline, i < 3);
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

test('steady starter bugs fail public and hidden checks and references pass all 60 without mutation', async () => {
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

test('independent oracles reconstruct the public and hidden repair answers', () => {
  const alternate = [
    ({ start, end }) => {
      const date = time => Date.parse('2026-02-11T' + time + ':00Z');
      const delta = (date(end) - date(start)) / 60000;
      return delta < 0 ? delta + 24 * 60 : delta;
    },
    input => {
      const history = [];
      for (const value of input) if (history.at(-1) !== value) history.push(value);
      return history;
    },
    ({ length, width, overlap }) => {
      assert.ok(width > overlap && overlap >= 0);
      let covered = 0, count = 0;
      while (covered < length) {
        covered += count ? width - overlap : width;
        count++;
      }
      return count;
    },
    input => {
      const [name, ...rest] = input.split(':');
      return { name: name.trim(), caption: rest.join(':').trim() };
    },
    changes => {
      const totals = [0];
      for (const delta of changes) totals.push(totals.at(-1) + delta);
      return totals.at(-1) - Math.min(...totals);
    },
    ({ departures, route, now }) => departures.filter(d => d.route === route && d.minute >= now)
      .sort((a, b) => a.minute - b.minute)[0]?.minute ?? null,
  ];
  for (const [i, task] of code.entries()) {
    for (const row of [...task.publicTests, ...task.tests]) {
      assert.deepEqual(alternate[i](row.input), row.expected, task.id);
    }
  }
});

test('steady record keys follow selected facts, dates, lookups, units and JSON types', async () => {
  const [pots, scrap, pond, wool, tents, sack] = exact;
  assert.match(source(pots), /batch 0046 held 21 cups\. Two cups cracked\. The glaze was clear/);
  assert.deepEqual(pots.expected, { batch: '0046', intact: 21 - 2, glaze: 'clear' });
  assert.match(source(scrap), /Final caption: Low Tide, Pier 7, 2022\. The photographer is unknown/);
  assert.deepEqual(scrap.expected, { title: 'Low Tide, Pier 7', year: 2022, photographer: null });
  assert.match(source(pond), /At 11:30 it was 15\.5 degrees and clear/);
  assert.deepEqual(pond.expected, { time: '11:30', degrees: 15.5, cloudy: false });
  const entries = source(wool).trim().split('\n').slice(1).map(s => s.split(','))
    .filter(([, colour, state]) => colour === 'indigo' && state === 'approved')
    .sort((a, b) => Number(a[3]) - Number(b[3]) || Date.parse(a[4]) - Date.parse(b[4]));
  assert.equal(entries.length, 3);
  assert.equal(entries[0][3], entries[1][3]);
  const [lot, , , grams, , local] = entries[0];
  assert.deepEqual(wool.expected, { lot, grams: Number(grams), local: local === 'yes' });
  const { small, acts } = JSON.parse(source(tents));
  assert.deepEqual(tents.expected, acts[small.evening]);
  assert.match(source(sack), /W-7 signed: full 26\.5 kg, empty 1\.25 kg, sealed\./);
  assert.deepEqual(sack.expected, { sack: 'W-7', netKg: 26.5 - 1.25, sealed: true });
  for (const task of exact.slice(0, 6)) {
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

test('steady classification keys preserve priorities, boundary values and exact spelling', async () => {
  const cases = [
    ['Late', 'Late if they start at or after 21:00', 'walk starts at 21:00'],
    ['Return', 'rented costume must go to Return regardless of damage', 'rented jacket has a stain and a missing button'],
    ['Feeding', 'Feeding if it was gathering food', 'tugging a worm from the grass and then flew'],
    ['BUNDLE', 'Otherwise use BUNDLE for at least three planks', '2.5, 1.8 and 2 metres'],
    ['Loss', 'the team that used fewer hints wins and the other loses', 'the Falcons used one hint while the Foxes used none'],
    ['Coated', 'Varnished wood of any length belongs in Coated', 'varnished pine with no nails'],
  ];
  for (const [i, task] of exact.slice(6).entries()) {
    const [label, rule, fact] = cases[i];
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

test('steady writing checks required facts against their sources and requires all four criteria', async () => {
  const facts = [
    ['drawer B', 'lid back after use', 'report missing tiles to Tova'],
    ['tapping the star saves a favourite', 'tapping it again removes', 'neither action places an order'],
    ['puppet show', 'Reed Theatre', 'Saturday at 4 pm'],
    ['Sunday at 10 am', 'pear arch', 'a notebook and pencil'],
    ['Shift+G', 'the grid on or off', 'only in canvas view'],
    ['Rani', 'Wednesday at noon', 'kiln window'],
  ];
  const trials = writing.map(({ id }) => ({ id, answer: 'Synthetic response.' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, 6);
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
