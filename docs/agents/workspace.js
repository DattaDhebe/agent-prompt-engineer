'use strict';

const workspaceView = (() => {
  function breakdown(reports, scope, round, study = 'workspace') {
    const groups = scope === 'all' ? Object.values(reports) : [reports[scope]];
    const runs = round === 'all' ? groups : groups.map(g => g.byRepeat.find(r => r.repeat === Number(round)));
    const sides = ['baseline', 'optimized'];
    const sum = field => sides.map(arm => runs.reduce((n, run) => n + field(run[arm]), 0));
    const passes = (correct, total) => {
      const totals = sum(run => run[total]);
      return sum(run => run[correct]).map((n, i) => totals[i] ? n + '/' + totals[i] : '—');
    };
    return {
      usage: [
        ['Sessions', sum(r => r.attempts)],
        ...(study === 'sources' ? [['Correct results', sum(r => r.correct)]] : []),
        ['First passes', sum(r => r.first)],
        ...(study === 'desk' ? [
          ['Read or found content', sum(r => r.modelReads)],
          ['Missed lookup', sum(r => r.noLookup)],
          ['Ran checks', sum(r => r.checked)],
        ] : [[study === 'sources' ? 'No lookup credit' : 'No content read', sum(r => r.noLookup)]]),
        ['Edited a file', sum(r => r.edited)],
        ['Call limit reached', sum(r => r.statuses.limit)],
        ['Client exits', sum(r => r.statuses.exit)],
        ...(study === 'desk' ? [
          ['Avg. first input', sum(r => r.initialInput).map((n, i) => Math.round(n / sum(r => r.attempts)[i]))],
          ['Metered calls', sum(r => r.calls)],
          ['Unverified calls', sum(r => r.unknownCalls)],
        ] : [['Model calls', sum(r => r.calls)]]),
        ['Fresh input tokens', sum(r => r.input)],
        ['Cache reads', sum(r => r.cacheRead)],
        ['Cache writes', sum(r => r.cacheWrite)],
        ['Output tokens', sum(r => r.output)],
        [study === 'desk' ? 'Known spend' : 'Trial spend', sum(r => r.variableCost), dollars],
      ],
      subsets: study === 'desk' ? [
        ['Self-contained', passes('inlinePassed', 'inline'), String],
        ['Needs a file', passes('filePassed', 'fileTasks'), String],
      ] : [],
      files: study === 'sources' ? [
        ['File attached', sum(r => r.attached)],
        ['Wrong file', sum(r => r.wrongSource)],
        ['Tool lookup hit', sum(r => r.modelReads)],
        ['Attached bytes', sum(r => r.sourceBytes)],
      ] : [],
      actions: [
        ['List files', sum(r => r.toolCounts.list_files)],
        ['Search', sum(r => r.toolCounts.search)],
        ['Read file', sum(r => r.toolCounts.read_file)],
        ['Write file', sum(r => r.toolCounts.write_file)],
        ['Run checks', sum(r => r.toolCounts.check)],
        ['Invalid calls', sum(r => r.toolCounts.invalid)],
        ['All actions', sum(r => r.tools)],
        ['Unsuccessful', sum(r => r.toolFailures)],
        ['Tool output bytes', sum(r => r.bytes)],
      ],
    };
  }

  function fill(id, rows) {
    const body = document.getElementById(id).tBodies[0];
    body.replaceChildren();
    for (const [label, values, format = number] of rows) {
      const row = newRow(body, label);
      for (const n of values) row.insertCell().textContent = format(n);
    }
  }

  function show(reports, study, label) {
    const info = document.getElementById('workspace-info');
    for (const node of info.querySelectorAll('[data-study]')) node.hidden = node.dataset.study !== study;
    for (const header of info.querySelectorAll('thead th:last-child')) header.textContent = label;
    const scope = document.getElementById('workspace-scope');
    const round = document.getElementById('workspace-round');
    const { usage, files, subsets, actions } = breakdown(reports, scope.value, round.value, study);
    fill('workspace-usage', usage);
    if (files.length) fill('workspace-files', files);
    if (subsets.length) fill('workspace-subsets', subsets);
    fill('workspace-tools', actions);
    document.getElementById('workspace-summary').textContent = scope.selectedOptions[0].textContent + ' · ' +
      (round.value === 'all' ? 'All repeats' : 'Repeat ' + round.value) +
      '. These filters affect the activity tables only. The cards below compare all three repeats.';
  }

  function annotate(panel, report) {
    panel.classList.add('workspace');
    const table = panel.querySelector('table');
    const head = table.tHead.rows[0];
    const calls = document.createElement('th');
    calls.scope = 'col';
    const missing = report.baseline.unknownCalls || report.optimized.unknownCalls;
    calls.textContent = missing ? 'Metered' : 'Calls';
    head.cells[2].textContent = 'Cost per pass';
    head.insertBefore(calls, head.cells[2]);
    const rows = table.tBodies[0].rows;
    rows[0].cells[0].textContent = 'Standard';
    rows[0].insertCell(2).textContent = number(report.baseline.calls);
    rows[1].insertCell(2).textContent = number(report.optimized.calls);
    panel.querySelector('.repeats thead th:nth-child(2)').textContent = 'Standard';
    panel.querySelector('.repeats caption').textContent = missing ?
      'First passes, cost per pass and metered calls only' : 'First passes, cost per pass and model calls';
  }

  return { breakdown, show, annotate };
})();
