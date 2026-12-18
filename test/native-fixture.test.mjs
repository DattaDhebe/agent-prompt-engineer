import assert from 'node:assert/strict';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { withFixture } from '../eval/agent/native/fixture.mjs';

// These tests exercise setup and cleanup without launching either client.
test('native fixtures reuse paths, never files, environment or active sessions', async () => {
  let expired, previous;
  const answer = await withFixture(async open => {
    expired = open;
    await assert.rejects(open('other', 'baseline', () => {}), /Invalid/);
    await assert.rejects(open('codex', 'other', () => {}), /Invalid/);
    await assert.rejects(open('claude', 'baseline', async ({ cwd, home, root, env }) => {
      previous = root;
      assert.deepEqual(await readdir(cwd), ['.git']);
      assert.deepEqual(await readdir(home), []);
      for (const k of ['HOME', 'USERPROFILE', 'TEMP', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'APPDATA']) {
        assert.equal(env[k], home);
      }
      assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'local-only');
      assert.equal(env.OPENAI_API_KEY, undefined);
      assert.equal(env.ANTHROPIC_API_KEY, undefined);
      assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
      await writeFile(join(home, 'test'), 'a');
      await writeFile(join(cwd, 'test'), 'b');
      await assert.rejects(open('codex', 'baseline', () => {}), /single active/);
      throw new Error('Synthetic failure');
    }), /Synthetic failure/);
    await assert.rejects(stat(previous), { code: 'ENOENT' });
    return open('codex', 'baseline', async ({ cwd, home, root }) => {
      assert.equal(root, previous);
      assert.deepEqual(await readdir(cwd), ['.git']);
      assert.deepEqual(await readdir(home), ['config.toml']);
      assert.equal(await readFile(join(home, 'config.toml'), 'utf8'),
        '[projects.' + JSON.stringify(cwd) + ']\ntrust_level = "trusted"\n');
      return 'ok';
    });
  });
  assert.equal(answer, 'ok');
  await assert.rejects(stat(dirname(previous)), { code: 'ENOENT' });
  await assert.rejects(expired('codex', 'baseline', () => {}), /single active/);
});

test('the Claude fixture pins one constrained project hook outside the working tree', async () => {
  await withFixture(open => open('claude', 'optimized', async ({ cwd, home, root }) => {
    const script = join(root, 'task-hook.mjs').replaceAll('\\', '/');
    assert.deepEqual(await readFile(script), await readFile(new URL('../profiles/task-hook.mjs', import.meta.url)));
    const command = 'node --permission --allow-fs-read="' + script + '" "' + script + '"';
    assert.deepEqual(JSON.parse(await readFile(join(cwd, '.claude', 'settings.json'), 'utf8')),
      { hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command, timeout: 5 }] }] } });
    assert.deepEqual(await readdir(home), []);
  }));
});
