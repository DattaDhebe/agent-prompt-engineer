import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync(new URL('../docs/check.js', import.meta.url), 'utf8');
const publicText = 'FAIL one\nFAIL two <retry> & notes';
const expectedReport = 'CI logs\n2/3 correct · 3/3 checked\nhttps://github.com/DattaDhebe/agent-prompt-engineer';

function page(clipboard = true) {
  const writes = [], selections = [];
  const trials = ['one', 'No results', 'NONE'].map(expected => {
    const field = { dataset: { expected }, value: '', focus() { this.focused = true; } };
    const feedback = {};
    return {
      dataset: {}, field, feedback,
      querySelector: selector => ({ 'textarea[data-expected]': field, output: feedback })[selector],
    };
  });
  const nodes = {
    checker: { querySelectorAll: selector => selector === '.trial' ? trials : [] },
    guideTitle: { textContent: 'CI logs' }, checkScore: {}, copyReport: {}, clearTrials: {}, copyStatus: {},
    sample: { textContent: publicText, matches: () => false, querySelector: () => null },
    response: { textContent: 'private', matches: () => true },
    container: { textContent: 'private', matches: () => false, querySelector: () => trials[0].field },
  };
  const buttons = ['sample', 'response', 'container', 'absent'].map(copy => ({ dataset: { copy } }));
  vm.runInNewContext(script, {
    document: {
      getElementById: id => nodes[id],
      querySelectorAll: selector => selector === '[data-copy]' ? buttons : [],
    },
    window: { getSelection: () => ({ selectAllChildren: node => selections.push(node) }) },
    navigator: clipboard ? { clipboard: { writeText: async text => writes.push(text) } } : {},
  });
  const enter = (...values) => {
    values.forEach((value, i) => { trials[i].field.value = value; });
    nodes.checker.oninput();
  };
  return { ...nodes, trials, buttons, enter, writes, selections };
}

test('blank answers stay ungraded and every entered answer must match after outer trimming', () => {
  const p = page();
  assert.equal(p.checkScore.textContent, '0 of 3 checked · 0 correct');
  assert.equal(p.copyReport.disabled, true);
  p.enter(' one\n', 'No  results', ' \t ');
  assert.equal(p.checkScore.textContent, '2 of 3 checked · 1 correct');
  assert.deepEqual(p.trials.map(row => row.dataset.result), ['pass', 'miss', undefined]);
  assert.deepEqual(p.trials.map(row => row.feedback.textContent), ['Correct', 'Expected “No results”', '']);
  p.enter('One', 'No results', 'NONE');
  assert.equal(p.checkScore.textContent, '3 of 3 checked · 2 correct');
  assert.equal(p.copyReport.disabled, false);
  p.enter('');
  assert.equal(p.copyReport.disabled, true);
  assert.equal(p.trials[0].feedback.textContent, '');
  p.clearTrials.onclick();
  assert.ok(p.trials.every(row => !row.field.value && !row.feedback.textContent && !row.dataset.result));
  assert.ok(p.trials[0].field.focused);
  let stopped = false;
  p.checker.onsubmit({ preventDefault() { stopped = true; } });
  assert.ok(stopped);
});

test('only explicit copies of public samples and completed aggregate scores reach the clipboard', async () => {
  const p = page();
  p.enter('one', '<img src="private-draft">');
  await p.copyReport.onclick();
  assert.deepEqual(p.writes, []);
  p.enter('one', '<img src="private-draft">', 'NONE');
  assert.equal(p.trials[1].feedback.textContent, 'Expected “No results”');
  assert.ok(p.buttons.slice(1).every(button => button.disabled));
  await p.buttons[0].onclick();
  await p.copyReport.onclick();
  assert.deepEqual(p.writes, [publicText, expectedReport]);
});

test('without clipboard access, select public text or the same safe report for manual copy', async () => {
  const p = page(false);
  p.enter('one', 'private', 'NONE');
  await p.buttons[0].onclick();
  assert.equal(p.selections[0], p.sample);
  await p.copyReport.onclick();
  assert.equal(p.selections[1], p.copyStatus);
  assert.equal(p.copyStatus.textContent, expectedReport);
  p.clearTrials.onclick();
  assert.equal(p.copyStatus.textContent, '');
});
