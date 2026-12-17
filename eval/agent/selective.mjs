import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../run.mjs';
import { guidance, select } from '../../profiles/select.mjs';
import { collect } from './collect.mjs';

const source = name => new URL('../../profiles/' + name + '.mjs', import.meta.url);
export async function selective() {
  const identity = { profile: 'selective', selector: sha256(await readText(source('select'))),
    hook: sha256(await readText(source('submit'))) };
  return {
    variant: 'selective', identity,
    forRequest(agent, request) {
      const route = select(request);
      const marker = guidance(route);
      return { route, marker, async prepare(root) {
        // Only for fresh, isolated evaluation projects. Never change a user's
        // project file per request or implicitly trust a Codex command hook.
        if (agent === 'codex') {
          if (marker) await writeFile(join(root, 'AGENTS.md'), marker + '\n', { flag: 'wx' });
          return;
        }
        const dir = join(root, '.claude');
        await mkdir(dir);
        for (const file of ['select', 'submit']) await copyFile(source(file), join(dir, file + '.mjs'));
        const command = { type: 'command', command: 'node .claude/submit.mjs', timeout: 5 };
        const settings = { hooks: { UserPromptSubmit: [{ hooks: [command] }] } };
        await writeFile(join(dir, 'settings.json'), JSON.stringify(settings), { flag: 'wx' });
      } };
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  collect(process.argv[2], 'optimized', await selective()).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
