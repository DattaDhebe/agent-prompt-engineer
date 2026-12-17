'use strict';

const workloads = {
  code: 'Code fixes', extraction: 'Data extraction',
  classification: 'Classification', writing: 'Writing',
};
const controls = document.getElementById('controls');
const decision = document.getElementById('decision');
const grid = document.getElementById('workloads');
const cache = document.getElementById('cache');
const variant = document.getElementById('variant');
const methodNote = document.getElementById('methodNote');

function dollars(value) {
  if (!Number.isFinite(value)) return 'Undefined';
  return '$' + (value > 0 && value < 0.000001 ? value.toPrecision(6) : value.toFixed(6));
}

function change(savings) {
  if (!Number.isFinite(savings)) return 'Undefined';
  if (!savings) return 'Unchanged';
  const percent = Math.abs(savings * 100);
  const label = percent < 0.1 ? '<0.1' : percent < 30 && percent >= 29.95 ? '<30' : percent.toFixed(1);
  return label + '% ' + (savings > 0 ? 'lower' : 'higher');
}

function newRow(body, label) {
  const row = body.insertRow();
  const th = document.createElement('th');
  th.scope = 'row';
  th.textContent = label;
  row.append(th);
  return row;
}

function card(id, agent, mode, dataset, label) {
  const report = dataset[mode][agent][id];
  const other = dataset[mode === 'cold' ? 'observed' : 'cold'][agent][id];
  const eligible = [report, other].every(r => r.meetsTarget === true && !r.inconclusive);
  const panel = document.getElementById('workload').content.firstElementChild.cloneNode(true);
  const title = panel.querySelector('h2');
  title.id = id;
  title.textContent = workloads[id];
  panel.setAttribute('aria-labelledby', id);
  const badge = panel.querySelector('.badge');
  badge.textContent = eligible ? 'Meets target' : 'Keep original';
  badge.classList.toggle('eligible', eligible);
  const body = panel.querySelector('tbody');
  for (const [name, run] of [['Original', report.baseline], [label, report.optimized]]) {
    const row = newRow(body, name);
    const passes = row.insertCell();
    passes.textContent = run.first + '/' + run.attempts;
    const bar = document.createElement('meter');
    bar.setAttribute('aria-hidden', 'true');
    bar.max = run.attempts;
    bar.value = run.first;
    passes.append(bar);
    row.insertCell().textContent = dollars(run.costPerSuccess);
  }
  panel.querySelector('.delta').textContent = 'Cost · ' + change(report.savings);
  const details = panel.querySelector('details');
  details.open = grid.querySelector('#' + id)?.closest('article').querySelector('details').open ?? false;
  const message = eligible ? 'Both cache pricing options meet the target.' :
    report.meetsTarget ? 'The other cache pricing option misses the target.' : report.reasons.join(' ');
  panel.querySelector('.reason').textContent = message;
  panel.querySelector('.repeats thead th:nth-child(3)').textContent = label;
  const repeats = panel.querySelector('.repeats tbody');
  for (const trial of report.byRepeat) {
    const row = newRow(repeats, trial.repeat);
    for (const run of [trial.baseline, trial.optimized]) {
      const cost = document.createElement('small');
      cost.textContent = dollars(run.costPerSuccess);
      row.insertCell().append(run.first + '/' + run.attempts, cost);
    }
    row.insertCell().textContent = change(trial.savings);
  }
  return panel;
}

function render() {
  const agent = controls.querySelector('input:checked').value;
  const selected = variant.value === 'selective';
  const dataset = selected ? selectiveReport : agentReport;
  const label = selected ? 'Selective' : 'Routine';
  const cards = Object.keys(workloads).map(id => card(id, agent, cache.value, dataset, label));
  grid.replaceChildren(...cards);
  const count = grid.querySelectorAll('.eligible').length;
  const name = agent === 'codex' ? 'Codex' : 'Claude Code';
  decision.textContent = name + ' · ' + count + ' of ' + cards.length +
    ' workloads meet the target under both cache pricing options. The goal is 30% lower cost with no loss in accuracy.';
  methodNote.hidden = !selected;
  methodNote.textContent = selected ? 'The selector recognized 8 of 12 tasks. It left four unchanged. ' +
    (agent === 'codex' ? 'The test runner prepared the selected instruction in a temporary AGENTS.md before launch. The Codex hook did not activate in an untrusted test project.' :
      'Claude Code ran a local hook automatically on each request.') : '';
}

if (typeof agentReport === 'undefined' || typeof selectiveReport === 'undefined') {
  decision.textContent = 'Recorded results unavailable. See the evidence on GitHub.';
} else {
  render();
  controls.hidden = false;
  controls.addEventListener('change', render);
}
