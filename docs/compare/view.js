'use strict';

(() => {
  const el = id => document.getElementById(id);
  const form = document.querySelector('form');
  const rounds = el('rounds');
  const arms = ['baseline', 'optimized'];
  const fields = { first: 'First passes', success: 'Solved in total', attempts: 'Attempts', spend: 'Run spend ($)' };
  const element = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  const money = value => value === null ? 'Undefined' :
    value > 0 && value < 1e-9 ? '<$0.000000001' : value.toLocaleString('en-US',
      { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 9 });
  const rate = fraction => {
    const rounded = Number((100 * fraction).toFixed(2));
    if (fraction > 0 && (rounded === 30 || rounded === 50) && fraction < rounded / 100) {
      return '<' + rounded + '%';
    }
    if (fraction !== 0 && rounded === 0) return fraction < 0 ? '−<0.01%' : '<0.01%';
    return rounded.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
  };
  const count = value => value.toLocaleString('en-US');

  function addRound(sample) {
    const n = rounds.children.length + 1;
    const panel = element('div', '');
    panel.className = 'panel';
    const table = element('table', '');
    table.createCaption().textContent = 'Repeat ' + n;
    const header = table.createTHead().insertRow();
    for (const name of ['Result', 'Original', 'With APE']) {
      const th = element('th', name);
      th.scope = 'col';
      header.append(th);
    }
    const body = table.createTBody();
    for (const [key, label] of Object.entries(fields)) {
      const row = body.insertRow();
      const th = element('th', label);
      th.scope = 'row';
      row.append(th);
      for (const [i, arm] of arms.entries()) {
        const input = document.createElement('input');
        input.id = arm + '-' + key + '-' + n;
        input.inputMode = key === 'spend' ? 'decimal' : 'numeric';
        input.setAttribute('aria-label', 'Repeat ' + n + ', ' + header.cells[i + 1].textContent + ', ' + label);
        if (sample) input.value = sample[i][key];
        row.insertCell().append(input);
      }
    }
    panel.append(table);
    rounds.append(panel);
  }

  function collect() {
    const tasks = el('tasks').value.trim();
    const read = (arm, n) => ({ tasks, ...Object.fromEntries(Object.keys(fields)
      .map(key => [key, el(arm + '-' + key + '-' + n).value.trim()])) });
    return {
      matched: el('matched').checked,
      volume: el('volume').value.trim(),
      setup: { baseline: el('before').value.trim(), optimized: el('after').value.trim() },
      rounds: Array.from(rounds.children, (_, i) => ({
        baseline: read('baseline', i + 1), optimized: read('optimized', i + 1),
      })),
    };
  }

  function drawTable(id, rows) {
    const body = el(id).tBodies[0];
    body.replaceChildren();
    for (const [label, ...cells] of rows) {
      const row = body.insertRow();
      const th = element('th', label);
      th.scope = 'row';
      row.append(th);
      for (const cell of cells) row.insertCell().textContent = cell;
    }
  }

  function display(result) {
    const { byRepeat, reasons, savings, stretch, meetsTarget, inconclusive } = result;
    el('notice').hidden = true;
    el('values').hidden = false;
    el('delta').textContent = savings === null ? 'Savings unavailable' : savings === 0 ? 'Cost unchanged' :
      rate(Math.abs(savings)) + (savings > 0 ? ' lower cost' : ' higher cost');
    el('decision').textContent = inconclusive ? 'Inconclusive. Keep the original setup.' :
      stretch ? 'This sample meets the 50% stretch goal.' : meetsTarget ? 'This sample meets the 30% target.' :
        'Target missed. Keep the original setup.';
    el('decision').classList.toggle('pass', meetsTarget);
    const both = fn => arms.map(key => fn(result[key]));
    const passes = (run, key) => count(run[key]) + '/' + count(run.tasks) + ' (' + rate(run[key] / run.tasks) + ')';
    drawTable('summary', [
      ['Cost per solve', ...both(r => money(r.costPerSuccess))],
      ['First passes', ...both(r => passes(r, 'first'))],
      ['Solved in total', ...both(r => passes(r, 'success'))],
      ['Unsolved', ...both(r => count(r.tasks - r.success))],
      ['Attempts', ...both(r => count(r.attempts))],
      ['Retries', ...both(r => count(r.attempts - r.tasks))],
      ['Run spend', ...both(r => money(r.spend))],
      ['With setup share', ...both(r => money(r.total))],
    ]);
    drawTable('variation', byRepeat.map((r, i) => [i + 1,
      count(r.baseline.first) + ' → ' + count(r.optimized.first), r.savings === null ? '—' : rate(r.savings)]));
    el('reasons').replaceChildren(...reasons.map(reason => element('li', reason)));
  }

  function update() {
    const example = !el('sample').hidden;
    const started = example || rounds.children.length > 1 || Array.from(form.querySelectorAll('input'))
      .some(input => input.type === 'checkbox' ? input.checked : input.value !== input.defaultValue);
    el('example').hidden = started;
    el('reset').hidden = !started;
    el('remove').hidden = rounds.children.length <= 1;
    el('add').hidden = rounds.children.length >= 8;
    el('kind').textContent = example ? 'Example only' : el('source').selectedOptions[0].textContent;
    try {
      display(taskBills.compare(collect()));
    } catch (error) {
      el('values').hidden = true;
      el('notice').hidden = false;
      el('notice').classList.toggle('error', started);
      el('notice').textContent = started ? error.message.replace(/baseline/gi, 'original').replace(/optimized/g, 'with APE') :
        'Enter one repeat or try the example to see how retries affect savings.';
    }
  }

  el('example').addEventListener('click', () => {
    el('sample').hidden = false;
    el('tasks').value = '10';
    el('matched').checked = true;
    el('source').value = 'estimate';
    rounds.replaceChildren();
    const base = { first: 8, success: 9, attempts: 12, spend: '0.90' };
    addRound([base, { first: 8, success: 9, attempts: 11, spend: '0.54' }]);
    addRound([base, { first: 7, success: 9, attempts: 13, spend: '0.54' }]);
    update();
  });
  el('reset').addEventListener('click', () => {
    form.reset();
    el('sample').hidden = true;
    rounds.replaceChildren();
    addRound();
    update();
    el('tasks').focus();
  });
  el('add').addEventListener('click', () => {
    addRound();
    update();
    rounds.lastChild.querySelector('input').focus();
  });
  el('remove').addEventListener('click', () => {
    rounds.lastChild.remove();
    update();
    el('add').focus();
  });
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', update);
  addRound();
  update();
})();
