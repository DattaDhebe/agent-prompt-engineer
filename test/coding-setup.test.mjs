import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,
  symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../install.mjs', import.meta.url));
const profile = readFileSync(new URL('../profiles/coding.md', import.meta.url), 'utf8');
const rule = profile.trim();
const receipt = '.agent-prompt-engineer.json';
const copilot = '.github/copilot-instructions.md';
const guides = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', copilot];

function tree(dir) {
  return Object.fromEntries(readdirSync(dir, { withFileTypes: true }).map(entry => {
    const path = join(dir, entry.name);
    return [entry.name, entry.isDirectory() ? tree(path) : entry.isFile() ? readFileSync(path) : 'link'];
  }));
}

function fixture(t) {
  const temp = realpathSync(tmpdir());
  const root = mkdtempSync(join(temp, 'ape-coding-'));
  const cwd = join(root, 'test project');
  mkdirSync(cwd);
  t.after(() => {
    assert.equal(dirname(realpathSync(root)), temp);
    assert.match(basename(root), /^ape-coding-[a-zA-Z0-9]+$/);
    rmSync(root, { recursive: true });
  });
  const file = name => join(cwd, name);
  const put = (name, value) => writeFileSync(file(name), value);
  const read = name => readFileSync(file(name), 'utf8');
  const snapshot = () => tree(cwd);
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [cli, 'setup', ...args], { cwd, encoding: 'utf8', input: 'yes\n' });
    if (result.error) throw result.error;
    assert.equal(result.status, status, result.stdout + result.stderr);
    return result.stdout + result.stderr;
  }
  function refuses(...args) {
    const before = snapshot();
    const output = run(1, ...args);
    assert.deepEqual(snapshot(), before);
    return output;
  }
  return { cwd, file, put, read, snapshot, run, refuses };
}

test('print, check, dry run and piped approval leave the current project untouched', t => {
  const { run, refuses, snapshot } = fixture(t);
  assert.equal(run(0, '--print'), profile);
  assert.match(refuses('--check'), /AGENTS\.md/);
  for (const preview of [run(0), run(0, '--dry-run')]) {
    for (const guide of guides) assert.ok(preview.replaceAll('\\', '/').includes(guide), preview);
  }
  assert.deepEqual(snapshot(), {});
});

test('default setup installs all four guides once and undo cleans up only its changes', t => {
  const { put, read, run, snapshot } = fixture(t);
  put('cart.js', 'export const cart = [];');
  const original = snapshot();
  run(0, '--yes');
  const installed = snapshot();
  assert.deepEqual(Object.keys(installed).sort(), ['cart.js', ...guides.slice(0, 3), '.github', receipt].sort());
  assert.deepEqual(Object.keys(installed['.github']), ['copilot-instructions.md']);
  for (const guide of guides) {
    const text = guide === 'CLAUDE.md' || guide === 'GEMINI.md'
      ? read(guide).replace(/^@(?:\.\/)?AGENTS\.md$/m, read('AGENTS.md')) : read(guide);
    assert.equal(text.split(rule).length, 2, guide);
  }
  run(0, '--check');
  run(0, '--agent', 'all', '--yes');
  run(0, '--undo', '--dry-run');
  run(0, '--undo');
  assert.deepEqual(snapshot(), installed);
  run(0, '--undo', '--yes');
  assert.deepEqual(snapshot(), original);
});

test('each agent writes only its own guide and a receipt in the selected directory', t => {
  const { file, read, run, snapshot } = fixture(t);
  const agents = ['agents', 'codex', 'cline', 'cursor', 'windsurf', 'opencode', 'claude', 'gemini', 'copilot'];
  for (const agent of agents) {
    const guide = ({ claude: 'CLAUDE.md', gemini: 'GEMINI.md', copilot })[agent] ?? 'AGENTS.md';
    mkdirSync(file(agent));
    run(0, '--target', agent, '--agent', agent, '--yes');
    assert.ok(read(join(agent, guide)).includes(rule), agent);
    assert.deepEqual(Object.keys(tree(file(agent))).sort(), [receipt, guide.split('/')[0]].sort());
  }
  assert.deepEqual(Object.keys(snapshot()).sort(), agents.sort());
});

test('local rules stay private and byte-exact through setup and undo', t => {
  const { file, put, read, run, snapshot } = fixture(t);
  mkdirSync(file('.github'));
  put('AGENTS.md', '\uFEFF# Private café\r\n\r\nKeep these spaces.  ');
  put('CLAUDE.md', 'Local Claude rules.\n');
  put('GEMINI.md', '\uFEFF@./AGENTS.md\r\n');
  put(copilot, '');
  const before = snapshot();
  const output = run(0, '--yes');
  assert.ok(read('AGENTS.md').startsWith(before['AGENTS.md'].toString()));
  assert.doesNotMatch(read('AGENTS.md'), /(?<!\r)\n/);
  assert.deepEqual(snapshot()['GEMINI.md'], before['GEMINI.md']);
  for (const name of ['CLAUDE.md', copilot]) {
    assert.ok(read(name).includes(rule));
    assert.doesNotMatch(read(name), /@(?:\.\/)?AGENTS\.md|Private café/);
  }
  assert.doesNotMatch(output + read(receipt), /Private café|Keep these spaces|Local Claude rules/);
  run(0, '--check');
  run(0, '--undo', '--yes');
  assert.deepEqual(snapshot(), before);
});

