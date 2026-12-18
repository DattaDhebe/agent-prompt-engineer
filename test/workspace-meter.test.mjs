import assert from 'node:assert/strict';
import test from 'node:test';
import { meter } from '../eval/agent/workspace/meter.mjs';

const frame = (type, fields = {}) => 'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n';
const expected = { input: 70, output: 8, cacheRead: 30, cacheWrite: 0, extraCost: 0 };
const response = { object: 'response', id: 'resp_1', status: 'completed', usage: {
  input_tokens: 100, input_tokens_details: { cached_tokens: 30 }, output_tokens: 8, total_tokens: 108,
} };
const created = frame('response.created', { response: { id: 'resp_1', status: 'in_progress' } });
const completed = frame('response.completed', { response });
const start = (usage = { input_tokens: 70, cache_read_input_tokens: 30, output_tokens: 1 }) =>
  frame('message_start', { message: { type: 'message', id: 'msg_1', role: 'assistant', usage } });
const delta = (usage = { output_tokens: 8 }, stop_reason = 'tool_use') =>
  frame('message_delta', { delta: { stop_reason }, usage });
const stop = frame('message_stop');

function read(agent, body) {
  const m = meter(agent);
  for (const chunk of Array.isArray(body) ? body : [body]) m.push(chunk);
  return m.finish();
}

function split(text) {
  return Array.from(Buffer.from(text.replaceAll('\n', '\r\n')), byte => Uint8Array.of(byte));
}

test('Codex tool call chunks survive split UTF-8 and CRLF, cache hits are counted once', () => {
  const item = { type: 'function_call', name: 'search', arguments: '{"query":"✓"}' };
  const input = ': hello\n\n' + created + frame('response.output_item.added', { item }) +
    frame('response.function_call_arguments.delta', { delta: item.arguments }) +
    frame('response.output_item.done', { item }) + completed + 'data: [DONE]\n\n';
  assert.deepEqual(read('codex', split(input)), expected);
  assert.deepEqual(read('codex', completed), expected);
  assert.deepEqual(read('codex', 'data: ' + JSON.stringify({ type: 'response.completed', response }) +
    '\n\n'), expected);
});

test('Claude counts cumulative deltas once and separates fresh, cached and written input', () => {
  const body = frame('ping') + start({ input_tokens: 70, cache_read_input_tokens: 30,
    cache_creation_input_tokens: 5, output_tokens: 1 }) + frame('content_block_start', {
    index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: {} },
  }) + frame('content_block_delta', {
    index: 0, delta: { type: 'input_json_delta', partial_json: '{"path":"Résumé.md"}' },
  }) + frame('content_block_stop', { index: 0 }) + delta({ output_tokens: 4 }, null) +
    delta({ output_tokens: 8, input_tokens: 70, cache_read_input_tokens: 30 }) + stop;
  assert.deepEqual(read('claude', split(body)), { ...expected, cacheWrite: 5 });
  assert.deepEqual(read('claude', start({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 }) +
    delta({ input_tokens: 70, cache_read_input_tokens: 30, output_tokens: 8 }) + stop), expected);
  assert.deepEqual(read('claude', start({ input_tokens: 70, output_tokens: 1 }) + delta() + stop),
    { ...expected, cacheRead: 0 });
});

test('JSON fallback uses provider-specific cache semantics even for a full prefix hit', () => {
  const json = JSON.stringify({ ...response, usage: { ...response.usage, cached_input_tokens: 30 } }, null, 2);
  assert.deepEqual(read('codex', split(json)), expected);
  assert.deepEqual(read('codex', JSON.stringify({ ...response, usage: { ...response.usage,
    input_tokens_details: { cached_tokens: 100 } } })), { ...expected, input: 0, cacheRead: 100 });
  const message = { type: 'message', stop_reason: 'end_turn', usage: { input_tokens: 0,
    cache_read_input_tokens: 30, cache_write_input_tokens: 12, output_tokens: 8 } };
  assert.deepEqual(read('claude', split(JSON.stringify(message, null, 2))),
    { ...expected, input: 0, cacheWrite: 12 });
});

test('a metered length limit or terminal delta survives a client exit, provisional usage does not', () => {
  const limited = { ...response, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } };
  assert.deepEqual(read('codex', frame('response.incomplete', { response: limited })), expected);
  assert.deepEqual(read('claude', start() + delta()), expected);
  assert.throws(() => read('claude', start() + delta({ output_tokens: 8 }, null)));
  assert.throws(() => read('claude', start() + stop));
  assert.throws(() => read('codex', created));
});

test('duplicate, ambiguous and malformed measurements cannot be billed', () => {
  const bad = [
    { cached_input_tokens: 31 }, { cache_read_input_tokens: 29 }, { input_tokens_details: undefined },
    { input_tokens_details: { cached_tokens: 101 } }, { output_tokens: 0 }, { input_tokens: 0 },
    { input_tokens: '100' }, { output_tokens: null }, { total_tokens: 100 }, { cache_write_input_tokens: -1 },
    { output_tokens: 1.1 }, { cache_creation_input_tokens: 2, cache_write_input_tokens: 3 },
    { input_tokens: Number.MAX_SAFE_INTEGER, total_tokens: undefined },
  ];
  for (const body of [completed + completed, completed.trimEnd(), completed + 'data: {',
    frame('response.failed') + completed, created + frame('response.completed', {
      response: { ...response, id: 'another' },
    }), completed.replace('event: response.completed', 'event: response.error'),
    frame('response.completed', { response: { ...response, status: 'failed' } }),
    ...bad.map(fields => JSON.stringify({ ...response, usage: { ...response.usage, ...fields } })),
  ]) assert.throws(() => read('codex', body), /provider usage/);
  for (const body of [start() + start() + delta(), start() + delta() + delta(), start() + delta() + stop + stop,
    start() + frame('error'), start() + delta({ input_tokens: 90, output_tokens: 8 }),
    start() + delta({ output_tokens: 15 }, null) + delta(), delta() + stop,
    start() + delta({ cache_read_input_tokens: 32, output_tokens: 8 }), start() + delta({ output_tokens: 0 }),
    start({ input_tokens: 0 }) + delta(), start() + delta({ output_tokens: 2, cache_write_input_tokens: null }),
    start() + delta({}), start() + delta() + frame('error'),
  ]) assert.throws(() => read('claude', body), /provider usage/);
});

test('invalid streams drain without leaking parser text, one response per meter', () => {
  for (const chunk of [Buffer.of(0xff), 'data: private synthetic text\n\n', 'x'.repeat(2 ** 20 + 1)]) {
    const m = meter('codex');
    m.push(chunk);
    m.push(completed);
    assert.throws(() => m.finish(), { message: 'Missing or inconsistent provider usage.' });
  }
  const m = meter('codex');
  m.push(completed);
  assert.deepEqual(m.finish(), expected);
  assert.throws(() => m.finish());
  assert.throws(() => m.push(completed));
  assert.throws(() => meter('other'));
  assert.throws(() => read('claude', completed));
  assert.throws(() => read('codex', start() + delta() + stop));
});
