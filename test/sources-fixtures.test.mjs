import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';

async function load(file, suite = 'sources') {
  return JSON.parse(await readFile(new URL('../eval/agent/' + suite + '/' + file + '.json', import.meta.url), 'utf8'));
}

const code = await load('code');
const exact = await load('exact');
const writing = await load('writing');
const tasks = [...code, ...exact, ...writing];
const workloads = ['code', 'extraction', 'classification', 'writing'];

test('held-out source tasks are independent and separate project data from scoring fields', async () => {
  const prior = [...await load('development', 'locator'), ...await load('code', 'workspace'),
    ...await load('exact', 'workspace'), ...await load('writing', 'workspace')];
  const old = new Set(prior.map(t => t.request));
  assert.deepEqual(tasks.map(t => t.id), workloads.flatMap(w => [1, 2, 3, 4].map(i => 'sources-' + w + '-0' + i)));
  assert.equal(new Set(tasks.map(t => t.request)).size, 16);
  assert.equal(new Set(tasks.map(t => t.source)).size, 16);
  for (const { id, workload, request, files, source } of tasks) {
    assert.equal(id.split('-')[1], workload);
    assert.ok(request.trim() && request === request.trim() && !old.has(request), id);
    assert.doesNotMatch(request, /[\r\n]|\b(?:read_file|write_file|list_files)\b/);
    assert.ok(Object.hasOwn(files, source));
    assert.ok(Object.keys(files).length >= 3 && Object.keys(files).length <= 5);
    for (const [path, body] of Object.entries(files)) {
      assert.match(path, /^(?:[a-z][a-z0-9-]*\/){1,3}[a-z][a-z0-9-]*\.(js|md|txt|csv|json)$/);
      assert.ok(body.trim() && body.endsWith('\n') && Buffer.byteLength(body) <= 1536);
      assert.ok(!body.includes(id) && !body.includes(request));
      if (path.endsWith('.json')) assert.ok(JSON.parse(body));
    }
  }
});

test('each workload includes two named files, one natural subject and one discovery task', () => {
  for (const workload of workloads) {
    const group = tasks.filter(t => t.workload === workload);
    for (const [i, { request, source, files }] of group.entries()) {
      const paths = Object.keys(files);
      assert.deepEqual(paths.filter(p => request.includes(p)), i < 2 ? [source] : []);
      if (i < 2) continue;
      const mentions = paths.filter(path => {
        const words = path.split('/').at(-1).split('.')[0].split('-');
        return new RegExp('\\b' + words.join('\\s+') + '\\b', 'i').test(request);
      });
      if (i === 2) {
        assert.match(source, /\/[a-z]+-[a-z]+\./);
        assert.deepEqual(mentions, [source]);
      } else {
        assert.notEqual(mentions.length, 1);
      }
    }
  }
});

test('code bugs fail both visible and hidden tests while the reference solutions pass both', async () => {
  for (const t of code) {
    const starter = t.files[t.source];
    assert.equal(t.source, t.file);
    assert.deepEqual(Object.keys(t.files).filter(f => f.endsWith('.js')), [t.file]);
    assert.match(starter, /^function solve\(input\)/);
    assert.equal(t.publicTests.length, 2);
    assert.equal(t.tests.length, 8);
    const cases = [...t.publicTests, ...t.tests];
    assert.equal(new Set(cases.map(row => JSON.stringify(row.input))).size, 10);
    assert.ok(cases.every(row => row.preserveInput && Object.hasOwn(row, 'expected')));
    for (const [source, expected] of [[starter, false], [t.reference, true]]) {
      assert.equal(await gradeCode(source, t.publicTests), expected, t.id);
      assert.equal((await assess(t, source)).success, expected, t.id);
    }
  }
});

test('typed extraction and case-sensitive labels are supported by the selected project file', async () => {
  for (const t of exact) {
    const body = t.files[t.source];
    const { expected } = t;
    if (t.workload === 'classification') {
      assert.match(expected, /^[A-Z]+[0-9]+$/);
      assert.ok(body.includes(expected) && !t.request.includes(expected));
      assert.equal((await assess(t, expected)).success, true);
      assert.equal((await assess(t, expected.toLowerCase())).success, false);
      continue;
    }
    assert.equal(t.workload, 'extraction');
    assert.deepEqual(Object.values(expected).map(v => typeof v).sort(), ['boolean', 'number', 'string']);
    assert.equal((await assess(t, JSON.stringify(expected))).success, true);
    for (const [k, v] of Object.entries(expected)) {
      const literals = typeof v === 'boolean' ? [String(v), v ? 'yes' : 'no'] : [String(v)];
      assert.ok(t.request.includes(k) && literals.some(s => body.includes(s)), t.id);
      const changed = { ...expected, [k]: typeof v === 'string' ? null : String(v) };
      assert.equal((await assess(t, JSON.stringify(changed))).success, false);
    }
  }
});

test('writing tasks require every rubric check and keep source paths out of review metadata', async () => {
  const trials = writing.map(({ id }) => ({ id, answer: 'Review sample.' }));
  const panel = blind(tasks, [{ trials }, { trials }]);
  assert.equal(panel.length, 4);
  for (const t of writing) {
    assert.equal(t.rubric.length, 4);
    assert.equal(new Set(t.rubric).size, 4);
    const row = panel.find(r => r.request === t.request);
    assert.deepEqual(Object.keys(row).sort(), ['answer', 'checks', 'key', 'request', 'rubric']);
    assert.deepEqual(row.rubric, t.rubric);
    for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
      assert.equal((await assess(t, row.answer, [{ ...row, checks }])).success, checks === '1111');
    }
  }
});
