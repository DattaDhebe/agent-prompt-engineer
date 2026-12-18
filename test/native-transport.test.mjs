import test from 'node:test';
import assert from 'node:assert/strict';
import { taskAdvice, prefix } from '../profiles/task-hook.mjs';
import { prepare } from '../eval/agent/native/transport.mjs';
import { guidance, names } from '../eval/agent/workspace/client.mjs';

const request = 'Read cafe/menu.csv and list prices as JSON. Return only one JSON object with fields soup and tea.';
const choice = taskAdvice(request);
const message = (role, text) => ({ role, type: 'message', content: [{ type: 'input_text', text }] });
const tools = [{ type: 'namespace', name: 'mcp__repo', tools: names.map(name => ({ name })) }];
const start = [message('developer', 'Local role'), message('user', guidance), message('user', request)];
const extra = message('developer', choice.text);
const adapt = (input, arm = 'optimized') => prepare('codex', arm, request, { input, tools }, 0);

test('only the exact native reminder follows trusted Codex instructions on local Qwen', () => {
  const packet = [...start, extra];
  const before = structuredClone(packet);
  const call = adapt(packet);
  assert.ok(choice.fromFile);
  assert.equal(call.body.instructions, 'Local role\n\n' + choice.text);
  assert.deepEqual(call.body.input, start.slice(1));
  assert.equal(call.hash, adapt(start, 'baseline').hash);
  assert.equal(call.body.temperature, 0);
  assert.equal(call.body.max_output_tokens, 2048);
  assert.deepEqual(packet, before);
  assert.throws(() => adapt(packet, 'baseline'));
  assert.throws(() => adapt(start));
});

test('an unexpected message or altered guide cannot become trusted context', () => {
  for (const tail of [[extra, extra], [{ ...extra, role: 'user' }],
    [message('developer', prefix + 'different text')], [{ ...extra, extra: 'not allowed' }],
    [{ ...extra, content: [...extra.content, ...extra.content] }], [message('assistant', 'response'), extra]]) {
    assert.throws(() => adapt([...start, ...tail]));
  }
  const duplicate = [...start, extra];
  duplicate[1] = message('user', guidance + choice.text);
  assert.throws(() => adapt(duplicate));
});

test('a fallback request reaches the local model unchanged through either setup', () => {
  const prompt = 'Fix it later.';
  const input = [...start.slice(0, 2), message('user', prompt)];
  const build = arm => prepare('codex', arm, prompt, { input, tools }, 0);
  assert.deepEqual(build('baseline'), build('optimized'));
});
