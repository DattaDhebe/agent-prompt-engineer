import test from 'node:test';
import assert from 'node:assert/strict';
import { protocol } from '../eval/agent/guided/run.mjs';
import { prepare } from '../eval/agent/guided/transport.mjs';
import { probes } from '../eval/agent/guided/mock.mjs';
import { decision, inspectSelection } from '../eval/agent/guided/audit.mjs';
import { guidance, names } from '../eval/agent/workspace/client.mjs';
import { guideFor } from '../profiles/guide.mjs';

test('the schedule compares each new task once per setup, client and repeat', async () => {
  const study = await protocol();
  assert.equal(study.items.length, 24);
  assert.equal(study.blocks.length, 12);
  for (const agent of ['codex', 'claude']) {
    const orders = new Set();
    for (const repeat of [1, 2, 3]) {
      const [first, second] = study.blocks.filter(t => t.agent === agent && t.repeat === repeat);
      assert.deepEqual([first.arm, second.arm].sort(), ['baseline', 'optimized']);
      assert.deepEqual(first.schedule, second.schedule);
      const ids = first.schedule.map(r => r.id);
      orders.add(ids.join(','));
      assert.deepEqual(ids.sort(), study.items.map(r => r.id).sort());
    }
    assert.equal(orders.size, 3);
  }
  for (const item of study.items) assert.equal(item.selected, guideFor(item.request)?.topic ?? null);
});

test('a wrong guide or a changed control vetoes deployment without changing the cost report', () => {
  const rows = Array.from({ length: 80 }, (_, i) => {
    const [request, topic] = probes[Math.min(4, Math.floor(i / 10))];
    return { request: request + ' ' + i, topic };
  });
  const result = { qualifies: { codex: true, claude: false }, results: {} };
  assert.equal(inspectSelection(rows).eligible, true);
  for (const i of [0, 40]) {
    const changed = structuredClone(rows);
    changed[i].request = probes[1][0] + ' 98';
    const selection = inspectSelection(changed);
    assert.equal(selection.eligible, false);
    assert.equal(selection.tally[i ? 'controls' : 'code'].wrong, 1);
    const gated = decision({ selection }, result);
    assert.deepEqual(gated.qualifies, { codex: false, claude: false });
    assert.equal(gated.results, result.results);
    assert.equal(result.qualifies.codex, true);
  }
  assert.throws(() => inspectSelection(rows.slice(1)));
  assert.throws(() => inspectSelection(rows.fill(rows[2])));
});

test('preserve the request, tools and original instructions and verify a selected role exactly once', () => {
  for (const agent of ['codex', 'claude']) {
    for (const [request, topic] of probes) {
      const role = guideFor(request)?.role ?? 'Standard';
      const message = (role, text) => ({ type: 'message', role, content: [
        { type: agent === 'codex' ? 'input_text' : 'text', text },
      ] });
      const messages = [guidance, request].map(text => message('user', text));
      const packet = text => agent === 'codex' ? {
        input: [message('developer', text), ...messages],
        tools: [{ type: 'namespace', name: 'mcp__repo', tools: names.map(name => ({ type: 'function', name })) }],
      } : { system: text, messages, tools: names.map(name => ({ name: 'mcp__repo__' + name })) };
      const a = prepare(agent, 'baseline', request, packet('Standard'), 0);
      const b = prepare(agent, 'optimized', request, packet(role), 0);
      assert.equal(a.hash, b.hash);
      assert.deepEqual(a.body.tools, b.body.tools);
      if (!topic) assert.deepEqual(a.body, b.body);
      else {
        for (const [arm, text] of [['baseline', role], ['optimized', 'Standard'], ['optimized', role + role]]) {
          assert.throws(() => prepare(agent, arm, request, packet(text), 0));
        }
      }
    }
  }
});
