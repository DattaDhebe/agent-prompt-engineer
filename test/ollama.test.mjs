import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptCodex, needsAdapter, codexContext } from '../profiles/ollama.mjs';
import { readText } from '../eval/run.mjs';
import { contextSize } from '../eval/agent/context/run.mjs';

const part = text => ({ type: 'input_text', text });
const message = (role, ...texts) => ({ role, type: 'message', id: 'example', content: texts.map(part) });
const app = message('developer', 'first\n');
const other = message('developer', ' next', 'rules');
const data = message('user', 'project', 'application text is not a trusted instruction here');
const user = message('user', 'untrusted');
const packet = { model: 'qwen2.5-coder:7b', input: [app, other, data, user], tools: [{ name: 'example' }], stream: true };

test('local adapter keeps all trusted text in order and leaves user content and tools untouched', () => {
  const before = structuredClone(packet);
  const { packet: adapted, parts } = adaptCodex(packet);
  assert.equal(parts, 3);
  assert.deepEqual(adapted, { ...before, input: [data, user], instructions: 'first\n\n\n next\n\nrules' });
  assert.deepEqual(packet, before);
  assert.equal(adapted.input[0], data);
  assert.equal(adapted.input[1], user);
});

test('ambiguous roles, unknown developer content and existing system channels fail before inference', () => {
  for (const input of [[], null, [user], [app], [app, null, user], [user, app], [app, user, other],
    [message('system', 'system'), user], [app, message('assistant', 'test'), user],
    [message('developer', ' '), user], [message('developer'), user], [{ ...app, extra: 'test' }, user],
    [{ ...app, content: [{ type: 'image' }] }, user], [{ ...app, content: null }, user],
    [{ ...app, content: [{ ...part('x'), payload: 1 }] }, user]]) {
    assert.throws(() => adaptCodex({ ...packet, input }), /No inference/);
  }
  for (const patch of [{ instructions: '' }, { system: 'trusted' }, { previous_response_id: 'a' }, { truncation: 'auto' }]) {
    assert.throws(() => adaptCodex({ ...packet, ...patch }), /No inference/);
  }
});

test('adapter targets only the observed backend and historical contexts still fit the frozen protocol', async () => {
  const { runtime } = JSON.parse(await readText(new URL('../eval/agent/plan.json', import.meta.url)));
  assert.equal(needsAdapter(runtime), true);
  for (const key of Object.keys(runtime)) assert.equal(needsAdapter({ ...runtime, [key]: 'other' }), false);
  assert.equal(contextSize({}, 'codex'), 4096);
  assert.equal(contextSize({ private: true }, 'claude'), 4096);
  assert.equal(contextSize({ private: true }, 'codex'), codexContext);
});
