// Optional activation check. The shared mock rejects the first inference request.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runInNewContext } from 'node:vm';
import { session, verifyActivation, withProject } from './check-setup.mjs';

const prompt = 'Fix the Save button so a double-click sends just one request. Let me retry if saving fails.';
const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');

export async function checkPractice(agent, run = session) {
  if (!['codex', 'claude'].includes(agent)) throw new Error('Expected codex or claude.');
  const guide = agent === 'codex' ? 'AGENTS.md' : 'CLAUDE.md';
  const [source, save, check, rule] = await Promise.all([
    'docs/workbench.js', 'examples/save-button/save.mjs', 'examples/save-button/check.mjs', 'profiles/coding.md',
  ].map(read));
  // practice-zip.test.mjs checks the ZIP bytes against this same browser mapping.
  // Never use archive paths for writes, even after verifying the contents.
  const files = runInNewContext(source + '\npracticeFiles(agent)', { agent });
  assert.deepEqual({ ...files }, {
    'standard/save.mjs': save, 'standard/check.mjs': check,
    'ape/save.mjs': save, 'ape/check.mjs': check, ['ape/' + guide]: rule,
  });
  const standard = { 'save.mjs': save, 'check.mjs': check };
  const ape = { ...standard, [guide]: rule };
  for (const project of [standard, ape]) {
    await withProject(async ({ cwd, root }) => {
      for (const [name, text] of Object.entries(project)) {
        await writeFile(join(cwd, name), text, { flag: 'wx' });
      }
      const inspect = packet => verifyActivation(packet, agent, prompt, rule.trimEnd(), Number(project === ape));
      await run(cwd, join(root, 'home'), agent, inspect, prompt);
      for (const [name, text] of Object.entries(project)) {
        assert.equal(await readFile(join(cwd, name), 'utf8'), text, 'Practice file changed.');
      }
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: { agent } } = parseArgs({ options: { agent: { type: 'string', default: 'both' } } });
  for (const client of agent === 'both' ? ['codex', 'claude'] : [agent]) {
    await checkPractice(client);
    console.log(client, 'received the same Save request with coding tools in both projects and the rule only in ape.');
  }
}
