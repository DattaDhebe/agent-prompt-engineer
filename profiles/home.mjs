import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const roots = new WeakMap();

// Each invocation owns a new private parent. Only the child pathname repeats.
// The client removes the whole child in finally, exactly as on a normal call.
export async function withHomeSlot(work) {
  const root = await mkdtemp(join(tmpdir(), 'ape-slot-'));
  const token = Object.freeze({});
  roots.set(token, root);
  try {
    return await work(token);
  } finally {
    roots.delete(token);
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

export async function freshHome(token) {
  const root = roots.get(token);
  if (!root) throw new Error('Expected an active isolated home.');
  const home = join(root, 'home');
  // No recursive mkdir. An occupied path, even one left by a failed cleanup,
  // must never be shared, inherited, or treated as a valid session.
  await mkdir(home, { mode: 0o700 });
  return home;
}
