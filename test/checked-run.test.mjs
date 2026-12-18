import test from 'node:test';
import assert from 'node:assert/strict';
import { protocol, readLedger } from '../eval/agent/checked/run.mjs';
import { classifyFailure } from '../eval/agent/checked/diagnose.mjs';
import { prepare } from '../eval/agent/checked/transport.mjs';
import { role } from '../eval/agent/desk/client.mjs';
import { names, guidance } from '../eval/agent/workspace/client.mjs';

test('a terminal provider error leaves a fixed category and no raw argument or usage data', () => {
  const frame = v => Buffer.from('data: ' + JSON.stringify(v) + '\n\n');
  for (const error of [{ message: 'invalid JSON string in tool call arguments (private)' }, 'tool arguments JSON']) {
    assert.equal(classifyFailure(frame({ type: 'response.failed', response: { error } })), 'tool-json');
    assert.equal(classifyFailure(frame({ type: 'error', error })), 'tool-json');
  }
  assert.equal(classifyFailure(frame({ type: 'error', error: { message: 'private' } })), 'provider-error');
  assert.equal(classifyFailure(frame({ type: 'response.completed' })), 'invalid-usage');
  assert.equal(classifyFailure(frame({ type: 'message_start', message: { usage: { input_tokens: 5 } } })), 'no-final');
  assert.equal(classifyFailure(frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' } })), 'invalid-usage');
  assert.equal(classifyFailure(Buffer.from('data: {bad json\n\n')), 'invalid-stream');
  assert.equal(classifyFailure(Buffer.from([255])), 'invalid-stream');
});

test('the same output allowance, project rules, tools and request reach all setups', () => {
  const request = 'Read the project notes.';
  for (const agent of ['codex', 'claude']) {
    const codex = agent === 'codex';
    const hashes = new Set();
    for (const arm of ['baseline', 'short', 'optimized']) {
      const instructions = arm === 'baseline' ? 'Existing role' : role;
      const message = (role, text) => ({ type: 'message', role, content: [{ type: codex ? 'input_text' : 'text', text }] });
      const user = [message('user', guidance), message('user', request)];
      const packet = codex ? { input: [message('developer', instructions), ...user],
        tools: [{ type: 'namespace', name: 'mcp__repo', tools: names.map(name => ({ name, type: 'function' })) }] } :
        { system: instructions, messages: user, tools: names.map(name => ({ name: 'mcp__repo__' + name })) };
      const { body, hash } = prepare(agent, arm, request, packet, 0);
      hashes.add(hash);
      assert.equal(body.instructions ?? body.system, instructions);
      assert.equal(body.max_output_tokens ?? body.max_tokens, 2048);
      assert.deepEqual(body.input ?? body.messages, user);
    }
    assert.equal(hashes.size, 1);
  }
});

test('the rotation matches all tasks with each setup in each position once', async () => {
  const { plan, items, blocks } = await protocol();
  assert.equal(plan.uses, 200);
  assert.equal(plan.output, 2048);
  assert.equal(items.length, 16);
  assert.equal(blocks.flatMap(b => b.schedule).length, 288);
  for (const agent of ['codex', 'claude']) {
    const positions = [new Set(), new Set(), new Set()];
    for (const repeat of [1, 2, 3]) {
      const group = blocks.filter(b => b.agent === agent && b.repeat === repeat);
      assert.equal(group.length, 3);
      for (const [i, block] of group.entries()) {
        assert.deepEqual(block.schedule, group[0].schedule);
        assert.deepEqual(new Set(block.schedule.map(t => t.id)), new Set(items.map(t => t.id)));
        positions[i].add(block.arm);
      }
    }
    for (const pos of positions) assert.deepEqual(pos, new Set(['baseline', 'short', 'optimized']));
  }
});

test('an unmetered call never receives a fabricated amount or disappears from the schedule', () => {
  const study = { planSha256: 'x', plan: { limit: 8 } };
  const header = { agent: 'codex', arm: 'short', repeat: 1 };
  const block = { ...header, schedule: [{ id: 'a' }, { id: 'b' }] };
  const charge = { input: 12, cacheRead: 2, cacheWrite: 0, output: 4, extraCost: 0 };
  const lines = [{ ...header, planSha256: 'x' }, { start: 'a' }, { charge },
    { id: 'a', status: 'unmetered', problem: 'tool-json' }, { start: 'b' }, { charge },
    { id: 'b', status: 'complete', tools: [], answer: 'ok' }, { complete: 'x' }];
  const parse = rows => readLedger(study, block, rows.map(x => JSON.stringify(x)).join('\n') + '\n');
  assert.deepEqual(parse(lines).trials[0], { ...lines[3], calls: [charge] });
  assert.throws(() => parse(lines.with(3, { ...lines[3], problem: 'sensitive detail' })));
  assert.throws(() => parse(lines.with(3, { ...lines[3], answer: 'invented' })));
  assert.throws(() => parse(lines.slice(0, -1)));
});
