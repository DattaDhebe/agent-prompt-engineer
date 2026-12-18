import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { types } from 'node:util';
import vm from 'node:vm';
import { crc32 } from 'node:zlib';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const context = { TextEncoder };
vm.runInNewContext(read('docs/workbench.js'), context);
const { codingSetupFor, practiceFiles, practiceZip } = context;

// Walk both sets of ZIP headers and account for every byte, including nested paths.
function unpack(bytes) {
  assert.ok(types.isUint8Array(bytes));
  const zip = Buffer.from(bytes);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt32LE(end + 4), 0);
  assert.equal(zip.readUInt16LE(end + 20), 0);
  const count = zip.readUInt16LE(end + 10);
  assert.equal(zip.readUInt16LE(end + 8), count);
  const start = zip.readUInt32LE(end + 16);
  assert.equal(start + zip.readUInt32LE(end + 12), end);
  const files = {};
  let local = 0;
  let entry = start;
  for (let i = 0; i < count; i++) {
    assert.equal(zip.readUInt32LE(entry), 0x02014b50);
    assert.equal(zip.readUInt32LE(entry + 42), local);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    assert.deepEqual(zip.subarray(entry + 6, entry + 32), zip.subarray(local + 4, local + 30));
    assert.equal(zip.readUInt16LE(local + 6), 0x800);
    assert.equal(zip.readUInt16LE(local + 8), 0);
    assert.equal(zip.readUInt16LE(local + 28), 0);
    assert.equal(zip.readUInt16LE(entry + 32), 0);
    const length = zip.readUInt16LE(local + 26);
    const name = zip.toString('utf8', local + 30, local + 30 + length);
    assert.equal(zip.toString('utf8', entry + 46, entry + 46 + length), name);
    assert.ok(!Object.hasOwn(files, name));
    const size = zip.readUInt32LE(local + 22);
    assert.equal(zip.readUInt32LE(local + 18), size);
    const data = zip.subarray(local + 30 + length, local + 30 + length + size);
    assert.equal(zip.readUInt32LE(local + 14), crc32(data), name);
    files[name] = data.toString('utf8');
    local += 30 + length + size;
    entry += 46 + length;
  }
  assert.equal(local, start);
  assert.equal(entry, end);
  return files;
}

test('all 12 offline practice ZIPs contain two exact exercises and only the selected instructions', () => {
  const options = read('docs/index.html').split('id="codingAgent">')[1].split('</select>')[0];
  const choices = [...options.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(choices).size, 12);
  const save = read('examples/save-button/save.mjs');
  const check = read('examples/save-button/check.mjs');
  const rule = read('profiles/coding.md');
  for (const agent of choices) {
    const expected = {
      'standard/save.mjs': save, 'standard/check.mjs': check,
      'ape/save.mjs': save, 'ape/check.mjs': check,
    };
    if (agent === 'custom') expected['project-rule.txt'] = rule;
    else for (const { path } of codingSetupFor(agent).downloads) expected['ape/' + path] = rule;
    assert.deepEqual({ ...practiceFiles(agent) }, expected, agent);
    const bytes = practiceZip(agent);
    assert.deepEqual(unpack(bytes), expected, agent);
    assert.deepEqual(bytes, practiceZip(agent), agent);
  }
});

test('invalid or coercible practice targets cannot supply an archive path', () => {
  for (const invalid of ['../all', 'custom/extra', 'constructor', '__proto__', '', null, undefined, ['codex']]) {
    assert.throws(() => practiceZip(invalid), /Unknown coding agent/);
  }
});
