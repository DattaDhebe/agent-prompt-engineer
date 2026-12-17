import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../install.mjs', import.meta.url));
const rule = readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8').trim();
const names = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'];

function fixture(t) {
  const temp = realpathSync(tmpdir());
  const root = mkdtempSync(join(temp, 'ape-merge-'));
  const project = join(root, 'test project');
  mkdirSync(project);
  t.after(() => {
    assert.equal(dirname(realpathSync(root)), temp);
    assert.match(basename(root), /^ape-merge-[a-zA-Z0-9]+$/);
    rmSync(root, { recursive: true });
  });
  const file = name => join(project, name);
  const put = (name, value) => writeFileSync(file(name), value);
  const contents = name => readFileSync(file(name), 'utf8');
  const snapshot = () => Object.fromEntries(readdirSync(project).sort().map(name =>
    [name, lstatSync(file(name)).isFile() ? readFileSync(file(name)) : 'special']));
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [cli, '--target', project, ...args], { cwd: root, encoding: 'utf8' });
    if (result.error) throw result.error;
    assert.equal(result.status, status, result.stdout + result.stderr);
    return result;
  }
  function refuses(...args) {
    const before = snapshot();
    const result = run(1, ...args);
    assert.deepEqual(snapshot(), before);
    return result.stderr;
  }
  return { root, project, file, put, contents, run, snapshot, refuses };
}

test('merge and undo preserve every byte of existing instructions without sharing local rules', t => {
  const { file, put, contents, run, snapshot, refuses } = fixture(t);
  put('AGENTS.md', '\uFEFF# Local rules\r\n\r\nLeave the café site intact.  ');
  put('CLAUDE.md', 'Read the handbook.\n');
  put('GEMINI.md', 'Keep the headers.\r\n');
  const original = snapshot();
  const ino = lstatSync(file('AGENTS.md')).ino;
  refuses();
  assert.equal(run(0, '--merge', '--dry-run').stdout.match(/^Would append to /gm)?.length, 3);
  assert.deepEqual(snapshot(), original);
  run(0, '--mode', 'project', '--merge');
  const merged = snapshot();
  assert.deepEqual(Object.keys(merged), names);
  for (const name of names) {
    assert.deepEqual(merged[name].subarray(0, original[name].length), original[name]);
    assert.equal(contents(name).split(rule).length, 2);
    assert.doesNotMatch(contents(name), /@(?:\.\/)?AGENTS\.md/);
    if (name !== 'CLAUDE.md') assert.doesNotMatch(contents(name), /(?<!\r)\n/);
  }
  assert.equal(run(0, '--check').stdout.match(/^Compatible /gm)?.length, 3);
  assert.equal(run(0, '--merge').stdout.match(/^Unchanged /gm)?.length, 3);
  refuses();
  assert.equal(run(0, '--undo-merge', '--dry-run').stdout.match(/^Would restore /gm)?.length, 3);
  assert.deepEqual(snapshot(), merged);
  run(0, '--undo-merge');
  assert.deepEqual(snapshot(), original);
  assert.equal(lstatSync(file('AGENTS.md')).ino, ino);
  refuses('--undo-merge');
});

test('new agent files never import preexisting unrelated instructions', t => {
  const { put, contents, snapshot, run } = fixture(t);
  put('AGENTS.md', 'Project policy.\n' + rule);
  const original = snapshot();
  run(0, '--merge');
  assert.deepEqual(snapshot()['AGENTS.md'], original['AGENTS.md']);
  for (const file of names.slice(1)) {
    assert.ok(contents(file).includes(rule));
    assert.doesNotMatch(contents(file), /@/);
  }
  run(0, '--check');
  run(0, '--undo-merge');
  assert.deepEqual(snapshot(), original);
});

test('empty, BOM-only and missing are distinct, and a new guide allows the standard imports', t => {
  const { put, contents, snapshot, run } = fixture(t);
  for (const original of [null, '', '\uFEFF']) {
    if (original !== null) put('AGENTS.md', original);
    const before = snapshot();
    run(0, '--merge');
    assert.match(contents('CLAUDE.md'), /^@AGENTS\.md$/m);
    assert.match(contents('GEMINI.md'), /^@\.\/AGENTS\.md$/m);
    run(0, '--check');
    assert.equal(run(0, '--undo-merge', '--dry-run').stdout.match(/^Would remove /gm)?.length,
      original === null ? 3 : 2);
    run(0, '--undo-merge');
    assert.deepEqual(snapshot(), before);
  }
});

test('an active standalone rule or either spelling of the import is left alone', t => {
  const { put, snapshot, run, refuses } = fixture(t);
  put('AGENTS.md', 'Read project.md');
  put('CLAUDE.md', 'My own instructions\n@./AGENTS.md');
  put('GEMINI.md', '\uFEFF@AGENTS.md\r\n');
  const before = snapshot();
  run(0, '--merge');
  for (const name of names.slice(1)) assert.deepEqual(snapshot()[name], before[name]);
  run(0, '--check');
  run(0, '--undo-merge');
  assert.deepEqual(snapshot(), before);
  for (const name of names) put(name, 'Policy\n' + rule);
  const manual = snapshot();
  run(0, '--check');
  assert.equal(run(0, '--merge').stdout.match(/^Unchanged /gm)?.length, 3);
  refuses('--undo-merge');
  refuses('--mode', 'routine', '--check');
  assert.deepEqual(snapshot(), manual);
});

