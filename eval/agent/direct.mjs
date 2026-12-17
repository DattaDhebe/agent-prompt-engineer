import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../run.mjs';
import { collect, protocol } from './collect.mjs';

const source = name => new URL('../../' + name, import.meta.url);
export async function direct() {
  const { plan } = await protocol('replication');
  const rule = await readText(source('profiles/direct.md'));
  const importer = await readText(source('CLAUDE.md'));
  if (rule !== plan.profile + '\n' || importer !== '@AGENTS.md\n') throw new Error('Direct profile changed.');
  return {
    identity: { profile: 'direct', rule: sha256(rule), importer: sha256(importer) },
    marker: plan.profile,
    async prepare(cwd) {
      await writeFile(join(cwd, 'AGENTS.md'), rule, { flag: 'wx' });
      await writeFile(join(cwd, 'CLAUDE.md'), importer, { flag: 'wx' });
    },
  };
}

// Resume in the frozen order. Checkpoints live outside the original suite.
async function replicate() {
  const profile = await direct();
  for (const arm of ['baseline', 'optimized']) {
    for (const agent of ['codex', 'claude']) {
      await collect(agent, arm, { suite: 'replication', ...(arm === 'optimized' ? profile : {}) });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  replicate().catch(error => { console.error(error.message); process.exitCode = 1; });
}
