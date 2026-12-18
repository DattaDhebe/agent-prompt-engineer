import assert from 'node:assert/strict';
import test from 'node:test';
import { example, mock } from '../eval/agent/steady/mock.mjs';
import { gradeCode } from '../eval/agent/code-grade.mjs';

// Exercise the exact SSE dialogue offline. Native CLI, MCP and model calls
// are deliberately unavailable in these tests. The standalone mock uses
// the real clients and tools before any study begins.
function probe(agent, arm, fault = '') {
  const codex = agent === 'codex';
  const outputs = [];
  const ledger = [];
  const saves = [];
  const hash = 'a'.repeat(64);
  return {
    saves,
    async open({ item, agent: client, arm: setup }, work) {
      assert.equal(item, example);
      assert.equal(client, agent);
      assert.equal(setup, arm);
      const result = await work();
      if (fault === 'ledger') ledger[1].ok = true;
      return { result, tools: ledger, final: fault === 'unchanged' ? saves[0] : saves.at(-1) };
    },
    adapt(client, setup, request, packet, i) {
      assert.equal(client, agent);
      assert.equal(setup, arm);
      assert.equal(request, example.request);
      const body = structuredClone(packet);
      if (i === 4 && fault === 'discard') (codex ? body.input : body.messages[0].content).pop();
      return { body, hash: i === 4 && fault === 'hash' ? 'b'.repeat(64) : hash };
    },
    async connect({ limit }, handle) {
      assert.equal(limit, 5);
      for (let index = 0; index < limit; index++) {
        const packet = codex ? { input: outputs } : { messages: [{ role: 'user', content: outputs }] };
        const events = [];
        let ended = false, rejected = false;
        const res = {
          writeHead(status, headers) {
            assert.equal(status, 200);
            assert.equal(headers['content-type'], 'text/event-stream');
          },
          write(frame) {
            const [type, payload] = frame.trimEnd().split('\n');
            const event = JSON.parse(payload.slice('data: '.length));
            assert.equal(type, 'event: ' + event.type);
            events.push(event);
          },
          end() { ended = true; },
        };
        await handle({ packet, index, res, reject: () => { rejected = true; } });
        assert.equal(rejected, index === 4);
        assert.equal(ended, index < 4);
        if (rejected) {
          assert.equal(events.length, 0);
          break;
        }
        const item = codex ? events.at(-1).response.output[0] : events[1].content_block;
        const name = index % 2 ? 'check' : 'write_file';
        assert.equal(item.name, codex ? name : 'mcp__repo__' + name);
        if (codex) assert.equal(item.namespace, 'mcp__repo');
        const args = JSON.parse(codex ? events[2].delta : events[2].delta.partial_json);
        if (codex) assert.deepEqual(args, JSON.parse(item.arguments));
        if (name === 'check') assert.deepEqual(args, {});
        else {
          assert.equal(args.path, example.file);
          saves.push(args.content);
        }
        const text = name === 'write_file' ? 'Saved.' : index === 1
          ? 'FAIL public test 1 ' + JSON.stringify(example.publicTests[0]) : 'PASS 2 public tests.';
        ledger.push({ tool: name, ok: index !== 1, bytes: Buffer.byteLength(text) });
        const id = index === 1 && fault === 'id' ? 'unmatched' : codex ? item.call_id : item.id;
        const delivered = index === 1 && fault === 'early-pass' ? 'PASS 2 public tests.' : text;
        outputs.push(codex ? { type: 'function_call_output', call_id: id, output: delivered } :
          { type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: delivered }] });
      }
      return { count: limit, capped: fault === 'capped' };
    },
  };
}

for (const agent of ['codex', 'claude']) {
  test(agent + ' preflight delivers failing and passing checks in both setups', async () => {
    for (const arm of ['baseline', 'optimized']) {
      const driver = probe(agent, arm);
      assert.equal(await mock(agent, arm, driver), 'a'.repeat(64));
      assert.equal(driver.saves.length, 2);
      assert.equal(await gradeCode(driver.saves[0], example.publicTests), false);
      assert.equal(await gradeCode(driver.saves[1], example.publicTests), true);
    }
  });

  test(agent + ' preflight rejects delivery, tool and final state mismatches', async () => {
    for (const fault of ['id', 'early-pass', 'discard', 'hash', 'ledger', 'unchanged', 'capped']) {
      await assert.rejects(mock(agent, 'optimized', probe(agent, 'optimized', fault)),
        /tool result|tool hash|repair and check/);
    }
  });
}
