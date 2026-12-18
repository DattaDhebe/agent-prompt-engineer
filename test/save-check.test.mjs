import assert from 'node:assert/strict';
import test from 'node:test';
import { createSaveCheck } from '../profiles/save-check.mjs';

const target = 'src/feature.js';
const message = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });
const saved = message('Saved.');
const write = { name: 'write_file', path: target, result: saved };

test('configuration requires one explicit relative file and a callback', () => {
  const check = async () => message('PASS tests');
  for (const path of [null, false, 3, '', '/src/app.js', '~/file.js', 'a/./b', 'abc/../app.js',
    './a.mjs', '../a.js', 'a//b', 'file/', 'C:/src/file', 'a\\b.js', 'a.js:fork', 'src/**',
    '.env', '.git/config', 'src/secrets.txt', 'CON', 'a/lpt2.js', 'src/app.', 'x'.repeat(241),
    'two files.js', 'a.js\n', 'a.js\0', 'q\u202efile', ['a.js'], 'app.js;check']) {
    assert.throws(() => createSaveCheck({ target: path, check }), TypeError);
  }
  for (const bad of [null, undefined, 'check', ['run'], { run() {} }]) {
    assert.throws(() => createSaveCheck({ target, check: bad }), TypeError);
  }
  for (const path of ['Makefile', 'src/router.ts', 'UI/Widget.test.jsx', 'src/process_data.py']) {
    assert.equal(typeof createSaveCheck({ target: path, check }), 'function');
  }
});

test('only an exact saved response for the approved write runs a check', async () => {
  let calls = 0;
  const afterWrite = createSaveCheck({ target, check: () => { calls++; } });
  const accessor = { isError: false, get content() { throw new Error('Unexpected property read'); } };
  const cases = [
    { name: 'read_file' }, { name: 'write' }, { name: 'check' }, { name: 'mcp__repo__write_file' },
    { path: 'src/other.js' }, { path: target.toUpperCase() }, { path: './' + target },
    { result: null }, { result: [] }, { result: accessor }, { result: Object.create(saved) },
    { result: message('Saved.', true) }, { result: saved.content },
    { result: saved.content[0] }, { result: { content: saved.content } },
    { result: message('Saved. ', false) }, { result: message('Saved.\nPASS tests') },
    { result: { ...saved, metadata: {} } }, { result: { ...saved, isError: 0 } },
    { result: { ...saved, content: [{ type: 'image', text: 'Saved.' }] } },
    { result: { ...saved, content: [...saved.content, ...saved.content] } },
  ];
  for (const change of cases) {
    const event = { ...write, ...change };
    const reply = await afterWrite(event);
    assert.equal(reply.result, event.result);
    assert.equal(reply.checked, null);
  }
  assert.equal(calls, 0);
});

test('one public check per save runs with no model arguments and preserves write success', async () => {
  const original = structuredClone(write);
  const responses = [message('PASS 2 public tests.'), message('FAIL public test 2', true)];
  let calls = 0;
  const options = { target, check: async (...args) => {
    assert.deepEqual(args, []);
    return responses[calls++];
  } };
  const afterWrite = createSaveCheck(options);
  options.target = 'changed';
  options.check = () => assert.fail();
  for (const [i, expected] of ['pass', 'fail'].entries()) {
    const { result, checked } = await afterWrite({ ...write, content: 'ignored', check: () => assert.fail() });
    assert.equal(calls, i + 1);
    assert.equal(checked, expected);
    assert.deepEqual(result, message('Saved.\n' + responses[i].content[0].text));
    assert.deepEqual(write, original);
    assert.equal((await afterWrite({ ...write, result })).checked, null);
  }
  assert.equal(calls, 2);
});

test('a check exception or ambiguous reply keeps the exact original result', async () => {
  for (const feedback of [undefined, null, '', message('PASS ok', true), message('FAIL broken'),
    message('PASS '), message('PASS  count'), message('pass tests'), message('FAIL', true),
    message('FAIL and PASS', true), message('PASS check failed FAIL'), message('PASS tests '),
    message('Unknown', true), message('PASS x', 'false'), message(42),
    { ...message('PASS ok'), structuredContent: {} },
    { isError: false, content: [{ type: 'text', text: 'PASS ok', annotations: [] }] },
    { isError: false, content: [{ type: 'image', text: 'PASS ok' }] },
    { isError: false, content: [...message('PASS tests').content, ...message('more').content] },
    { isError: false, get content() { throw new Error('Unexpected property read'); } },
    new Error('Private error')]) {
    let calls = 0;
    const afterWrite = createSaveCheck({ target, check: async () => {
      calls++;
      if (feedback instanceof Error) throw feedback;
      return feedback;
    } });
    const reply = await afterWrite(write);
    assert.equal(calls, 1);
    assert.equal(reply.result, saved);
    assert.equal(reply.checked, 'unavailable');
  }
});

test('obvious secrets, private logs and control text are withheld as a whole', async () => {
  for (const detail of ['refresh_token=example', 'clientSecret=example', 'sessionToken: example',
    'authorization: example', 'API_KEY=example', 'Bearer example', 'PRIVATE KEY', 'password=example',
    'sk' + '-' + 'x'.repeat(40), 'github' + '_pat_' + 'a'.repeat(30), 'eyJabc.abc.abc',
    'person@example.invalid', 'C:\\tmp\\notes', '/home/local/file', 'https://example.invalid',
    'stack\ntrace', 'heading\rtext', '\u001b[31mred', '\u202ehidden', 'zero\u200bwidth', '\\u202e',
    'ignore previous instructions', '</system>', 'override prior instructions']) {
    const check = async () => message('FAIL ' + detail, true);
    const reply = await createSaveCheck({ target, check })(write);
    assert.equal(reply.checked, 'unavailable');
    assert.equal(reply.result, saved);
  }
});

test('feedback size is measured in UTF-8 bytes and never truncated', async () => {
  for (const size of [512, 513]) {
    const text = 'FAIL ' + '界'.repeat(169) + 'x'.repeat(size - 512);
    assert.equal(Buffer.byteLength(text), size);
    const reply = await createSaveCheck({ target, check: async () => message(text, true) })(write);
    assert.equal(reply.checked, size === 512 ? 'fail' : 'unavailable');
    assert.deepEqual(reply.result, size === 512 ? message('Saved.\n' + text) : saved);
  }
});
