import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const context = {};
vm.runInNewContext(read('docs/workbench.js'), context);
const { codingSetupFor } = context;
const html = read('docs/index.html');
const readme = read('README.md');

test('every client in Get started gets a pinned preview, check and reversible installation', () => {
  const options = html.split('id="codingAgent">')[1].split('</select>')[0];
  const choices = [...options.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);
  const files = {
    all: 'AGENTS.md, CLAUDE.md, GEMINI.md and .github/copilot-instructions.md',
    codex: 'AGENTS.md', claude: 'CLAUDE.md', both: 'AGENTS.md and CLAUDE.md',
    gemini: 'GEMINI.md', copilot: '.github/copilot-instructions.md',
    cursor: 'AGENTS.md', windsurf: 'AGENTS.md', cline: 'AGENTS.md',
    opencode: 'AGENTS.md', agents: 'AGENTS.md',
  };
  assert.deepEqual(choices, [...Object.keys(files), 'custom']);
  const base = readme.match(/npx --ignore-scripts github:DattaDhebe\/agent-prompt-engineer#[a-f0-9]{40} setup\n/)[0].trim();
  assert.ok(readme.includes(codingSetupFor('all').message));
  for (const [name, expected] of Object.entries(files)) {
    const { command, check, undo, message, files: actual } = codingSetupFor(name);
    assert.equal(actual, expected);
    assert.equal(command, base + ' --agent ' + name);
    assert.equal(check, command + ' --check');
    assert.equal(undo, command + ' --undo');
    assert.equal(message.split('\n')[1], command + ' --dry-run');
    assert.match(message, /wait for my approval.*--yes.*--check/);
  }
  assert.throws(() => codingSetupFor('constructor'), /Unknown coding agent/);
});

test('custom instructions carry exactly the portable rule without dependencies', () => {
  const value = codingSetupFor('custom');
  assert.deepEqual(Object.keys(value), ['message']);
  assert.equal(value.message, read('profiles/coding.md').trim());
});
