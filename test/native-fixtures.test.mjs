import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';
import { validInventory } from '../profiles/approved-files.mjs';

const root = new URL('../eval/agent/', import.meta.url);
const load = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const code = await load('native/code.json');
const exact = await load('native/exact.json');
const writing = await load('native/writing.json');
const tasks = [...code, ...exact, ...writing];
const source = task => task.inline ? task.request : task.files[task.source];

test('native fixtures have fresh requests, repairs and paths across all public project sets', async () => {
  const old = [];
  for (const name of await readdir(root, { recursive: true })) {
    const path = name.replaceAll('\\', '/');
    if (path.startsWith('native/') ||
        !/(^|\/)(code|exact|writing|tasks|heldout|development|json-requests)\.json$/.test(path)) continue;
    const rows = await load(path);
    if (Array.isArray(rows)) old.push(...rows);
  }
  for (const prefix of ['workspace', 'sources', 'desk', 'checked', 'guided', 'named', 'linked', 'steady']) {
    assert.ok(old.some(t => t.id?.startsWith(prefix + '-')), prefix);
  }
  const requests = new Set(old.map(t => t.request?.trim()));
  const paths = new Set(old.flatMap(t => Object.keys(t.files ?? {})));
  const auditRoot = new URL('../../test/fixtures/', root);
  for (const path of await readdir(auditRoot)) {
    if (!path.endsWith('.json')) continue;
    const rows = JSON.parse(await readFile(new URL(path, auditRoot), 'utf8'));
    if (Array.isArray(rows)) for (const row of rows) if (row?.request) requests.add(row.request);
  }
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

test('native balances four workloads with three small files for each of 16 projects', () => {
  const groups = { code, extraction: exact.slice(0, 4), classification: exact.slice(4), writing };
  for (const [workload, group] of Object.entries(groups)) {
    assert.equal(group.length, 4);
    for (const [i, task] of group.entries()) {
      const { id, files, request, file, reference, inline } = task;
      assert.equal(id, 'native-' + workload + '-0' + (i + 1));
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
          const other = names.find(n => n !== task.source && n.split('/').at(-1) === task.source.split('/').at(-1));
          assert.ok(other && files[other] !== files[task.source], id);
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

test('native starter bugs fail public and hidden checks and references pass all 40 without mutation', async () => {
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
    input => input.replace(/^\[([\s\S]*)\]$/, '$1'),
    ({ first, last, scanned }) => {
      const pages = Array.from({ length: last - first + 1 }, (_, i) => i + first);
      return pages.filter(n => !scanned.includes(n));
    },
    values => values.map((_, i) => values.slice(0, i + 1).findLast(n => n !== null) ?? null),
    ([a, b]) => {
      let cells = 0;
      for (let x = a[0]; x < a[2]; x++) {
        for (let y = a[1]; y < a[3]; y++) {
          if (x >= b[0] && x < b[2] && y >= b[1] && y < b[3]) cells++;
        }
      }
      return cells;
    },
  ];
  for (const [i, task] of code.entries()) {
    for (const row of [...task.publicTests, ...task.tests]) {
      assert.deepEqual(alternate[i](row.input), row.expected, task.id);
    }
  }
});

test('native record keys follow corrected counts, signed readings, tie breaks, lookups and JSON types', async () => {
  const [bells, survey, cans, terrace] = exact;
  assert.match(source(bells), /corrected entry says crate 0017, eleven bells, two of them cracked, no lights/);
  assert.deepEqual(bells.expected, { crate: '0017', usableBells: 11 - 2, lights: false });
  assert.match(source(survey), /08:42 reading was signed at 3.75 metres with no observer listed/);
  assert.match(source(survey), /09:15 draft/);
  assert.deepEqual(survey.expected, { time: '08:42', depth: 3.75, observer: null });
  const restored = source(cans).trim().split('\n').slice(1).map(line => line.split(','))
    .filter(([, colour, status]) => colour === 'yes' && status === 'restored')
    .sort((a, b) => Number(a[3]) - Number(b[3]) || Number(a[0]) - Number(b[0]));
  assert.equal(restored.length, 3);
  assert.equal(restored[0][3], restored[1][3]);
  const [can, , , minutes, sound] = restored[0];
  assert.deepEqual(cans.expected, { can, minutes: Number(minutes), sound: sound === 'yes' });
  const { upper, beds } = JSON.parse(source(terrace));
  assert.deepEqual(terrace.expected, beds[upper.autumn]);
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

test('native classification keys preserve priorities, boundary values and exact spelling', async () => {
  const cases = [
    ['Club', 'Club for spans from 75 through 150 cm', 'exactly 1.5 metres and is not torn'],
    ['Partner', 'borrowed from a partner always goes to Partner first', 'A partner lent us these skates'],
    ['BENCH', 'BENCH if the alarm fails', 'the alarm is silent and the hands still keep time'],
    ['Moderate', 'distances over 7 km or ascents above 300 metres', '7 km path with 300 metres of ascent'],
  ];
  for (const [i, task] of exact.slice(4).entries()) {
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

test('native writing checks required facts against their sources and requires all four criteria', async () => {
  const facts = [
    ['bring an apron', 'collect a roller at the front desk', 'leave wet prints on the drying rack'],
    ['pinning a layer keeps it visible while scrolling', 'does not lock edits', 'tap the pin again to unpin'],
    ['fern tour', 'Thursday at 3 pm', 'bronze heron'],
    ['map tubes in cabinet F', 'leave the trays open to air', 'hand the key to Ravi'],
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
