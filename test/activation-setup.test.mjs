import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyRequest } from '../scripts/check-setup.mjs';

const rule = 'Check constraints.\nVerify the change.';
const shared = 'Keep the exported cart functions compatible.';
const own = 'Leave the existing currency labels alone.';
const request = 'Fix total in cart.js so an empty cart returns zero.';

for (const agent of ['codex', 'claude']) {
  test(agent + ' activation requires one rule, intact project context, coding tools and an unchanged request', () => {
    const codex = agent === 'codex';
    const key = codex ? 'input' : 'messages';
    const guide = { text: [shared, rule, ...(codex ? [] : [own])].join('\n').replaceAll('\n', '\r\n') };
    const ask = { text: request };
    const user = (...content) => ({ role: 'user', content });
    const packet = {
      model: 'qwen2.5-coder:7b',
      [key]: codex ? [user(guide), user(ask)] : [user(guide, ask)],
      tools: (codex ? ['exec_command'] : ['Read', 'Edit']).map(name => ({ name })),
    };
    const check = value => verifyRequest(value, agent, rule, true, true);
    check(packet);
    for (const change of [
      { system: [{ text: rule }] },
      { instructions: request },
      { previous_response_id: 'prior-session' },
      { tools: packet.tools.slice(0, -1) },
      { [key]: [user(guide, { text: request + ' Extra instructions.' })] },
      { [key]: [user({ text: shared }, ask)] },
      { [key]: [user({ text: rule }, ask)] },
      { [key]: [user({ text: rule + '\n' + shared + (codex ? '\n' + own : '') }, ask)] },
      { [key]: [{ role: 'assistant', content: [] }, ...packet[key]] },
    ]) assert.throws(() => check({ ...packet, ...change }), assert.AssertionError);
  });
}
