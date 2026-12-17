import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { jsonObject } from '../profiles/json-object.mjs';

const pipe = input => execFileSync(process.execPath, [
  fileURLToPath(new URL('../profiles/json-object.mjs', import.meta.url)),
], { input, windowsHide: true });

test('a single object keeps its exact text without surrounding Markdown', () => {
  const body = ' { "id": 9007199254740993, "name": "María", "info": [true, null, "```"] } ';
  for (const lang of ['', 'JSON', 'json']) {
    const response = '\t```' + lang + '\r\n' + body + '\r\n```\r\n';
    assert.equal(jsonObject(response), body);
    assert.equal(jsonObject(jsonObject(response)), body);
  }
  assert.equal(pipe('```json\n' + body + '\n```').toString(), body);
});

test('plain answers, commentary, other languages, multiple blocks and invalid input pass through', () => {
  const block = '```json\n{}\n```';
  for (const response of ['', '  {}\r\n', 'Here\n' + block, block + '\nDone', block + '\n' + block,
    '```js\n{}\n```', '```json\n{}', '```\n{} {}\n```', '```\n[1]\n```', '```\nnull\n```',
    '```\n"{}"\n```', '```\n{"bad":}\n```']) assert.equal(jsonObject(response), response);
  const invalid = Buffer.from([0xff, 0xfe, 0x0a]);
  assert.deepEqual(pipe(invalid), invalid);
});
