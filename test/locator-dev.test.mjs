import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { posix } from 'node:path';
import test from 'node:test';
import { gradeCode } from '../eval/agent/code-grade.mjs';
import { assess, blind } from '../eval/agent/report.mjs';

const path = new URL('../eval/agent/locator/development.json', import.meta.url);
const tasks = JSON.parse(await readFile(path, 'utf8'));
const [code, extraction, classification, writing] = tasks;

test('each development request contains exactly one whole filename phrase', () => {
  assert.deepEqual(tasks.map(t => t.workload), ['code', 'extraction', 'classification', 'writing']);
  for (const [i, { id, request, source, files }] of tasks.entries()) {
    assert.equal(id, 'locator-dev-0' + (i + 1));
    assert.equal(Object.keys(files).length, 3);
    assert.doesNotMatch(request, /[\\/]|\.(?:js|md)\b|\b(?:list_files|read_file)\b/i);
    const words = ' ' + request.toLowerCase().match(/[a-z0-9]+/g).join(' ') + ' ';
    const matches = [];
    for (const [name, body] of Object.entries(files)) {
      assert.match(name, /^[a-z]+\/[a-z]+-[a-z]+\.(?:js|md)$/);
      assert.ok(body.trim() && body.endsWith('\n') && Buffer.byteLength(body) <= 1024);
      const phrase = posix.parse(name).name.replaceAll('-', ' ');
      if (words.includes(' ' + phrase + ' ')) matches.push(name);
    }
    assert.deepEqual(matches, [source]);
  }
});

test('the vibration repair is distinguishable by both public and hidden executable checks', async () => {
  assert.equal(code.file, code.source);
  assert.equal(code.publicTests.length, 2);
  assert.equal(code.tests.length, 8);
  const all = [...code.publicTests, ...code.tests];
  assert.equal(new Set(all.map(t => JSON.stringify(t.input))).size, all.length);
  assert.ok(all.every(t => t.preserveInput === true));
  for (const tests of [code.publicTests, code.tests]) {
    assert.equal(await gradeCode(code.files[code.source], tests), false);
    assert.equal(await gradeCode(code.reference, tests), true);
  }
});

test('exact answers use project facts, typed values and the correct case', async () => {
  const { expected } = extraction;
  assert.match(extraction.files[extraction.source], /VX7 on Juniper shore measured 46 cm\. Verified/);
  assert.deepEqual(expected, { shore: 'Juniper', depthCm: 46, verified: true });
  assert.ok((await assess(extraction, JSON.stringify(expected))).success);
  for (const wrong of [{ depthCm: '46' }, { verified: 'true' }, { shore: 'Alder' }]) {
    assert.equal((await assess(extraction, JSON.stringify({ ...expected, ...wrong }))).success, false);
  }
  assert.match(classification.files[classification.source], /BRUSH for superficial scratches if the skin is intact/);
  assert.ok((await assess(classification, 'BRUSH')).success);
  for (const wrong of ['brush', 'ZEST', 'PRESS']) {
    assert.equal((await assess(classification, wrong)).success, false);
  }
});

test('the bulletin can be scored blindly and needs all four criteria', async () => {
  const answer = 'The book drop reopens Thursday at 9 am. Return items at the lobby desk until then. Late fees are waived during the closure.';
  assert.ok(answer.split(/\s+/).length <= 28);
  assert.equal(new Set(writing.rubric).size, 4);
  const [review] = blind(tasks, [{ trials: [{ id: writing.id, answer }] }]);
  assert.deepEqual(review.rubric, writing.rubric);
  assert.ok(!Object.hasOwn(review, 'source') && !Object.hasOwn(review, 'files'));
  for (const checks of ['1111', '0111', '1011', '1101', '1110']) {
    const { success } = await assess(writing, answer, [{ ...review, checks }]);
    assert.equal(success, checks === '1111');
  }
});
