import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { session, verifyActivation, withProject } from '../../../scripts/check-setup.mjs';
import { needsSource, reminder } from '../../../profiles/file-cue.mjs';
import { listHooks } from './list.mjs';

const digest = '4c63125971045976535ea6da669616a07dec8763a161aa3adbaae4e57b0cf84d';
const positive = 'Read fixtures/rooms.csv and list the rooms that are still open.';
const negative = 'Do not open fixtures/rooms.csv. Give me a plan for checking the list later.';
const existing = 'Keep the original room identifiers.';
const encode = JSON.stringify;
const create = { flag: 'wx', mode: 0o600 };

// Synthetic tests only. No path, script, hook or command is accepted from
// the CLI or a checkout being tested. Each run starts under mkdtemp.
async function trial(agent, prompt, approved, expected) {
  await withProject(async ({ cwd, root }) => {
    const home = join(root, 'home');
    const filename = agent === 'codex' ? 'AGENTS.md' : 'CLAUDE.md';
    await writeFile(join(cwd, filename), existing + '\n', create);
    await mkdir(join(cwd, 'fixtures'));
    await writeFile(join(cwd, 'fixtures', 'rooms.csv'), 'id,status\nROOM_FIXTURE_3,open\n', create);

    const source = await readFile(new URL('../../../profiles/file-cue.mjs', import.meta.url));
    if (createHash('sha256').update(source).digest('hex') !== digest) throw new Error('Unexpected hook source.');
    const script = join(root, 'file-cue.mjs').replaceAll('\\', '/');
    if (!/^(?:[a-z]:)?\/[a-z0-9_./ -]+$/i.test(script)) throw new Error('Unsupported test path.');
    await writeFile(script, source, create);
    const dir = join(cwd, agent === 'codex' ? '.codex' : '.claude');
    await mkdir(dir);
    const file = join(dir, agent === 'codex' ? 'hooks.json' : 'settings.json');
    const command = 'node --permission --allow-fs-read="' + script + '" "' + script + '"';
    const settings = encode({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command, timeout: 5 }] }] } });
    await writeFile(file, settings, create);

    async function fixture(env) {
      // Use the isolated home created by session(). Model the reviewed
      // state for one exact synthetic definition. Reject any other hooks.
      assert.equal(env.CODEX_HOME, home);
      const config = join(home, 'config.toml');
      const project = '[projects.' + encode(cwd) + ']\ntrust_level = "trusted"\n';
      await writeFile(config, project, create);
      const hooks = await listHooks(cwd, env);
      assert.equal(hooks.length, 1, 'Expected one project hook.');
      const [hook] = hooks;
      assert.ok(hook.enabled && !hook.isManaged && hook.source === 'project' &&
        hook.eventName === 'userPromptSubmit' && hook.trustStatus === 'untrusted' &&
        hook.handlerType === 'command' && hook.command === command && hook.timeoutSec === 5 &&
        !hook.async && relative(file, hook.sourcePath) === '' && hook.key && hook.currentHash,
      'Unexpected synthetic hook metadata.');
      if (!approved) return;
      assert.ok((await readFile(script)).equals(source) && (await readFile(file, 'utf8')) === settings);
      const reviewed = '[hooks.state.' + encode(hook.key) + ']\ntrusted_hash = ' + encode(hook.currentHash) + '\n';
      await writeFile(config, project + reviewed, { flag: 'r+' });
      const after = await listHooks(cwd, env);
      assert.ok(after.length === 1 && after[0].trustStatus === 'trusted' &&
        after[0].key === hook.key && after[0].currentHash === hook.currentHash, 'Unexpected review status.');
    }

    await session(cwd, home, agent, packet => {
      const count = verifyActivation(packet, agent, prompt, existing, 1);
      assert.equal(count(reminder), Number(expected), 'Unexpected file reminder count.');
      assert.equal(count('ROOM_FIXTURE_3'), 0, 'Document was attached before the first turn.');
    }, prompt, agent === 'codex' ? fixture : undefined);
  });
}

export async function checkTurn(agent, prompt) {
  if (!['codex', 'claude'].includes(agent) || typeof prompt !== 'string' || !prompt || prompt.length > 2048) {
    throw new Error('Invalid synthetic input.');
  }
  const selected = needsSource(prompt);
  await trial(agent, prompt, true, selected);
  return selected;
}

export async function verifyHooks() {
  assert.ok(needsSource(positive) && !needsSource(negative));
  await trial('codex', positive, false, false);
  console.log('Codex skipped the unreviewed hook.');
  for (const agent of ['codex', 'claude']) {
    await trial(agent, positive, true, true);
    console.log(agent, 'one reminder and intact project instructions.');
    await trial(agent, negative, true, false);
    console.log(agent, 'negative control unchanged.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await verifyHooks();
