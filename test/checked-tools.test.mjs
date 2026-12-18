import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const original = fileURLToPath(new URL('../eval/agent/workspace/tools.mjs', import.meta.url));
const server = fileURLToPath(new URL('../eval/agent/checked/tools.mjs', import.meta.url));
const file = 'lib/double.js';
const doc = 'guide.md';
const notes = 'Café\nDo not edit.\n';
const start = 'function solve(n) { return n; }';
const fixed = 'function solve(n) { return 2 * n; }';
const init = { method: 'initialize', params: { protocolVersion: '2025-06-18' } };
const list = { method: 'tools/list' };
const call = (name, args) => ({ method: 'tools/call', params: { name, arguments: args } });
const save = content => call('write_file', { path: file, content });

function invoke(t, messages, { program = server, feedback, settings = {}, invalid = false, linked = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ape-checked-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const cwd = join(root, 'project');
  const log = join(root, 'activity.jsonl');
  const config = join(root, 'settings.json');
  mkdirSync(join(cwd, 'lib'), { recursive: true });
  writeFileSync(join(cwd, file), start);
  writeFileSync(join(cwd, doc), notes);
  if (linked) linkSync(join(cwd, file), join(root, 'linked'));
  const publicTests = [{ input: 0, expected: 0 }, { input: 2, expected: 4 }];
  writeFileSync(config, JSON.stringify({ files: [file, doc], file, publicTests, log, feedback, ...settings }));
  writeFileSync(log, '');
  const input = [init, list, ...messages].map((msg, id) => JSON.stringify({ jsonrpc: '2.0', id, ...msg }))
    .join('\n') + '\n';
  const out = spawnSync(process.execPath, [program], { cwd, windowsHide: true, encoding: 'utf8', input,
    env: { APE_WORKSPACE_CONFIG: config }, timeout: 20000 });
  assert.equal(readFileSync(join(cwd, doc), 'utf8'), notes);
  const saved = readFileSync(join(cwd, file), 'utf8');
  const raw = readFileSync(log, 'utf8');
  if (invalid) {
    assert.equal(out.status, 1);
    assert.equal(out.stderr.trim(), 'Workspace tool server stopped.');
    assert.equal(out.stdout, '');
    assert.equal(saved, start);
    assert.equal(raw, '');
    return;
  }
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stderr, '');
  const [hello, inventory, ...answers] = out.stdout.trim().split('\n').map(line => JSON.parse(line));
  const ledger = raw.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(ledger.length, messages.length);
  return { hello, inventory, answers, ledger, saved };
}

test('opting out preserves the original server inventory, results, edits and telemetry', t => {
  const messages = [call('list_files'), call('search', { query: 'Café' }), call('read_file', { path: doc }),
    call('search', { query: 'absent' }), call('check'), save(fixed), call('check'), call('read_file', { path: file })];
  const before = invoke(t, messages, { program: original });
  assert.deepEqual(invoke(t, messages, { feedback: false }), before);
});

test('each authorized save carries the public result, counts once and remains successful after a failed check', t => {
  const messages = [call('check'), save(start), call('check'), save(fixed), call('check'),
    call('read_file', { path: file }), call('list_files'), call('search', { query: 'absent' })];
  const before = invoke(t, messages, { program: original });
  const actual = invoke(t, messages, { feedback: true });
  assert.equal(actual.saved, fixed);
  assert.deepEqual(actual.inventory, before.inventory);
  assert.deepEqual(actual.hello, before.hello);
  assert.match(actual.answers[2].result.content[0].text, /^FAIL public test 2 /);
  assert.equal(actual.answers[4].result.content[0].text, 'PASS 2 public tests.');
  for (const [i, answer] of actual.answers.entries()) {
    if (i !== 1 && i !== 3) {
      assert.deepEqual(answer, before.answers[i]);
      assert.deepEqual(actual.ledger[i], before.ledger[i]);
      continue;
    }
    const text = 'Saved.\n' + before.answers[i + 1].result.content[0].text;
    assert.deepEqual(answer.result, { content: [{ type: 'text', text }], isError: false });
    assert.deepEqual(actual.ledger[i], {
      tool: 'write_file', ok: true, bytes: Buffer.byteLength(text), checked: i === 1 ? 'fail' : 'pass',
    });
  }
});

test('read-only projects and rejected writes cannot trigger checks or change permissions', t => {
  const readOnly = { file: undefined, publicTests: undefined };
  const messages = [call('read_file', { path: doc }), save(fixed), call('check')];
  assert.deepEqual(invoke(t, messages, { feedback: true, settings: readOnly }),
    invoke(t, messages, { program: original, settings: readOnly }));
  const denied = [save('not a function'), call('write_file', { path: doc, content: fixed }),
    call('write_file', { path: '../settings.json', content: fixed }),
    call('write_file', { path: file, content: fixed, feedback: false }), call('check', { command: 'no' })];
  const result = invoke(t, denied, { feedback: true });
  assert.deepEqual(result, invoke(t, denied, { program: original }));
  assert.equal(result.saved, start);
  assert.ok(result.answers.every(r => r.result.isError));
  assert.ok(result.ledger.every(r => !r.ok && !Object.hasOwn(r, 'checked')));
});

test('output size limits keep the original save response and log only the fallback status', t => {
  const settings = { publicTests: [{ input: 0, expected: 'huge'.repeat(256) }] };
  const result = invoke(t, [save(fixed)], { feedback: true, settings });
  assert.equal(result.saved, fixed);
  assert.deepEqual(result.answers[0].result, { content: [{ type: 'text', text: 'Saved.' }], isError: false });
  assert.deepEqual(result.ledger, [{ tool: 'write_file', ok: true, bytes: 6, checked: 'unavailable' }]);
});

test('setup requires a boolean flag and retains the workspace hard-link guard', t => {
  for (const feedback of [undefined, null, 1, 'true']) invoke(t, [save(fixed)], { feedback, invalid: true });
  invoke(t, [save(fixed)], { feedback: true, invalid: true, linked: true });
});
