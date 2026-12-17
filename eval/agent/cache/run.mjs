import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { collect, protocol as mixed, source } from '../mixed/run.mjs';
import { withHomeSlot } from '../../../profiles/home.mjs';

export const cacheFile = agent => join(local, 'cache-' + agent + '.jsonl');
export const controlFile = join(local, 'cache-control-codex.jsonl');

export async function protocol() {
  const text = await source('../cache/plan.json');
  const { baseline, sources } = JSON.parse(text);
  const original = await mixed();
  if (original.planSha256 !== baseline) throw new Error('Different baseline.');
  for (const [path, hash] of Object.entries(sources)) {
    if (sha256(await source(path)) !== hash) throw new Error('Different cache controls ' + path);
  }
  return { original, stable: { ...original, planSha256: sha256(text) },
    control: { ...original, planSha256: sha256('codex-control\n' + text) } };
}

async function main() {
  const agent = process.argv[2];
  if (!['both', 'codex', 'claude', 'control'].includes(agent)) throw new Error('Use run.mjs both|control|codex|claude');
  const { stable, control } = await protocol();
  if (agent === 'control' || agent === 'both') {
    await collect(control, 'codex', { destination: controlFile });
    if (agent === 'control') return;
  }
  for (const client of agent === 'both' ? Object.keys(stable.plan.agents) : [agent]) {
    await withHomeSlot(slot => collect(stable, client, { slot, destination: cacheFile(client) }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
