import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { project as native } from '../checked/client.mjs';
import { validInventory } from '../../../profiles/approved-files.mjs';
import { loadLinked, selectLinked } from '../../../profiles/linked-file.mjs';

// The frozen client hides its working directory. Mirror the same synthetic
// files once, with the same bytes, before starting an eligible session.
// Neither the expected source nor the workload label enters selection.
async function snapshot({ files, request }) {
  const names = Object.keys(files);
  if (!validInventory(names)) throw new Error('Unexpected synthetic inventory.');
  const path = selectLinked(request, names);
  if (!path) return null;
  const root = await mkdtemp(join(await realpath(tmpdir()), 'ape-linked-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      const file = join(root, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text, { flag: 'wx' });
    }
    const ref = await loadLinked(root, request, names);
    if (ref?.path !== path || ref.text !== files[path]) throw new Error('Could not validate approved source.');
    return ref;
  } finally {
    await rm(root, { force: true, recursive: true, maxRetries: 3 });
  }
}

export async function project({ agent, arm, item }, work) {
  const ref = arm === 'optimized' ? await snapshot(item) : null;
  // Reuse the short native role without activating feedback on save.
  const result = await native({ agent, arm: arm === 'optimized' ? 'short' : arm, item }, run => work(run, ref));
  return { ...result, reference: ref ? { path: ref.path, bytes: Buffer.byteLength(ref.text) } : null };
}
