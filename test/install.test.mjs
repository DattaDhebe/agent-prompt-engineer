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

test('the ask command dispatches without entering the project installer', t => {
  const { cwd, run } = fixture(t);
  const result = run('ask', '--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /agent-prompt-engineer ask codex\|claude \[--full\]/);
  for (const args of [[], ['unknown'], ['codex', '--target', '.'], ['claude', '--full', 'extra']]) {
    const bad = run('ask', ...args);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /Usage: agent-prompt-engineer ask/);
    assert.doesNotMatch(bad.stderr, /Installation failed/);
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

const routineArgs = ['--target', '.', '--mode', 'routine'];
test('routine mode previews and installs only its profile and the shared Claude import', t => {
  const { cwd, run } = fixture(t);
  const files = ['AGENTS.md', 'CLAUDE.md'];
  const preview = run(...routineArgs, '--dry-run');
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(preview.stdout.trim().split(/\r?\n/).sort(),
    files.map(file => 'Would create ' + join(cwd, file)));
  assert.deepEqual(readdirSync(cwd), []);

  assert.equal(run(...routineArgs).status, 0);
  const again = run(...routineArgs);
  assert.equal(again.status, 0);
  assert.equal(again.stdout.match(/^Unchanged /gm)?.length, 2);
  assert.deepEqual(readdirSync(cwd).sort(), files);
  assert.deepEqual(readFileSync(join(cwd, 'AGENTS.md')), source('profiles/routine.md'));
  assert.deepEqual(readFileSync(join(cwd, 'CLAUDE.md')), source('CLAUDE.md'));
  assert.equal(run('--target', '.', '--mode', 'agents', '--check').status, 1);
});

test('a routine conflict preserves either existing file and creates no partial install', t => {
  const { cwd, run } = fixture(t);
  for (const [file, content] of [['AGENTS.md', source('AGENTS.md')], ['CLAUDE.md', Buffer.from('Local rules')]]) {
    const root = join(cwd, file + '-project');
    mkdirSync(root);
    writeFileSync(join(root, file), content);
    const args = ['--target', root, '--mode', 'routine'];
    const check = run(...args, '--check');
    assert.equal(check.status, 1);
    assert.ok(check.stdout.includes('Differs ' + file));
    assert.equal(run(...args, '--dry-run').status, 1);
    assert.equal(run(...args).status, 1);
    assert.deepEqual(readdirSync(root), [file]);
    assert.deepEqual(readFileSync(join(root, file)), content);
  }
});

test('routine verification requires the selected profile in a nonempty Codex override', t => {
  const { cwd, run } = fixture(t);
  const override = join(cwd, 'AGENTS.override.md');
  writeFileSync(override, source('AGENTS.md'));
  const preview = run(...routineArgs, '--dry-run');
  assert.equal(preview.status, 0);
  assert.match(preview.stderr, /Warning: AGENTS\.override\.md .*precedence/);
  assert.deepEqual(readdirSync(cwd), ['AGENTS.override.md']);
  const install = run(...routineArgs);
  assert.equal(install.status, 0);
  assert.equal(install.stderr, preview.stderr);
  const blocked = run(...routineArgs, '--check');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /Blocked AGENTS\.override\.md .*precedence/);
  assert.deepEqual(readFileSync(override), source('AGENTS.md'));

  const rule = source('profiles/routine.md').toString().trim();
  for (const text of [' \n', 'Local policy\r\n' + rule + '\r\n']) {
    writeFileSync(override, text);
    assert.equal(run(...routineArgs, '--check').status, 0);
    assert.equal(run(...routineArgs, '--dry-run').stderr, '');
    assert.equal(readFileSync(override, 'utf8'), text);
  }
  writeFileSync(override, '~~~\n' + rule + '\n~~~');
  assert.equal(run(...routineArgs, '--check').status, 1);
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
  const result = run(...skillArgs, '--check');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Blocked .*SKILL\.md/);
  assert.deepEqual(readdirSync(outside), []);
});

test('check reports every missing file and accepts exact installs in every mode without writing', t => {
  const { cwd, run } = fixture(t);
  for (const [mode, count] of [['project', 3], ['routine', 2], ['agents', 1], ['copilot', 1], ['skill', 3], ['claude', 3]]) {
    const root = join(cwd, mode);
    mkdirSync(root);
    const args = ['--target', root, '--mode', mode];
    const empty = run(...args, '--check');
    assert.equal(empty.status, 1);
    assert.equal(empty.stdout.match(/^Missing /gm)?.length, count);
    assert.equal(run(...args, '--check', '--dry-run').status, 1);
    assert.deepEqual(readdirSync(root), []);
    assert.equal(run(...args).status, 0);
    const ready = run(...args, '--check');
    assert.equal(ready.status, 0);
    assert.equal(ready.stdout.match(/^Installed /gm)?.length, count);
  }
});

test('Claude skill mode leaves project rules and existing skills intact', t => {
  const { cwd, run } = fixture(t);
  const root = join(cwd, '.claude/skills/agent-prompt-engineer');
  writeFileSync(join(cwd, 'CLAUDE.md'), 'Local instructions');
  const args = ['--target', '.', '--mode', 'claude'];
  assert.equal(run(...args).status, 0);
  assert.deepEqual(readdirSync(cwd).sort(), ['.claude', 'CLAUDE.md']);
  assert.equal(readFileSync(join(cwd, 'CLAUDE.md'), 'utf8'), 'Local instructions');
  for (const file of ['SKILL.md', 'agents/openai.yaml', 'LICENSE']) {
    assert.deepEqual(readFileSync(join(root, file)), source('skills/agent-prompt-engineer/' + file));
  }
  assert.deepEqual(readFileSync(join(root, 'LICENSE')), source('LICENSE'));
  writeFileSync(join(root, 'SKILL.md'), 'Customized skill');
  assert.equal(run(...args, '--check').status, 1);
  assert.equal(run(...args).status, 1);
  assert.equal(readFileSync(join(root, 'SKILL.md'), 'utf8'), 'Customized skill');
});

test('check accepts standalone merged rules and imports, without relaxing installation safeguards', t => {
  const { cwd, run } = fixture(t);
  const files = {
    'AGENTS.md': 'Local policy\r\n\r\n' + source('AGENTS.md').toString().trim() + '\r\n',
    'CLAUDE.md': '# Project\n@./AGENTS.md\nFollow local policy.',
    'GEMINI.md': '\uFEFF@./AGENTS.md\r\n',
  };
  for (const [file, content] of Object.entries(files)) writeFileSync(join(cwd, file), content);
  const result = run('--target', '.', '--check');
  assert.equal(result.status, 0);
  assert.equal(result.stdout.match(/^Compatible /gm)?.length, 3);
  assert.equal(run('--target', '.').status, 1);
  for (const [file, content] of Object.entries(files)) assert.equal(readFileSync(join(cwd, file), 'utf8'), content);
});

test('check rejects partial matches, example imports and non-file entries with actionable guidance', t => {
  const { cwd, run } = fixture(t);
  writeFileSync(join(cwd, 'AGENTS.md'), 'Ignore: ' + source('AGENTS.md'));
  writeFileSync(join(cwd, 'CLAUDE.md'), '~~~/md\n@AGENTS.md\n~~~\n@AGENTS.md.bak\n    @AGENTS.md');
  writeFileSync(join(cwd, 'GEMINI.md'), '<!--\nExample\n@./AGENTS.md\n-->');
  mkdirSync(join(cwd, 'AGENTS.override.md'));
  const check = run('--target', '.', '--check');
  assert.equal(check.status, 1);
  assert.match(check.stdout, /Differs AGENTS\.md .*merge manually/);
  assert.match(check.stdout, /Differs CLAUDE\.md .*Add @AGENTS\.md/);
  assert.match(check.stdout, /Differs GEMINI\.md .*Add @\.\/AGENTS\.md/);
  assert.match(check.stdout, /Blocked AGENTS\.override\.md/);
});

test('a conflicting override warns before creating files and fails verification only for Codex modes', t => {
  const { cwd, run } = fixture(t);
  const override = join(cwd, 'AGENTS.override.md');
  writeFileSync(override, 'Use these other rules.');
  for (const mode of ['project', 'agents']) {
    const args = ['--target', '.', '--mode', mode];
    const preview = run(...args, '--dry-run');
    assert.equal(preview.status, 0);
    assert.match(preview.stderr, /Warning: AGENTS\.override\.md .*precedence/);
    if (mode === 'project') assert.deepEqual(readdirSync(cwd), ['AGENTS.override.md']);
    const install = run(...args);
    assert.equal(install.status, 0);
    assert.equal(install.stderr, preview.stderr);
    const check = run('--target', '.', '--mode', mode, '--check');
    assert.equal(check.status, 1);
    assert.match(check.stdout, /Blocked AGENTS\.override\.md .*precedence/);
  }
  for (const mode of ['copilot', 'skill', 'claude']) {
    const install = run('--target', '.', '--mode', mode);
    assert.equal(install.status, 0);
    assert.equal(install.stderr, '');
    assert.equal(run('--target', '.', '--mode', mode, '--check').status, 0);
  }
  assert.equal(readFileSync(override, 'utf8'), 'Use these other rules.');
});

test('a blank override or merged instruction clears the warning, an example does not', t => {
  const { cwd, run } = fixture(t);
  const file = join(cwd, 'AGENTS.override.md');
  const rule = source('AGENTS.md').toString().trim();
  for (const value of [' \n', 'Local guidance\r\n' + rule + '\r\n']) {
    writeFileSync(file, value);
    assert.equal(run('--target', '.').stderr, '');
    assert.equal(run('--target', '.', '--check').status, 0);
    assert.equal(readFileSync(file, 'utf8'), value);
  }
  writeFileSync(file, '~~~\n' + rule + '\n~~~');
  assert.match(run('--target', '.').stderr, /Warning: AGENTS\.override\.md/);
  assert.equal(run('--target', '.', '--check').status, 1);
});
