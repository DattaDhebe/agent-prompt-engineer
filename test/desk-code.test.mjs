import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';

async function load(name) {
  return JSON.parse(await readFile(new URL('../eval/agent/' + name + '.json', import.meta.url), 'utf8'));
}

const code = await load('desk/code');

test('desk repairs use new requests, projects and implementations', async () => {
  const former = ['locator/development', 'workspace/exact', 'workspace/writing', 'sources/exact', 'sources/writing',
    ...['batch', 'brief', 'checks', 'common', 'confirm', 'dispatch', 'general', 'local', 'retry', 'route',
      'sources', 'workspace'].map(name => name + '/code')];
  const previous = (await Promise.all(former.map(load))).flat();
  const requests = new Set(previous.map(t => t.request));
  const paths = new Set(previous.flatMap(t => Object.keys(t.files ?? {})));
  const solutions = new Set(previous.map(t => t.reference));
  assert.equal(code.length, 6);
  for (const [i, task] of code.entries()) {
    const { id, workload, request, files, file, reference } = task;
    assert.equal(id, 'desk-code-0' + (i + 1));
    assert.equal(workload, 'code');
    assert.ok(request.trim() && request === request.trim() && !requests.has(request), id);
    assert.doesNotMatch(request, /[\r\n]|\b(?:read_file|write_file|list_files|mcp|codex|claude|benchmark)\b/i);
    assert.ok(!solutions.has(reference), id);
    requests.add(request);
    solutions.add(reference);
    const names = Object.keys(files);
    assert.equal(names.length, 3);
    assert.deepEqual(names.filter(p => p.endsWith('.js')), [file]);
    assert.deepEqual(names.filter(p => request.includes(p)), i < 4 ? [file] : []);
    if (i >= 4) assert.doesNotMatch(request, /\.(?:js|md)\b/);
    for (const [path, body] of Object.entries(files)) {
      assert.match(path, /^(?:src|lib|docs)\/[a-z][a-z-]*\.(js|md)$/);
      assert.ok(!paths.has(path), path);
      paths.add(path);
      assert.ok(body.trim() && body.endsWith('\n') && Buffer.byteLength(body) <= 1536);
      assert.ok(!body.includes(id) && !body.includes(request) && !body.includes(reference));
    }
  }
});

test('desk fixes must repair the reported case, preserve the control and pass eight unseen cases', async () => {
  for (const { id, files, file, publicTests, tests, reference } of code) {
    const starter = files[file];
    assert.equal(publicTests.length, 2);
    assert.equal(tests.length, 8);
    const cases = [...publicTests, ...tests];
    assert.equal(new Set(cases.map(c => JSON.stringify(c.input))).size, 10);
    assert.ok(cases.every(c => c.preserveInput === true && Object.hasOwn(c, 'expected')));
    assert.match(starter, /^function solve\(input\) \{/);
    assert.match(reference, /^function solve\(input\) \{/);
    assert.equal(await gradeCode(starter, [publicTests[0]]), false, id);
    assert.equal(await gradeCode(starter, [publicTests[1]]), true, id);
    assert.equal(await gradeCode(starter, tests), false, id);
    assert.equal(await gradeCode(reference, cases), true, id);
  }
});
