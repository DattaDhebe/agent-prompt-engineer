import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('native marketplace points at the shared skill and documented plugin name', () => {
  const project = JSON.parse(read('package.json'));
  const market = JSON.parse(read('.claude-plugin/marketplace.json'));
  const plugin = JSON.parse(read('.claude-plugin/plugin.json'));
  const skill = read('skills/agent-prompt-engineer/SKILL.md');
  assert.equal(market.plugins.length, 1);
  assert.equal(market.plugins[0].source, './');
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(plugin.name, project.name);
  assert.equal(plugin.version, project.version);
  assert.equal(plugin.license, project.license);
  assert.equal(skill.match(/^name: (.+)$/m)[1], plugin.name);
  const readme = read('README.md');
  assert.ok(readme.includes('codex plugin add ' + plugin.name + '@' + market.name));
  assert.ok(readme.includes('claude plugin install ' + plugin.name + ' --marketplace ' + plugin.repository.replace('https://github.com/', '')));
});
