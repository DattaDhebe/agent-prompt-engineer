'use strict';

(() => {
  const el = id => document.getElementById(id);
  const form = el('checker');
  const trials = Array.from(form.querySelectorAll('.trial'), row => ({
    row, field: row.querySelector('textarea[data-expected]'), feedback: row.querySelector('output'),
  }));
  const title = el('guideTitle').textContent.trim();
  const status = el('copyStatus');
  const report = el('copyReport');

  // Avoid repeating unchanged live-region announcements on every keystroke.
  function announce(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function grade() {
    let correct = 0, checked = 0;
    for (const { row, field, feedback } of trials) {
      const answer = field.value.trim();
      if (!answer) {
        delete row.dataset.result;
        announce(feedback, '');
        continue;
      }
      checked++;
      const expected = field.dataset.expected;
      const match = answer === expected;
      if (match) correct++;
      row.dataset.result = match ? 'pass' : 'miss';
      announce(feedback, match ? 'Correct' : 'Expected “' + expected + '”');
    }
    announce(el('checkScore'), checked + ' of ' + trials.length + ' checked · ' + correct + ' correct');
    report.disabled = !checked || checked !== trials.length;
    return { correct, checked };
  }

  let dismiss;
  async function copy(text, source) {
    window.clearTimeout?.(dismiss);
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'Copied to clipboard';
      dismiss = window.setTimeout?.(() => { status.textContent = ''; }, 2500);
    } catch {
      status.textContent = source ? 'Text selected. Use your device’s copy command.' : text;
      window.getSelection()?.selectAllChildren(source ?? status);
    }
  }

  // Capture only public text at startup. Never copy a form field or its container.
  for (const button of document.querySelectorAll('[data-copy]')) {
    const source = el(button.dataset.copy);
    if (!source || source.matches('input, textarea, output') || source.querySelector('input, textarea, output')) {
      button.disabled = true;
      continue;
    }
    const text = source.textContent;
    button.onclick = () => copy(text, source);
  }

  report.onclick = () => {
    const { correct, checked } = grade();
    if (report.disabled) return;
    return copy(title + '\n' + correct + '/' + checked + ' correct · ' + checked + '/' + trials.length +
      ' checked\nhttps://github.com/DattaDhebe/agent-prompt-engineer');
  };
  form.onsubmit = event => event.preventDefault();
  form.oninput = () => {
    status.textContent = '';
    grade();
  };
  el('clearTrials').onclick = () => {
    for (const { field } of trials) field.value = '';
    status.textContent = '';
    grade();
    trials[0]?.field.focus();
  };
  grade();
})();
