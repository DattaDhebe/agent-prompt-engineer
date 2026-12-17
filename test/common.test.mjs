import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol, source } from '../eval/agent/common/run.mjs';
import { validateUsage } from '../eval/agent/common/client.mjs';
import { choosePacket, commonRole } from '../eval/agent/common/role.mjs';

const study = await protocol();

test('the common role is fixed before any task and independent of the task text', () => {
  const { plan, items, blocks } = study;
  assert.equal(blocks.length, 12);
  assert.equal(items.length, 24);
  assert.equal(items.flatMap(t => t.tests ?? []).length, 60);
  assert.equal(items.flatMap(t => t.rubric ?? []).length, 24);
  assert.equal(plan.repeats, 3);
  assert.equal(plan.uses, 200);
  assert.equal(typeof commonRole, 'string');
  assert.ok(commonRole.length < 650);
  for (const [i, block] of blocks.entries()) {
    assert.equal(block.schedule[0].request, plan.warmup);
    assert.equal(block.schedule.length, 25);
    assert.deepEqual(block.schedule, blocks[i - i % 2].schedule);
    assert.deepEqual(new Set(block.schedule.slice(1).map(t => t.id)), new Set(items.map(t => t.id)));
    assert.equal(block.repeat, Math.floor(i / 4) + 1);
    assert.notEqual(block.arm, blocks[i ^ 1].arm);
    assert.equal(block.agent, blocks[i ^ 1].agent);
  }
  assert.equal(new Set(blocks.map(b => b.schedule[1].id)).size, 3);
});

test('both common role arms use the same frozen clients, transport and cleanup', async () => {
  const stock = await source('../../../local.mjs');
  const lab = await source('transport.mjs');
  const section = (s, start, stop) => s.slice(s.indexOf(start), stop ? s.indexOf(stop, s.indexOf(start)) : undefined).trim();
  const before = s => section(s, 'function client(', 'export async function');
  assert.equal(before(stock), before(lab));
  const between = s => section(s, 'if (!request.trim())', 'if (turn) {');
  assert.equal(between(stock), between(lab));
  const after = s => section(s, 'let parts = 0;', 'async function main()');
  assert.equal(section(lab, 'let parts = 0;'), after(stock)
    .replace('&& !historical &&', '&&')
    .replace('else if (choice?.topic)', 'else if (packet !== original)')
    .replace('calls.push({ topic:', 'calls.push({ compact: packet !== original, topic:')
    .replace('150000', '300000').replace('180000', '330000')
    .replace("'./profiles/home.mjs'", "'../../../profiles/home.mjs'"));
});

test('unrecognized roles keep the original packet and cold setups require zero cached tokens', () => {
  for (const agent of ['claude', 'codex']) {
    const packet = { input: [{ role: 'developer', content: [{ text: 'Custom instructions' }] }] };
    const turn = { agent, packet, request: 'Example', runtime: study.plan.runtime };
    assert.equal(choosePacket(turn, study, true), packet);
    const row = { input: 5200, output: 7, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
    for (const compact of [true, false]) {
      validateUsage(agent, row, true, compact);
      for (const altered of [{ input: -1 }, { cacheRead: 1 }, { cacheWrite: 1 }, { output: 0 }, { extraCost: 1 }]) {
        assert.throws(() => validateUsage(agent, { ...row, ...altered }, true, compact));
      }
    }
  }
});
