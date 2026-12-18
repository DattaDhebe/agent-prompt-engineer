import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readApproved, validInventory } from '../profiles/approved-files.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'ape-approved-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));
  const root = join(dir, 'example with spaces');
  await mkdir(join(root, 'docs'), { recursive: true });
  const path = 'docs/record.md';
  const file = join(root, path);
  await writeFile(file, 'Initial note\n');
  return { dir, root, file, path, read: () => readApproved(root, path, [path]) };
}

test('an inventory contains one to 64 distinct normalized source paths', () => {
  const names = Array.from({ length: 64 }, (_, i) => 'a/2026-01/books_2/' + i + '.csv');
  assert.equal(validInventory(names), true);
  assert.equal(validInventory(['a'.repeat(107) + '.md']), true);
  assert.equal(validInventory(['md', 'txt', 'text', 'csv', 'json', 'js', 'mjs'].map(x => 'path.' + x)), true);
  for (const invalid of [[], null, {}, 1, 'notes.md', new Array(1), [undefined], [23],
    new Proxy(['note.txt'], {}), [...names, 'z.txt'], ['a'.repeat(108) + '.md'],
    ['file.txt', 'file.txt'], ['file.txt', 'FILE.txt']]) {
    assert.equal(validInventory(invalid), false);
  }
});

test('one invalid or sensitive entry disables every lookup in the inventory', async t => {
  const { root, path } = await fixture(t);
  for (const invalid of [
    '../file.txt', './data.csv', '/file.txt', 'a//file.md', 'a/b/c/d/file.txt', '.hidden/file.md',
    'C:/user/record.md', 'file.csv:alternate', 'a\\file.js', 'a.md/b.txt', 'résumé.txt', 'data.md\n',
    'doc', 'setup.exe', 'a.env', 'a.md.js', 'NUL.txt', 'nul.txt', 'aux/record.md', 'lpt1.mjs',
    'docs/com9/a.md', 'credentials.json', 'private-key.txt', 'secrets/data.md', 'env.json',
    'auth.js', 'env-backup.txt', 'local-settings.json', 'api-keys.csv', 'docs/user-token.txt',
  ]) {
    const approved = [path, invalid];
    assert.equal(validInventory(approved), false, invalid);
    assert.equal(await readApproved(root, path, approved), null, invalid);
  }
});

test('the selected entry alone is read and text is returned byte for byte', async t => {
  const { root, file, path } = await fixture(t);
  const text = '\tRésumé 😀\r\n  価格  \n';
  await writeFile(file, text);
  assert.equal(await readApproved(root, path, [path, 'never-created.md']), text);
  assert.equal(await readApproved(root, path, ['elsewhere.md']), null);
  assert.equal(await readApproved(root, path, [path, path]), null);
  assert.equal(await readApproved(root, 'never-created.md', [path, 'never-created.md']), null);
  assert.equal(await readApproved('.', path, [path]), null);
  assert.equal(await readApproved(file, path, [path]), null);
  const dir = 'folder.md';
  await mkdir(join(root, dir));
  assert.equal(await readApproved(root, dir, [dir]), null);
});

test('the cap is 1536 UTF-8 bytes including any trailing newline', async t => {
  const { file, read } = await fixture(t);
  const boundary = 'é'.repeat(768);
  await writeFile(file, boundary);
  assert.equal(await read(), boundary);
  await writeFile(file, boundary + '\n');
  assert.equal(await read(), null);
});

test('invalid, invisible or empty content is withheld', async t => {
  const { file, read } = await fixture(t);
  for (const bad of ['', '\r\n\t ', Buffer.from([0xc3, 0x28]), Buffer.from([0xff, 0xfe, 65, 0]),
    '\ufeffstart', 'internal\ufeffmark', 'a\u0000b', 'a\u001bb', 'a\u007fb', 'a\u009fb',
    'a\u200bb', 'a\u200db', 'a\u202eb', 'a\u2066b', 'a\u2069b', 'a\u00adb', 'a\ufe0fb']) {
    await writeFile(file, bad);
    assert.equal(await read(), null);
  }
});

test('obvious credentials in otherwise approved documents fail closed', async t => {
  const { file, read } = await fixture(t);
  const sample = 'example'.repeat(4);
  for (const bad of ['-----BEGIN ' + 'RSA PRIVATE KEY-----', '-----BEGIN ' + 'PRIVATE KEY-----',
    '{"apiKey": "example"}', '{"accessToken": "example"}', 'clientSecret = "example"',
    'SERVICE_API_KEY = sample', 'password: sample', 'Authorization: Bearer sample',
    'bearer ' + sample, 'https://user:sample@example.invalid', 'sk-' + sample, 'gh' + 'p_' + sample,
    'github' + '_pat_' + sample, 'xoxb-' + sample, 'AKIA' + sample, 'eyJtest.payload.signature']) {
    await writeFile(file, 'Record\n' + bad + '\n');
    assert.equal(await read(), null);
  }
});

test('hard links, parent junctions and linked roots are denied even for in-project targets', async t => {
  const { dir, root, file, read } = await fixture(t);
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(join(root, 'docs'), join(root, 'alias'), type);
  const alternate = 'alias/record.md';
  assert.equal(await readApproved(root, alternate, [alternate]), null);
  const linked = join(dir, 'alternate');
  await symlink(root, linked, type);
  assert.equal(await readApproved(linked, 'docs/record.md', ['docs/record.md']), null);
  await link(file, join(dir, 'entry.md'));
  assert.equal(await read(), null);
});

test('a file symlink is not an approved regular file', async t => {
  const { root, file } = await fixture(t);
  const name = 'link.md';
  try { await symlink(file, join(root, name), 'file'); }
  catch (e) {
    if (e.code !== 'EPERM' || process.platform !== 'win32') throw e;
    t.skip('File symlink privilege unavailable. Junctions checked separately.');
    return;
  }
  assert.equal(await readApproved(root, name, [name]), null);
});