test('fenced examples, indented samples and commented imports do not suppress installation', t => {
  const { put, contents, snapshot, run } = fixture(t);
  put('AGENTS.md', '~~~text\n' + rule + '\n~~~');
  put('CLAUDE.md', '<!--\n@./AGENTS.md\n-->');
  put('GEMINI.md', '    @AGENTS.md');
  const before = snapshot();
  run(0, '--merge');
  assert.equal(contents('AGENTS.md').split(rule).length, 3);
  for (const name of names.slice(1)) assert.ok(contents(name).includes(rule));
  run(0, '--check');
  run(0, '--undo-merge');
  assert.deepEqual(snapshot(), before);
});

test('changes anywhere in the original bundle block both re-merge and undo before writing', t => {
  const { put, contents, file, run, refuses } = fixture(t);
  put('AGENTS.md', 'Original project rules');
  put('CLAUDE.md', '@AGENTS.md\n');
  run(0, '--merge');
  const originals = names.map(contents);
  for (const [i, text] of [
    [0, originals[0].replace('Original', 'Modified')],
    [0, originals[0].replace('merge v1', 'merge v2')],
    [0, originals[0].replace(rule, 'Another rule')],
    [1, '@AGENTS.md\nNew local instructions'],
    [2, originals[2] + '\n'],
    [2, originals[2].replace('new', '0')],
    [2, originals[2].replace('<!-- /agent-prompt-engineer merge -->', '')],
    [2, originals[2] + originals[2]],
    [2, null],
  ]) {
    if (text === null) unlinkSync(file(names[i]));
    else put(names[i], text);
    refuses('--undo-merge');
    refuses('--merge', '--dry-run');
    put(names[i], originals[i]);
  }
  run(0, '--undo-merge');
});

test('invalid flags and overrides fail without changing instructions', t => {
  const { put, refuses } = fixture(t);
  for (const mode of ['agents', 'claude', 'copilot', 'routine', 'skill']) refuses('--merge', '--mode', mode);
  for (const options of [
    ['--merge', '--undo-merge'], ['--undo-merge', '--check'], ['--merge', '--check'],
    ['--merge', '--merge'], ['--merge', '--target', '.'], ['--merge', '--unknown'],
  ]) refuses(...options);
  put('AGENTS.override.md', rule);
  assert.match(refuses('--merge'), /AGENTS\.override\.md/);
  assert.match(refuses('--merge', '--dry-run'), /AGENTS\.override\.md/);
});

test('unsafe final files, broken Markdown and forged or incomplete markers prevent all changes', t => {
  const { file, put, refuses } = fixture(t);
  for (const data of [
    Buffer.from([0xff, 0xfe, 0x01]), Buffer.from([0xc3, 0x28]), 'binary\0', 'text\rother', 'a\uFEFFb',
    '---\n~~~js\n' + rule, '<!-- example', 'ok\n' + rule + '\n' + '\x60'.repeat(3),
    'end -->', '<!-- nested <!-- -->', 'review @AGENTS.md for details', 'a'.repeat(32769),
    'b'.repeat(32750), '<!-- /agent-prompt-engineer merge -->', '<!-- agent-prompt-engineer merge v1 new -->',
  ]) {
    put('GEMINI.md', data);
    refuses('--merge');
  }
  put('GEMINI.md', 'Default guidance.');
  chmodSync(file('GEMINI.md'), 0o444);
  try {
    assert.match(refuses('--merge', '--dry-run'), /Read-only/);
  } finally {
    chmodSync(file('GEMINI.md'), 0o644);
  }
  unlinkSync(file('GEMINI.md'));
  mkdirSync(file('GEMINI.md'));
  refuses('--merge');
});

test('a partial final write rolls back the bundle, including both existing and new files', t => {
  const { project, put, root, snapshot } = fixture(t);
  // Simulate a full disk in the child. Only the third append fails.
  const inject = [
    "import fs from 'node:fs';",
    "import { syncBuiltinESMExports } from 'node:module';",
    'const write = fs.writeFileSync;',
    'let writes = 0;',
    'fs.writeFileSync = (fd, data) => {',
    '  if (++writes !== 3) return write(fd, data);',
    '  write(fd, data.slice(0, 12));',
    "  throw Error('injected write failure');",
    '};',
    'syncBuiltinESMExports();',
  ].join('\n');
  put('AGENTS.md', 'Café\r\nLocal instructions.');
  for (const existing of [false, true]) {
    if (existing) put('GEMINI.md', 'Other instructions.');
    const before = snapshot();
    const result = spawnSync(process.execPath, [
      '--import', 'data:text/javascript,' + encodeURIComponent(inject), cli, '--target', project, '--merge',
    ], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /injected write failure/);
    assert.deepEqual(snapshot(), before);
  }
});

test('linked instructions and linked target ancestors are rejected without writes', t => {
  const { root, file, project, refuses } = fixture(t);
  const other = join(root, 'other.md');
  writeFileSync(other, 'Outside');
  linkSync(other, file('GEMINI.md'));
  assert.match(refuses('--merge'), /without links/);
  unlinkSync(file('GEMINI.md'));
  if (process.platform !== 'win32') {
    symlinkSync(other, file('GEMINI.md'));
    refuses('--merge');
    unlinkSync(file('GEMINI.md'));
  }
  const link = join(root, 'link');
  symlinkSync(project, link, process.platform === 'win32' ? 'junction' : 'dir');
  mkdirSync(file('child'));
  const result = spawnSync(process.execPath, [cli, '--target', join(link, 'child'), '--merge'], { encoding: 'utf8', cwd: root });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(readdirSync(file('child')), []);
  assert.equal(readFileSync(other, 'utf8'), 'Outside');
});
