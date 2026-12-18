import test from 'node:test';
import assert from 'node:assert/strict';
import { inputDigest } from '../eval/agent/steady/stability.mjs';
import { withStableRoot } from '../eval/agent/steady/client.mjs';
import { prepare } from '../eval/agent/steady/transport.mjs';
import { guidance, names } from '../eval/agent/workspace/client.mjs';
import { steadyRole } from '../profiles/steady.mjs';

test('the stability check ignores transport identifiers, retains model bytes and never edits a packet', () => {
  const message = { id: 'm1', role: 'user', content: [{ type: 'input_text', text: 'Please fix this.' }] };
  const body = { input: [message], instructions: guidance, temperature: 0, metadata: { id: 1 } };
  const snapshot = structuredClone(body);
  const check = p => inputDigest('codex', p);
  assert.equal(check(body), check({ ...body, metadata: { id: 2 }, prompt_cache_key: 'next',
    client_metadata: {}, input: [{ ...message, id: 'm2' }] }));
  for (const patch of [{ instructions: guidance + ' ' }, { temperature: 1 }, { input: [] },
    { input: [{ ...message, content: [{ type: 'input_text', text: 'Changed' }] }] }]) {
    assert.notEqual(check(body), check({ ...body, ...patch }));
  }
  assert.deepEqual(body, snapshot);
  assert.throws(() => inputDigest('other', body));
});

test('each fresh session stays isolated, even on a failed preflight', async () => {
  await assert.rejects(withStableRoot(async () => {
    await assert.rejects(withStableRoot(async () => {}), /already active/);
    throw new Error('probe failed');
  }), /probe failed/);
  assert.equal(await withStableRoot(async () => 1), 1);
});

test('the local adapters keep unsupported requests unchanged and use the same sampling and tools', () => {
  const request = 'Fix the error in sort.js so the function returns an empty array for an empty list.';
  const build = (text, role) => ({
    system: role || 'Default role', tools: names.map(name => ({ name: 'mcp__repo__' + name })),
    messages: [{ role: 'user', content: [{ text: guidance }, { text }] }],
  });
  const adapt = (arm, packet, text = request) => prepare('claude', arm, text, packet, 0);
  const packet = build(request);
  const a = adapt('baseline', packet);
  const b = adapt('optimized', build(request, steadyRole(request).role));
  assert.equal(a.hash, b.hash);
  assert.equal(a.body.temperature, 0);
  assert.equal(b.body.temperature, 0);
  assert.equal(b.body.max_tokens, 2048);
  assert.equal(packet.temperature, undefined);
  assert.throws(() => adapt('optimized', packet), /guide/);
  assert.throws(() => adapt('baseline', { ...packet, temperature: 0.5 }), /temperature/);
  const vague = 'Do that.';
  assert.deepEqual(adapt('baseline', build(vague), vague), adapt('optimized', build(vague), vague));
});
