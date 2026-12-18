import test from 'node:test';
import assert from 'node:assert/strict';
import { sawSource } from '../eval/agent/map/lookup.mjs';

const source = 'notes/current.txt';
const text = 'Header\r\nA.*B 42\r\n\r\nLast\r\n';
const files = { [source]: text, 'archive.txt': 'A.*B 99\nOther' };
const item = { source, files };
const read = { path: source };
const hits = 'archive.txt:1:A.*B 99\nnotes/current.txt:2:A.*B 42';

for (const agent of ['codex', 'claude']) {
  const codex = agent === 'codex';
  const body = (...parts) => codex ? { input: parts } : { messages: parts };
  const message = (role, block) => ({ role, content: [block] });
  const call = (args = read, tool = 'read_file', id = 'a') => {
    const name = 'mcp__repo__' + tool;
    return codex ? { type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) } :
      message('assistant', { type: 'tool_use', id, name, input: args });
  };
  const result = (output = text, id = 'a', extra = {}) => codex ?
    { type: 'function_call_output', call_id: id, output, ...extra } :
    message('user', { type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: output }], ...extra });
  const saw = (...parts) => sawSource(agent, body(...parts), item);

  test(agent + ' credits the exact source, including an editable code file and inclusive line ranges', () => {
    assert.equal(saw(call(), result()), true);
    assert.equal(saw(call({ ...read, start: 2, end: 2 }), result('A.*B 42')), true);
    assert.equal(saw(call({ ...read, end: 2 }), result('Header\nA.*B 42')), true);
    assert.equal(saw(call({ ...read, start: 2 }), result('A.*B 42\n\nLast')), true);
    assert.equal(saw(call({ ...read, start: 4, end: 10 }), result('Last')), true);
    const file = 'src/test.js', code = 'function solve(x) { return x; }';
    const task = { file, files: { [file]: code } };
    assert.equal(sawSource(agent, body(call({ path: file }), result(code)), task), true);
    assert.equal(sawSource(agent, body(call({ path: file }), result(code + ' ')), task), false);
  });

  test(agent + ' rejects invalid reads, mismatched content and empty or failed results', () => {
    for (const args of [null, [], {}, { path: 'current.txt' }, { path: 'archive.txt' }, { path: source.toUpperCase() },
      { ...read, extra: 1 }, { ...read, start: 0 }, { ...read, start: '1' }, { ...read, end: 2.5 },
      { ...read, end: null }, { ...read, start: 5 }, { ...read, start: 3, end: 2 }]) {
      assert.equal(saw(call(args), result()), false);
    }
    assert.equal(saw(call(), result('A.*B 42')), false);
    assert.equal(saw(call(), result('Prefix\n' + text)), false);
    assert.equal(saw(call({ ...read, start: 3, end: 3 }), result('')), false);
    assert.equal(saw(call(), result(text, 'a', codex ? { status: 'failed' } : { is_error: true })), false);
    assert.equal(sawSource(agent, body(call(), result()), { files }), false);
    assert.equal(sawSource(agent, body(call(), result()), { source, files: {} }), false);
  });

  test(agent + ' verifies literal, case-sensitive search hits with source paths and line numbers', () => {
    const search = query => call({ query }, 'search');
    assert.equal(saw(search('.*'), result(hits)), true);
    assert.equal(saw(search('42'), result('notes/current.txt:2:A.*B 42')), true);
    for (const query of ['', null, 'a.*b', '.*B.*', 'not present']) {
      assert.equal(saw(search(query), result(hits)), false);
    }
    assert.equal(saw(search('Other'), result('archive.txt:2:Other')), false);
    assert.equal(saw(search('none'), result('No matches.')), false);
    assert.equal(saw(search('42'), result('notes/current.txt:1:A.*B 42')), false);
    assert.equal(saw(search('42'), result('archive.txt:2:notes/current.txt:2:A.*B 42')), false);
    assert.equal(saw(call({ query: '.*', path: source }, 'search'), result(hits)), false);
  });

  test(agent + ' accepts native timing headers only on Codex output and keeps the exact payload', () => {
    const header = 'Wall time: 0.0031 seconds\nOutput:\n';
    assert.equal(saw(call(), result(header + text)), codex);
    assert.equal(saw(call({ query: '.*' }, 'search'), result(header + hits)), codex);
    for (const output of [header + text.trimEnd(), header + text + '\n', 'Note\n' + header + text,
      header + header + text, header.replace('0.0031', 'unknown') + text]) {
      assert.equal(saw(call(), result(output)), false);
    }
  });

  test(agent + ' requires a prior, uniquely paired tool call and ignores prompt or model text', () => {
    const list = call({}, 'list_files', 'b');
    const listing = result('archive.txt\n' + source, 'b');
    assert.equal(saw(call(), list, listing, result()), true);
    assert.equal(saw(call(), list, result(text, 'b'), result('archive.txt\n' + source)), false);
    assert.equal(saw(call(), result(text, 'b')), false);
    assert.equal(saw(call(), call(), result()), false);
    assert.equal(saw(call(), result(), result()), false);
    assert.equal(saw(result(), call()), false);
    assert.equal(saw(call()), false);
    assert.equal(saw(result()), false);
    assert.equal(saw(call(read, 'list_files'), result()), false);
    assert.equal(saw(call({ ...read, content: text }, 'write_file'), result(text)), false);
    for (const role of ['user', 'assistant']) {
      assert.equal(saw(call(), message(role, { type: 'text', text })), false);
      assert.equal(saw(message(role, { type: 'text', text: JSON.stringify([call(), result()]) })), false);
    }
    assert.equal(saw({ ...call(), role: 'user' }, result()), false);
    assert.equal(saw(call(), { ...result(), role: 'assistant' }), false);
  });

  test(agent + ' returns false for malformed fixtures, IDs and tool payloads', () => {
    for (const id of ['', null, 1, ' ']) assert.equal(saw(call(read, 'read_file', id), result(text, id)), false);
    const search = body(call({ query: '42' }, 'search'), result('notes/current.txt:2:A.*B 42'));
    for (const task of [null, { source, files: null }, { source, files: { ...files, 'extra.txt': {} } }]) {
      assert.equal(sawSource(agent, search, task), false);
    }
    assert.equal(sawSource(agent, null, item), false);
    assert.equal(sawSource('unknown', search, item), false);
    if (codex) {
      assert.equal(saw({ ...call(), arguments: '{' }, result()), false);
      assert.equal(saw({ ...call(), namespace: 'untrusted' }, result()), false);
      assert.equal(saw(call(), result([{ type: 'input_text', text }])), false);
    } else {
      assert.equal(saw(call(), result(text, 'a', { content: text })), true);
      for (const content of [null, [], [null], [{ type: 'image', text }], [{ type: 'text', text }, null]]) {
        assert.equal(saw(call(), result(text, 'a', { content })), false);
      }
    }
  });
}
