import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../install.mjs', import.meta.url));
const source = file => readFileSync(new URL('../' + file, import.meta.url));
const skill = '.agents/skills/agent-prompt-engineer';

function fixture(t) {
  const temp = realpathSync(tmpdir());
  const cwd = mkdtempSync(join(temp, 'ape-install-'));
  t.after(() => {
    assert.equal(dirname(realpathSync(cwd)), temp);
    assert.match(basename(cwd), /^ape-install-[a-zA-Z0-9]+$/);
    rmSync(cwd, { recursive: true });
  });
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
    if (result.error) throw result.error;
    return result;
  };
  return { cwd, run };
}

test('help and invalid options never write to the working directory', t => {
  const { cwd, run } = fixture(t);
  assert.match(run('--help').stdout, /--dry-run/);
  for (const args of [[], ['--target', 'missing'], ['--target', '.', '--mode', 'all']]) {
    assert.equal(run(...args).status, 1);
  }
  assert.deepEqual(readdirSync(cwd), []);
});

test('default install handles spaces, repeated runs and manual edits', t => {
  const { cwd, run } = fixture(t);
  const root = join(cwd, 'project with spaces');
  mkdirSync(root);
  const file = join(root, 'AGENTS.md');
  assert.equal(run('--target', root).status, 0);
  assert.deepEqual(readFileSync(file), source('AGENTS.md'));
  assert.equal(readFileSync(join(root, 'CLAUDE.md'), 'utf8').trim(), '@AGENTS.md');
  assert.equal(readFileSync(join(root, 'GEMINI.md'), 'utf8').trim(), '@./AGENTS.md');
  assert.match(run('--target', root).stdout, /Unchanged/);
  writeFileSync(file, 'Existing project instructions');
  assert.equal(run('--target', root).status, 1);
  assert.equal(readFileSync(file, 'utf8'), 'Existing project instructions');
});

test('existing Claude instructions block the whole bundle, with a single-file option', t => {
  const { cwd, run } = fixture(t);
  writeFileSync(join(cwd, 'CLAUDE.md'), 'Local rules');
  assert.equal(run('--target', '.').status, 1);
  assert.deepEqual(readdirSync(cwd), ['CLAUDE.md']);
  assert.equal(run('--target', '.', '--mode', 'agents').status, 0);
  assert.deepEqual(readdirSync(cwd).sort(), ['AGENTS.md', 'CLAUDE.md']);
  assert.equal(readFileSync(join(cwd, 'CLAUDE.md'), 'utf8'), 'Local rules');
});

test('Copilot-only mode copies the rules to the native path without installing duplicates', t => {
  const { cwd, run } = fixture(t);
  assert.equal(run('--target', '.', '--mode', 'copilot').status, 0);
  assert.deepEqual(readdirSync(cwd), ['.github']);
  assert.deepEqual(readFileSync(join(cwd, '.github/copilot-instructions.md')), source('AGENTS.md'));
});

const skillArgs = ['--target', '.', '--mode', 'skill'];
test('skill preview creates nothing and install copies the entire bundle', t => {
  const { cwd, run } = fixture(t);
  assert.match(run(...skillArgs, '--dry-run').stdout, /Would create/);
  assert.deepEqual(readdirSync(cwd), []);
  assert.equal(run(...skillArgs).status, 0);
  assert.deepEqual(readdirSync(cwd), ['.agents']);
  for (const file of ['SKILL.md', 'agents/openai.yaml', 'LICENSE']) {
    const original = file === 'LICENSE' ? file : 'skills/agent-prompt-engineer/' + file;
    assert.deepEqual(readFileSync(join(cwd, skill, file)), source(original));
  }
  assert.equal(run(...skillArgs).status, 0);
});

test('a conflict in the final file prevents a partial installation', t => {
  const { cwd, run } = fixture(t);
  const root = join(cwd, skill);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'LICENSE'), 'Different license');
  assert.equal(run(...skillArgs, '--dry-run').status, 1);
  assert.equal(run(...skillArgs).status, 1);
  assert.deepEqual(readdirSync(root), ['LICENSE']);
  assert.equal(readFileSync(join(root, 'LICENSE'), 'utf8'), 'Different license');
});

test('refuses directory links both at the target and inside it', t => {
  const { cwd, run } = fixture(t);
  const outside = join(cwd, 'outside');
  mkdirSync(outside);
  const link = join(cwd, '.agents');
  symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(run('--target', link).status, 1);
  assert.equal(run(...skillArgs).status, 1);
  assert.deepEqual(readdirSync(outside), []);
});
