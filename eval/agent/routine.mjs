import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readText, sha256 } from '../run.mjs';
import { collect, parseTurn, protocol } from './collect.mjs';
import { localModel, session } from './runtime.mjs';

const source = name => new URL('../../' + name, import.meta.url);
export async function routine() {
  const rule = await readText(source('profiles/routine.md'));
  const importer = await readText(source('CLAUDE.md'));
  return {
    identity: { profile: 'routine', rule: sha256(rule), importer: sha256(importer) },
    marker: rule.trim(),
    prepare(cwd) {
      const args = [fileURLToPath(source('install.mjs')), '--mode', 'routine', '--target', cwd];
      execFileSync(process.execPath, args);
      execFileSync(process.execPath, [...args, '--check']);
    },
  };
}

async function main() {
  const [agent, mode] = process.argv.slice(2);
  const profile = await routine();
  if (mode === '--probe') {
    const { plan } = await protocol();
    const { model } = await localModel(plan.runtime.model);
    const request = 'Return the first month of the year in English. Only the month name.';
    const { calls, stdout } = await session({ agent, model, request, ...profile });
    const answer = parseTurn(agent, stdout).answer;
    const loaded = calls.some(c => c.task && c.marker);
    console.log({ agent, loaded, answered: answer.trim() === 'January', calls: calls.length });
    if (!loaded) throw new Error('Missing profile in local agent request.');
    return;
  }
  if (mode !== undefined) throw new Error('Unexpected option.');
  await collect(agent, 'optimized', profile);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
