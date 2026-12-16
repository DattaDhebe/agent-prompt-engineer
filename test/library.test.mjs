import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { exportPrompts } from '../scripts/export-prompts.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const source = read('docs/prompts.js');
const { projectRules, library } = vm.runInNewContext(source + '\n({projectRules, library})');
const demoLink = vm.runInNewContext(read('docs/workbench.js') + '\ndemoLink');

test('the demo uses the installed rules and current reviewed examples', () => {
  assert.equal(source, exportPrompts(), 'Refresh docs/prompts.js using node scripts/export-prompts.mjs');
  assert.equal(projectRules, read('AGENTS.md').trim());
  assert.doesNotMatch(source, /<\/script/i);
  assert.deepEqual(Array.from(library, t => [t.id, t.cases.length]), [
    ['tickets', 15], ['reviews', 6], ['logs', 7],
  ]);
  for (const task of library) {
    const report = JSON.parse(read('eval/' + task.run + '-results.json'));
    assert.equal(task.prompt, report.candidate);
    assert.equal(task.cases.filter(c => c.key === task.featured).length, 1);
    assert.equal(task.cases.filter(c => c.after === c.expected).length, task.cases.length);
    assert.equal(task.beforeTokens - task.afterTokens, report.totals.savedTokens);
  }
  const tickets = library[0];
  const sample = tickets.cases.find(c => c.key === tickets.featured);
  assert.equal(sample.before, 'login');
  assert.equal(sample.after, 'billing');
});

test('share links can only name public tools and tasks', () => {
  const base = 'https://dattadhebe.github.io/agent-prompt-engineer/';
  for (const { id } of library) assert.equal(demoLink('prompts', id), base + '#prompts/' + id);
  for (const id of ['builder', 'savings']) assert.equal(demoLink(id, 'private'), base + '#' + id);
  for (const id of [undefined, 'tickets/secret', 'reviews?draft=private', 'logs#private', 'private']) {
    assert.equal(demoLink('prompts', id), base);
    assert.equal(demoLink(id, 'tickets'), base);
  }
});