test('a manual rule is preserved while an example import still needs live guidance', t => {
  const { put, read, run, snapshot } = fixture(t);
  put('AGENTS.md', 'Keep project conventions.\n\n' + rule);
  put('CLAUDE.md', '~~~text\n@AGENTS.md\n~~~\n');
  const before = snapshot();
  run(0, '--agent', 'both', '--yes');
  assert.deepEqual(snapshot()['AGENTS.md'], before['AGENTS.md']);
  assert.ok(read('CLAUDE.md').includes(rule));
  run(0, '--undo', '--yes');
  assert.deepEqual(snapshot(), before);
});

test('both respects an existing Claude import and never undoes over later edits', t => {
  const { put, read, run, refuses, snapshot } = fixture(t);
  put('AGENTS.md', 'Original instructions');
  put('CLAUDE.md', 'Local rules\n@AGENTS.md\n');
  const before = snapshot();
  run(0, '--agent', 'both', '--yes');
  assert.deepEqual(Object.keys(snapshot()).sort(), ['AGENTS.md', 'CLAUDE.md', receipt].sort());
  assert.deepEqual(snapshot()['CLAUDE.md'], before['CLAUDE.md']);
  assert.ok(read('AGENTS.md').includes(rule));
  run(0, '--agent', 'both', '--check');
  const installed = read('AGENTS.md');
  for (const changed of [installed.replace('Original', 'Modified'), installed + 'New rule.']) {
    put('AGENTS.md', changed);
    refuses('--undo', '--yes');
  }
  put('AGENTS.md', installed);
  run(0, '--undo', '--yes');
  assert.deepEqual(snapshot(), before);
});

test('one undo covers successive setups and preserves later files in .github', t => {
  const { put, read, run, refuses, snapshot } = fixture(t);
  put('AGENTS.md', 'Project policy.');
  run(0, '--agent', 'codex', '--yes');
  run(0, '--agent', 'copilot', '--yes');
  assert.ok(read('AGENTS.md').includes(rule));
  assert.ok(read(copilot).includes(rule));
  put('.github/README.md', 'Team notes.');
  refuses('--agent', 'codex', '--undo', '--yes');
  run(0, '--undo', '--yes');
  assert.deepEqual(snapshot(), {
    'AGENTS.md': Buffer.from('Project policy.'),
    '.github': { 'README.md': Buffer.from('Team notes.') },
  });
});

test('adding Codex after Claude removes only the managed rule already covered by the import', t => {
  const { put, read, run, snapshot } = fixture(t);
  put('AGENTS.md', 'Shared conventions.\n');
  put('CLAUDE.md', '\uFEFFClaude conventions.\r\n@AGENTS.md');
  const before = snapshot();
  run(0, '--agent', 'claude', '--yes');
  assert.deepEqual(snapshot()['AGENTS.md'], before['AGENTS.md']);
  assert.ok(read('CLAUDE.md').includes(rule));
  run(0, '--agent', 'codex', '--yes');
  assert.deepEqual(snapshot()['CLAUDE.md'], before['CLAUDE.md']);
  assert.ok(read('AGENTS.md').includes(rule));
  run(0, '--agent', 'both', '--check');
  run(0, '--undo', '--yes');
  assert.deepEqual(snapshot(), before);
});

test('invalid options and a conflicting Codex override stop setup before writing', t => {
  const { put, refuses } = fixture(t);
  refuses('--agent', 'unknown', '--yes');
  refuses('--agent', '../other', '--yes');
  refuses('--dry-run', '--yes');
  refuses('--check', '--yes');
  put('AGENTS.override.md', 'Use only local instructions.');
  assert.match(refuses('--yes'), /AGENTS\.override\.md/);
});

test('a linked guide or .github directory cannot redirect writes outside the project', t => {
  const { file, put, read, refuses } = fixture(t);
  put('../outside.md', 'Outside');
  linkSync(file('../outside.md'), file('GEMINI.md'));
  refuses('--yes');
  unlinkSync(file('GEMINI.md'));
  assert.equal(read('../outside.md'), 'Outside');
  mkdirSync(file('../other'));
  symlinkSync(file('../other'), file('.github'), process.platform === 'win32' ? 'junction' : 'dir');
  refuses('--yes');
  assert.deepEqual(tree(file('../other')), {});
});

test('undo rejects a receipt that points outside the project even when file contents match', t => {
  const { put, read, run, refuses } = fixture(t);
  run(0, '--yes');
  const text = read('AGENTS.md');
  put('../other.md', text);
  const forged = read(receipt).replace('AGENTS.md', '../other.md');
  assert.notEqual(forged, read(receipt));
  put(receipt, forged);
  refuses('--undo', '--yes');
  assert.equal(read('../other.md'), text);
});

test('a partial receipt write rolls back all changes on a fresh or extended setup', t => {
  const { cwd, put, snapshot, run } = fixture(t);
  put('AGENTS.md', 'Keep this line.\r\n');
  const inject = writeNumber => `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const write = fs.writeFileSync;
    let count = 0;
    fs.writeFileSync = (path, data, ...args) => {
      if (++count !== ${writeNumber}) return write(path, data, ...args);
      write(path, data.slice(0, 12), ...args);
      throw Error('injected write failure');
    };
    syncBuiltinESMExports();
  `;
  for (const existing of [false, true]) {
    if (existing) run(0, '--agent', 'codex', '--yes');
    const before = snapshot();
    // The receipt follows four guides on a fresh setup, three when Codex is ready.
    const preload = 'data:text/javascript,' + encodeURIComponent(inject(existing ? 4 : 5));
    const result = spawnSync(process.execPath, ['--import', preload, cli, 'setup', '--yes'], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /injected write failure/);
    assert.deepEqual(snapshot(), before);
  }
});
