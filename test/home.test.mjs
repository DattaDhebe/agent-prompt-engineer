import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { freshHome, withHomeSlot } from '../profiles/home.mjs';

test('fresh clients can reuse an address without sharing files or racing another call', async () => {
  let token, path;
  await withHomeSlot(async slot => {
    token = slot;
    path = await freshHome(slot);
    assert.deepEqual(await readdir(path), []);
    const example = join(path, 'previous-session');
    await writeFile(example, 'first');
    await assert.rejects(freshHome(slot), { code: 'EEXIST' });
    assert.equal(await readFile(example, 'utf8'), 'first');
    await rm(path, { recursive: true });
    const next = await freshHome(slot);
    assert.equal(next, path);
    assert.deepEqual(await readdir(next), []);
    await withHomeSlot(async other => {
      assert.notEqual(await freshHome(other), next);
    });
  });
  await assert.rejects(readdir(path), { code: 'ENOENT' });
  await assert.rejects(freshHome(token), /active isolated home/);
  await assert.rejects(freshHome({}), /active isolated home/);
});

test('an interrupted session removes its private parent and invalidates its token', async () => {
  let token, path;
  await assert.rejects(withHomeSlot(async slot => {
    token = slot;
    path = await freshHome(slot);
    await writeFile(join(path, 'config'), 'temporary');
    throw new Error('stopped');
  }), /stopped/);
  await assert.rejects(readdir(path), { code: 'ENOENT' });
  await assert.rejects(freshHome(token), /active isolated home/);
});
