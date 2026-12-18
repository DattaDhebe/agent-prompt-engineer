import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../eval/agent/workspace/tools.mjs', import.meta.url));
const file = 'lib/add.js';
const buggy = 'function solve(n) { return n - 1; }';
const fixed = 'function solve(n) { return n + 1; }';
const doc = 'docs/notes.md';
const notes = 'Café\r\nAlpha. Beta\r\n[A+]\r\n';
const call = (name, args) => ({ method: 'tools/call', params: { name, arguments: args } });
const list = { method: 'tools/list' };
const init = { method: 'initialize', params: { protocolVersion: '2025-06-18' } };
const ready = { method: 'notifications/initialized', id: undefined };

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ape-mcp-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const cwd = join(root, 'project');
  const config = join(root, 'settings.json');
  const log = join(root, 'activity.jsonl');
  const publicTests = [{ input: 1, expected: 2 }, { input: 0, expected: 1 }];
  for (const directory of ['lib', 'docs']) mkdirSync(join(cwd, directory), { recursive: true });
  writeFileSync(join(cwd, file), buggy);
  writeFileSync(join(cwd, doc), notes);
  writeFileSync(join(cwd, 'unlisted.txt'), 'private');
  writeFileSync(log, '');
  function run(messages, overrides = {}, expectFailure = false) {
    writeFileSync(config, JSON.stringify({ files: [file, doc], file, publicTests, log, ...overrides }));
    const input = messages.map((message, i) => typeof message === 'string' ? message :
      JSON.stringify({ jsonrpc: '2.0', id: i, ...message })).join('\n') + '\n';
    const out = spawnSync(process.execPath, [server], { cwd, windowsHide: true, encoding: 'utf8',
      env: { APE_WORKSPACE_CONFIG: config }, input, timeout: 20000 });
    if (expectFailure) {
      assert.equal(out.status, 1);
      assert.equal(out.stdout, '');
      assert.equal(out.stderr.trim(), 'Workspace tool server stopped.');
      return;
    }
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.stderr, '');
    return out.stdout.trim().split('\n').map(s => JSON.parse(s));
  }
  return { run, cwd, root, log, config };
}

test('stdio negotiation, literal search and inclusive ranges never expose ineligible files', t => {
  const { run, log } = fixture(t);
  const rows = run([list, init, ready, list, call('list_files'), call('search', { query: '[A+]' }),
    call('search', { query: 'private' }), call('read_file', { path: doc, start: 1, end: 2 }),
    call('read_file', { path: doc, start: 3 }), call('read_file', { path: doc }), { method: 'ping', id: 'p' }]);
  assert.equal(rows[0].error.code, -32600);
  assert.equal(rows[1].result.protocolVersion, '2025-06-18');
  assert.deepEqual(rows[1].result.capabilities, { tools: {} });
  assert.deepEqual(rows[2].result.tools.map(d => d.name), ['list_files', 'search', 'read_file', 'write_file', 'check']);
  assert.deepEqual(rows.map(r => r.id), [0, 1, 3, 4, 5, 6, 7, 8, 9, 'p']);
  const answers = rows.slice(3, -1).map(r => r.result.content[0].text);
  assert.deepEqual(answers, [doc + '\n' + file, doc + ':3:[A+]', 'No matches.', 'Café\nAlpha. Beta', '[A+]', notes]);
  const names = ['list_files', 'search', 'search', 'read_file', 'read_file', 'read_file'];
  const ledger = readFileSync(log, 'utf8').trim().split('\n').map(s => JSON.parse(s));
  assert.equal(rows[5].result.isError, false);
  assert.deepEqual(ledger, answers.map((text, i) => ({ tool: names[i], ok: i !== 2, bytes: Buffer.byteLength(text) })));
});

test('public checks evaluate the actual file before and after an edit without leaking raw data into the log', t => {
  const { run, cwd, log } = fixture(t);
  const rows = run([init, ready, call('check'), call('write_file', { path: file, content: fixed }),
    call('check', {}), call('read_file', { path: file })]);
  assert.deepEqual(rows.slice(1).map(r => r.result.isError), [true, false, false, false]);
  assert.match(rows[1].result.content[0].text, /FAIL public test 1.*"expected":2/);
  assert.match(rows[3].result.content[0].text, /PASS 2/);
  assert.equal(rows[4].result.content[0].text, fixed);
  assert.equal(readFileSync(join(cwd, file), 'utf8'), fixed);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /expected|input|solve|PASS|FAIL|add.js/);
});

test('non-code projects expose identical tools but deny writes and checks', t => {
  const { run, cwd } = fixture(t);
  const [,, ...prohibited] = run([init, list, call('check'), call('write_file', { path: file, content: fixed })],
    { file: undefined, publicTests: undefined });
  assert.ok(prohibited.every(r => r.result.isError));
  assert.equal(readFileSync(join(cwd, file), 'utf8'), buggy);
});

test('bad requests and tool arguments cannot change files or escape the allowlist', t => {
  const { run, cwd, log } = fixture(t);
  const rows = run([init, '{', { method: 'exec' }, call('exec', { command: 'private' }), call('read_file', null),
    call('read_file', { path: 'unlisted.txt' }), call('read_file', { path: '../settings.json' }),
    call('read_file', { path: join(cwd, file) }), call('read_file', { path: doc, start: 0 }),
    call('read_file', { path: doc, start: 2, end: 1 }), call('search', { query: '' }),
    call('write_file', { path: doc, content: fixed }), call('write_file', { path: file, content: 'invalid' }),
    call('write_file', { path: file, content: fixed, other: 1 }), call('check', { command: 'private' })]);
  assert.deepEqual(rows.slice(1, 3).map(r => r.error.code), [-32700, -32601]);
  assert.ok(rows.slice(3).every(r => r.result.isError));
  assert.equal(readFileSync(join(cwd, file), 'utf8'), buggy);
  assert.equal(readFileSync(join(cwd, doc), 'utf8'), notes);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /exec|private|settings|invalid\./);
});

test('server rejects invalid configuration, hard links and linked parent directories', t => {
  const { run, root, cwd, config } = fixture(t);
  const bad = overrides => run([init, list], overrides, true);
  bad({ files: ['../settings.json'] });
  bad({ files: [file, 'lib/ADD.js'] });
  bad({ log: join(cwd, 'unlisted.txt') });
  bad({ log: config });
  bad({ publicTests: [{}, {}, {}] });
  linkSync(join(cwd, file), join(root, 'linked'));
  bad({});
  symlinkSync(join(cwd, 'docs'), join(cwd, 'nested'), process.platform === 'win32' ? 'junction' : 'dir');
  bad({ files: ['nested/notes.md'], file: undefined, publicTests: undefined });
  assert.equal(readFileSync(join(cwd, 'unlisted.txt'), 'utf8'), 'private');
});
