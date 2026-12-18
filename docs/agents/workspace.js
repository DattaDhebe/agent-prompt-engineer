'use strict';

const workspaceView = (() => {
  function checkedPair(report, pair) {
    return [report[pair], pair === 'role' ? 'Short' : 'Short + checks', pair === 'feedback' ? 'Short' : 'Standard'];
  }

  function linkedPair(report, pair) {
    return [report[pair], pair === 'role' ? 'Short' : 'Short + file', pair === 'attachment' ? 'Short' : 'Standard'];
  }

  function linkedAuditRows({ tally }) {
    const { requested, correct, missed, wrong, controls, unwanted } = tally;
    return [
      ['Requests', [requested, controls]],
      ['Correct file', [correct, '—']],
      ['No file', [missed, controls - unwanted]],
      ['Wrong or unwanted', [wrong, unwanted]],
    ];
  }

  function auditRows({ tally }) {
    const labels = {
      code: 'Code fixes', extraction: 'Extraction', classification: 'Classification', writing: 'Writing', controls: 'Controls',
    };
    return Object.entries(labels).map(([key, label]) => {
      const { requests, correctGuide, unchanged, wrong } = tally[key];
      return [label, [requests, correctGuide, unchanged, wrong]];
    });
  }

  function guidedDecision(selection, reports, count, sources) {
    const groups = Object.values(reports);
    const native = typeof sources === 'boolean';
    const subject = native ? 'The hook selection audit' : 'The guide selection audit';
    const audit = subject + (selection.eligible ? ' passed.' : ' blocks rollout for both clients.');
    const sourceIssue = sources === false ? ' A reminder misidentified the source of a project task.' : '';
    const comparison = groups.some(g => g.baseline.unknownCalls || g.optimized.unknownCalls) ?
      'Missing charges make the cost comparison inconclusive.' :
      count + ' of ' + groups.length + ' workloads cleared the 30% savings and accuracy checks in every repeat at both prices.';
    return audit + sourceIssue + ' ' + comparison + (native ? ' Keep the hook off.' : ' Keep the standard role.');
  }

  function nativeSourceStatus(sources) {
    return sources ? 'All selected reminders matched the project tasks’ source requirements.' :
      'At least one reminder got the source requirement wrong, blocking rollout for both clients.';
  }

  function outcomes(saves) {
    if (!saves) return '';
    const { failedFirst, revised, recovered, lastPublicPass, accepted, missing } = saves;
    const first = failedFirst
      ? 'Of ' + failedFirst + ' that failed public tests on the first save, ' + revised +
        ' had another edit and ' + recovered + ' passed full grading.'
      : 'No recorded first save failed a public test.';
    const last = lastPublicPass
      ? ' Of ' + lastPublicPass + ' with a final save that passed public tests, ' + accepted + ' passed full grading.'
      : '';
    return 'Repair sessions · ' + first + last + (missing ? ' Missing tool history in ' + missing + '.' : '');
  }

  function breakdown(reports, scope, round, study = 'workspace') {
    const native = study === 'native';
    const guides = native || study === 'guided' || study === 'steady';
    const mixed = guides || ['desk', 'checked', 'linked'].includes(study);
    const groups = scope === 'all' ? Object.values(reports) : [reports[scope]];
    const runs = round === 'all' ? groups : groups.map(g => g.byRepeat.find(r => r.repeat === Number(round)));
    const sides = ['baseline', 'optimized'];
    const sum = field => sides.map(arm => runs.reduce((n, run) => n + field(run[arm]), 0));
    function matched(key, label) {
      const count = field => sum(row => row[key]?.[field] ?? 0);
      const attempts = count('attempts');
      const first = count('first');
      const unknown = count('unknown');
      const cost = count('spend').map((value, i) => first[i] && !unknown[i] ? value / first[i] : null);
      return [
        [label + ' passes', first.map((n, i) => attempts[i] ? n + '/' + attempts[i] : '—'), String],
        [label + ' tokens', count('tokens').map((n, i) => unknown[i] ? null : n), n => n === null ? '—' : number(n)],
        [label + ' cost/pass', cost, dollars],
      ];
    }
    const passes = (correct, total) => {
      const totals = sum(run => run[total]);
      return sum(run => run[correct]).map((n, i) => totals[i] ? n + '/' + totals[i] : '—');
    };
    const firstInput = () => {
      const attempts = sum(r => r.attempts);
      return sum(r => r.initialInput).map((n, i) =>
        !attempts[i] || runs.some(run => run[sides[i]].initialInput == null) ? null : Math.round(n / attempts[i]));
    };
    function costPerPass(first = sum(r => r.first)) {
      // One attempt per session and no paid setup in this study.
      const unknown = sum(r => r.unknownCalls);
      return sum(r => r.variableCost).map((cost, i) => first[i] && !unknown[i] ? cost / first[i] : null);
    }
    // The study rejects any cleanup that changed an already correct reply.
    const before = study === 'steady' ? sum(r => r.first - r.recovered) : null;
    return {
      pairs: guides ? [...matched('selected', 'Selected'), ...matched('fallback', 'Fallback')] : [],
      spend: native ? [
        ['Pass · first call', sum(r => r.spendByCall.passed.first), dollars],
        ['Pass · later calls', sum(r => r.spendByCall.passed.later), dollars],
        ['Fail · first call', sum(r => r.spendByCall.failed.first), dollars],
        ['Fail · later calls', sum(r => r.spendByCall.failed.later), dollars],
      ] : [],
      delivery: study === 'steady' ? [
        ['JSON replies changed', sum(r => r.delivered)],
        ['Passes recovered', sum(r => r.recovered)],
        ['Passes before cleanup', before],
        ['Cost/pass before cleanup', costPerPass(before), dollars],
      ] : [],
      outcomes: study === 'checked' ? outcomes(runs.find(r => r.optimized.saves)?.optimized.saves) : '',
      usage: [
        ['Sessions', sum(r => r.attempts)],
        ...(study === 'sources' ? [['Correct results', sum(r => r.correct)]] : []),
        ['First passes', sum(r => r.first)],
        ...(mixed ? [
          ['Read or found content', sum(r => r.modelReads)],
          ['Missed lookup', sum(r => r.noLookup)],
          [study === 'checked' ? 'Requested checks' : 'Ran checks', sum(r => r.checked)],
        ] : [[study === 'sources' ? 'No lookup credit' : 'No content read', sum(r => r.noLookup)]]),
        ['Edited a file', sum(r => r.edited)],
        ['Call limit reached', sum(r => r.statuses.limit)],
        ['Client exits', sum(r => r.statuses.exit)],
        ...(mixed ? [
          ['Avg. first input', firstInput(), n => n === null ? '—' : number(n)],
          ['Metered calls', sum(r => r.calls)],
          ['Unverified calls', sum(r => r.unknownCalls)],
        ] : [['Model calls', sum(r => r.calls)]]),
        ['Fresh input tokens', sum(r => r.input)],
        ['Cache reads', sum(r => r.cacheRead)],
        ['Cache writes', sum(r => r.cacheWrite)],
        ['Output tokens', sum(r => r.output)],
        [mixed ? 'Known spend' : 'Trial spend', sum(r => r.variableCost), dollars],
        ...(['linked', 'steady', 'native'].includes(study) ? [['Cost per pass', costPerPass(), dollars]] : []),
      ],
      subsets: mixed ? [
        ['Self-contained', passes('inlinePassed', 'inline'), String],
        ['Needs a file', passes('filePassed', 'fileTasks'), String],
      ] : [],
      feedback: study === 'checked' ? [
        ['Passed', sum(r => r.autoPass)],
        ['Failed', sum(r => r.autoFail)],
        ['Unavailable', sum(r => r.unavailable)],
      ] : [],
      guided: guides ? [
        [native ? 'Reminder selected' : 'Guide selected', sum(r => r.guided)],
        [native ? 'Passed with reminder' : 'Passed with guide', sum(r => r.guidedPassed)],
        [native ? 'Wrong task' : 'Wrong guide', sum(r => r.wrong)],
        [native ? 'No reminder' : 'Default role', sum(r => r.attempts - r.guided)],
      ] : [],
      files: study === 'sources' || study === 'linked' ? [
        ['File attached', sum(r => r.attached)],
        ...(study === 'linked' ? [['Delivery only', sum(r => r.attachmentOnly)]] : []),
        ['Wrong file', sum(r => r.wrongSource)],
        ...(study === 'sources' ? [['Tool lookup hit', sum(r => r.modelReads)]] : []),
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

  function repeats(study) {
    const round = document.getElementById('workspace-round');
    const fourth = round.querySelector('[value="4"]');
    const four = study === 'steady' || study === 'native';
    if (four && !fourth) round.add(new Option('4', '4'));
    if (!four && fourth) {
      if (round.value === '4') round.value = 'all';
      fourth.remove();
    }
    round.options[0].textContent = four ? 'All four' : 'All three';
  }

  function show(reports, study, label, baseline = 'Standard', selection) {
    const info = document.getElementById('workspace-info');
    for (const node of info.querySelectorAll('[data-study]')) node.hidden = !node.dataset.study.split(' ').includes(study);
    for (const header of info.querySelectorAll('.route-grid thead th:nth-child(2)')) header.textContent = baseline;
    for (const header of info.querySelectorAll('.route-grid thead th:last-child')) header.textContent = label;
    const scope = document.getElementById('workspace-scope');
    const round = document.getElementById('workspace-round');
    const { usage, files, subsets, actions, feedback, outcomes, guided, pairs, delivery, spend } =
      breakdown(reports, scope.value, round.value, study);
    const note = document.getElementById('save-outcomes');
    note.textContent = outcomes;
    note.hidden = !outcomes;
    fill('workspace-usage', usage);
    if (files.length) fill('workspace-files', files);
    if (subsets.length) fill('workspace-subsets', subsets);
    if (feedback.length) fill('workspace-feedback', feedback);
    if (delivery.length) fill('steady-delivery', delivery);
    if (spend.length) fill('native-spend', spend);
    if (guided.length) {
      fill('workspace-guided', guided);
      fill('guide-matched', pairs);
      const audit = auditRows(selection);
      const total = audit.reduce((sum, [, [requests]]) => sum + requests, 0);
      const native = study === 'native';
      document.getElementById('workspace-guided').caption.textContent =
        native ? 'Hook reminders in project sessions' : 'Guide use in project sessions';
      document.getElementById('guide-audit').caption.textContent =
        (native ? 'Hook selection on ' : 'Guide selection on ') + total + ' separate held-out requests';
      fill('guide-audit', audit);
    }
    if (study === 'linked') {
      fill('linked-audit', linkedAuditRows(selection));
      document.getElementById('linked-audit-status').textContent = selection.eligible ?
        'The file selector passed the audit.' : 'The file selector failed the audit.';
    }
    fill('workspace-tools', actions);
    document.getElementById('workspace-summary').textContent = scope.selectedOptions[0].textContent + ' · ' +
      (round.value === 'all' ? 'All repeats' : 'Repeat ' + round.value) +
      '. Activity and repeat filters affect only these tables. The cards below compare ' +
      round.options[0].textContent.toLowerCase() + ' repeats.';
  }

  function annotate(panel, report, baseline = 'Standard') {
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
    rows[0].cells[0].textContent = baseline;
    rows[0].insertCell(2).textContent = number(report.baseline.calls);
    rows[1].insertCell(2).textContent = number(report.optimized.calls);
    panel.querySelector('.repeats thead th:nth-child(2)').textContent = baseline;
    panel.querySelector('.repeats caption').textContent = missing ?
      'First passes, cost per pass and metered calls only' : 'First passes, cost per pass and model calls';
  }

  return { checkedPair, linkedPair, linkedAuditRows, auditRows, guidedDecision, nativeSourceStatus, breakdown, repeats, show, annotate };
})();
