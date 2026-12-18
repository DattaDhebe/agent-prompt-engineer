'use strict';

const retryView = (() => {
  const totals = document.getElementById('retry-totals');
  const pairs = document.getElementById('retry-pairs');
  const arms = [['baseline', 'Standard'], ['optimized', 'Short retry']];
  const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
  const spend = (rows, key) => rows.every(r => Number.isFinite(r[key])) ? dollars(sum(rows, key)) : 'Unknown';
  const passes = r => r.meetsTarget && !r.inconclusive;

  function check(agent, id, current) {
    if (arms.some(([arm]) => !Number.isFinite(current[arm].variableCost))) {
      return { eligible: false, unknown: true, reason: 'Missing usage prevents a cost comparison for this workload.' };
    }
    if (!passes(current)) return { eligible: false, reason: current.reasons.join(' ') };
    for (const [view, rule] of [[retryReport.results, 'All writing calls'], [retryReport.stopped, 'Stop at first pass']]) {
      for (const [band, prices] of [['observed', 'observed cache usage'], ['cold', 'full input prices']]) {
        const other = view[band][agent][id];
        if (!passes(other)) return { eligible: false, reason: rule + ' · ' + prices + '. ' + other.reasons.join(' ') };
      }
    }
    return { eligible: true, reason: 'Both writing cost rules meet the target at both prices.' };
  }

  function row(body, name, runs, details, cost) {
    const tr = newRow(body, name);
    const tasks = sum(runs, 'attempts');
    tr.insertCell().textContent = sum(runs, 'first') + '/' + tasks;
    tr.insertCell().textContent = sum(runs, 'success') + '/' + tasks;
    tr.insertCell().textContent = sum(details, 'calls');
    tr.insertCell().textContent = cost;
  }

  function show(reports, mode) {
    const groups = Object.values(reports);
    const body = totals.tBodies[0];
    const failed = pairs.tBodies[0];
    body.replaceChildren();
    failed.replaceChildren();
    for (const [arm, name] of arms) {
      const runs = groups.map(r => r[arm]);
      const details = groups.map(r => r.detail[arm]);
      row(body, name, runs, details, spend(runs, 'variableCost'));
      for (const [key, label] of [['identical', 'Identical'], ['other', 'Other']]) {
        const subset = details.map(r => r[key]);
        const tr = newRow(failed, name);
        tr.cells[0].setAttribute('aria-label', name + ' · ' + label + ' replies');
        tr.insertCell().textContent = label;
        tr.insertCell().textContent = sum(subset, 'sequences');
        tr.insertCell().textContent = sum(subset, 'recovered');
        tr.insertCell().textContent = spend(subset, 'cost');
      }
    }
    document.getElementById('retry-description').textContent = mode === 'results' ?
      'Reviewers graded writing later, so all three calls count even after a pass. Other tasks stopped at the first pass.' :
      'This replay drops writing calls after the first pass. It keeps their effects on the cache. Other tasks already stopped at the first pass.';
  }

  function table(panel, report) {
    panel.classList.add('retry');
    const head = totals.tHead.cloneNode(true);
    head.querySelector('th:last-child').textContent = 'Cost per pass';
    panel.querySelector('thead').replaceWith(head);
    const body = panel.querySelector('tbody');
    for (const [arm, name] of arms) {
      const run = report[arm];
      const cost = Number.isFinite(run.variableCost) ? dollars(run.costPerSuccess) : 'Unknown';
      row(body, name, [run], [report.detail[arm]], cost);
    }
    panel.querySelector('.repeats thead th:nth-child(2)').textContent = 'Standard';
    panel.querySelector('.repeats caption').textContent = 'First passes, estimated cost per eventual pass and passes by the third attempt';
  }

  return { check, show, table };
})();
