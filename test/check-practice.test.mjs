import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkPractice } from '../scripts/check-practice.mjs';

const request = 'Fix the Save button so a double-click sends just one request. Let me retry if saving fails.';
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

for (const agent of ['codex', 'claude']) {
  test(agent + ' practice isolates two fresh projects and accepts only the intended activation', async () => {
    const codex = agent === 'codex';
    const key = codex ? 'input' : 'messages';
    const guide = codex ? 'AGENTS.md' : 'CLAUDE.md';
    const rule = await read('profiles/coding.md');
    const homes = new Set();
    // Replace the native session so the unit tests never launch a client or server.
    await checkPractice(agent, async (cwd, home, client, inspect, prompt) => {
      assert.equal(client, agent);
      assert.equal(prompt, request);
      assert.equal(dirname(home), dirname(cwd));
      assert.ok(!homes.has(home));
      await assert.rejects(access(home), { code: 'ENOENT' });
      homes.add(home);
      const ape = homes.size === 2;
      const names = ['save.mjs', 'check.mjs'];
      for (const name of names) {
        assert.equal(await readFile(join(cwd, name), 'utf8'), await read('examples/save-button/' + name));
      }
      if (ape) {
        names.push(guide);
        assert.equal(await readFile(join(cwd, guide), 'utf8'), rule);
      }
      assert.deepEqual((await readdir(cwd)).sort(), ['.git', ...names].sort());

      const user = (...content) => ({ role: 'user', content });
      const context = ape ? [{ text: rule }] : [];
      const ask = { text: request };
      const packet = {
        model: 'qwen2.5-coder:7b',
        [key]: codex && ape ? [user(...context), user(ask)] : [user(...context, ask)],
        tools: (codex ? ['shell_command'] : ['Read', 'Edit']).map(name => ({ name })),
      };
      inspect(packet);
      for (const change of [
        { system: [{ text: rule }] },
        { instructions: request },
        { previous_response_id: 'earlier' },
        { [key]: [{ role: 'assistant', content: [] }, ...packet[key]] },
        { [key]: [user(...context, { text: request + ' Please hurry.' })] },
        { tools: packet.tools.slice(0, -1) },
      ]) assert.throws(() => inspect({ ...packet, ...change }), assert.AssertionError);
      if (ape) assert.throws(() => inspect({ ...packet, [key]: [user(ask)] }), assert.AssertionError);
    });
    assert.equal(homes.size, 2);
    for (const home of homes) await assert.rejects(access(dirname(home)), { code: 'ENOENT' });
  });
}

test('practice rejects unsupported client and path values before attempting a session', async () => {
  for (const agent of ['both', 'custom', '../codex', ['claude'], undefined]) {
    await assert.rejects(checkPractice(agent, assert.fail), /Expected codex or claude/);
  }
});
