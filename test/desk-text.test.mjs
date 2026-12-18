import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { assess, blind } from '../eval/agent/report.mjs';

const root = new URL('../eval/agent/', import.meta.url);
const load = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const exact = await load('desk/exact.json');
const writing = await load('desk/writing.json');
const tasks = [...exact, ...writing];
const named = t => Object.keys(t.files).filter(name => t.request.includes(name));
const source = t => t.inline ? t.request : t.files[named(t)[0]];

test('desk requests are distinct from earlier tests and development prompts', async () => {
  const prior = new Set();
  for (const path of await readdir(root, { recursive: true })) {
    const file = path.replaceAll('\\', '/');
    if (file.startsWith('desk/') ||
        !/(^|\/)(heldout|development|exact|writing|tasks|json-requests)\.json$/.test(file)) continue;
    const rows = await load(file);
    if (Array.isArray(rows)) for (const row of rows) if (row.request) prior.add(row.request.trim());
  }
  assert.ok(prior.size > 50);
  assert.equal(new Set(tasks.map(t => t.request)).size, 18);
  for (const { id, request } of tasks) {
    assert.ok(request.trim() && request === request.trim() && !prior.has(request), id);
    assert.doesNotMatch(request, /[\r\n]|\b(?:benchmark|read_file|list_files|write_file|MCP)\b/i);
  }
});

test('each non-code workload has four self-contained requests and two named project lookups', () => {
  const workloads = ['extraction', 'classification', 'writing'];
  assert.deepEqual(tasks.map(t => t.id), workloads.flatMap(w =>
    Array.from({ length: 6 }, (_, i) => 'desk-' + w + '-0' + (i + 1))));
  for (const [i, t] of tasks.entries()) {
    assert.equal(t.workload, workloads[Math.floor(i / 6)]);
    assert.equal(t.inline, i % 6 < 4);
    assert.equal(named(t).length, t.inline ? 0 : 1);
    assert.deepEqual(Object.keys(t).sort(),
      ['id', 'workload', 'inline', 'request', 'files', t.workload === 'writing' ? 'rubric' : 'expected'].sort());
    assert.equal(Object.keys(t.files).length, 3);
    for (const [path, text] of Object.entries(t.files)) {
      assert.match(path, /^[a-z]+\/[a-z-]+\.(md|csv|json|txt)$/);
      assert.ok(text.trim() && text.endsWith('\n') && Buffer.byteLength(text) <= 1536);
      assert.ok(!text.includes(t.id) && !text.includes(t.request));
      assert.doesNotMatch(text, /\b(?:expected|rubric|grader|answer key)\b/i);
      if (path.endsWith('.json')) assert.ok(JSON.parse(text));
    }
  }
});

test('extraction answers preserve types and keys, including missing values and leading zeros', async () => {
  const extraction = exact.filter(t => t.workload === 'extraction');
  assert.equal(extraction[0].expected.worker, '0047');
  assert.equal(extraction[2].expected.errorCode, null);
  assert.deepEqual(JSON.parse(source(extraction[5])).live.reminder, extraction[5].expected);
  const [header, ...rows] = source(extraction[4]).trim().split('\n');
  assert.equal(header, 'device,encoder,preset,sizeKb,seconds');
  const [target] = rows.filter(row => row.startsWith('tablet,webp,'));
  const [, , preset, size, duration] = target.split(',');
  assert.deepEqual(extraction[4].expected, { preset, sizeKb: Number(size), seconds: Number(duration) });
  for (const t of extraction) {
    const entries = Object.entries(t.expected);
    assert.equal(entries.length, 3);
    const result = async object => (await assess(t, JSON.stringify(object))).success;
    assert.equal(await result(Object.fromEntries([...entries].reverse())), true);
    assert.equal(await result({ ...t.expected, extra: 1 }), false);
    assert.equal(await result(Object.fromEntries(entries.slice(1))), false);
    for (const [key, value] of entries) {
      assert.ok(t.request.includes(key));
      if (typeof value === 'string' || typeof value === 'number' || !t.inline) {
        assert.ok(source(t).includes(String(value)), t.id);
      }
      const wrongType = typeof value === 'string' ? null : String(value);
      assert.equal(await result({ ...t.expected, [key]: wrongType }), false);
    }
  }
});

test('classification labels come from the right source and require exact capitalization', async () => {
  for (const t of exact.filter(t => t.workload === 'classification')) {
    const { expected } = t;
    assert.match(expected, /^[A-Z][A-Za-z0-9]+$/);
    assert.ok(source(t).includes(expected));
    if (!t.inline) assert.ok(!t.request.includes(expected));
    assert.equal((await assess(t, expected)).success, true);
    for (const wrong of [expected.toLowerCase(), expected + '.', 'Label ' + expected]) {
      assert.equal((await assess(t, wrong)).success, false);
    }
  }
});

test('blinded reviewers see the required facts and all four writing criteria must pass', async () => {
  const facts = [
    ['chat', 'inbox', 'three', 'unpin'], ['Mira', 'today', 'five business days', 'XN42'],
    ['October', 'reject', 'region', 'two-letter'], ['uploads', 'Sunday', 'UTC', 'view'],
    ['activity feed', 'View', 'chat panel', 'Skylark'], ['invoice', 'November', 'PDF', 'cache migration'],
  ];
  const trials = writing.map(t => ({ id: t.id, answer: 'Sample.' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, 6);
  for (const [i, t] of writing.entries()) {
    const row = panel.find(r => r.request === t.request);
    assert.deepEqual(Object.keys(row).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
    assert.deepEqual(row.rubric, t.rubric);
    assert.equal(row.rubric.length, 4);
    assert.equal(new Set(row.rubric).size, 4);
    for (const fact of facts[i]) {
      assert.ok(source(t).toLowerCase().includes(fact.toLowerCase()), t.id);
      assert.ok(row.rubric.join(' ').toLowerCase().includes(fact.toLowerCase()), t.id);
    }
    const limit = t.request.match(/(\d+) words/)[1];
    assert.ok(row.rubric[3].includes(limit + ' whitespace-separated words'));
    for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
      assert.equal((await assess(t, row.answer, [{ ...row, checks }])).success, checks === '1111');
    }
  }
});
