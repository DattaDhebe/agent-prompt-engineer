'use strict';

const workloads = {
  test: 'Test command', build: 'Build command',
  code: 'Code fixes', extraction: 'Data extraction',
  classification: 'Classification', writing: 'Writing',
};
const controls = document.getElementById('controls');
const decision = document.getElementById('decision');
const grid = document.getElementById('workloads');
const cache = document.getElementById('cache');
const setup = document.getElementById('setup');
const variant = document.getElementById('variant');
const methodNote = document.getElementById('methodNote');
const demo = document.getElementById('try-json');
const promptBox = document.getElementById('raw-request');
const help = document.getElementById('try-help');
const originalHelp = help.textContent;
const reply = document.getElementById('reply');
const delivered = document.getElementById('delivered');
const statusText = document.getElementById('filter-status');
const copy = document.getElementById('copy');
const cacheInfo = document.getElementById('cache-info');
const prefixMode = document.getElementById('prefix-mode');
const batchInfo = document.getElementById('batch-info');
const commonInfo = document.getElementById('common-info');
const customRates = ['rate-input', 'rate-reads', 'rate-output'].map(id => document.getElementById(id));
const briefPanel = document.getElementById('try-brief');
const solo = document.getElementById('solo');
const briefRequest = document.getElementById('brief-request');
const lookupPanel = document.getElementById('try-lookup');
const lookupRequest = document.getElementById('lookup-request');
const lookupAnswer = document.getElementById('lookup-answer');
const lookupState = document.getElementById('lookup-state');
const lookupCopy = document.getElementById('lookup-copy');
const lookupMode = document.getElementById('lookup-mode');
const comparison = document.getElementById('checked-pair');
const linkedComparison = document.getElementById('linked-pair');
const readPrice = document.getElementById('read-price');
const retryMode = document.getElementById('retry-mode');
const number = n => n.toLocaleString('en-US');
const freshStudy = () => ['prefix', 'recheck'].includes(variant.value);
const revisionStudy = () => variant.value === 'lean' ? leanReport : variant.value === 'revision' ? revisionReport : null;
const workspaceStudies = {
  workspace: [typeof workspaceReport === 'undefined' ? null : workspaceReport, 'APE'],
  sources: [typeof sourcesReport === 'undefined' ? null : sourcesReport, 'Attach'],
  desk: [typeof deskReport === 'undefined' ? null : deskReport, 'Short'],
  guided: [typeof guidedReport === 'undefined' || !guidedReport?.selection ? null : guidedReport, 'Guided'],
  steady: [typeof steadyReport === 'undefined' || !steadyReport?.selection ||
    typeof workspaceView === 'undefined' || !workspaceView.repeats ? null : steadyReport, 'Steady'],
  native: [typeof nativeReport === 'undefined' || !nativeReport?.selection || typeof nativeReport.sources !== 'boolean' ||
    typeof workspaceView === 'undefined' || !workspaceView.nativeSourceStatus ? null : nativeReport, 'Hook'],
  get linked() {
    if (!linkedComparison || typeof linkedReport === 'undefined' || !linkedReport?.combined?.selection ||
        typeof workspaceView === 'undefined' || !workspaceView.linkedPair) return [null];
    return workspaceView.linkedPair(linkedReport, linkedComparison.value);
  },
  get checked() {
    if (!comparison || typeof checkedReport === 'undefined' || typeof workspaceView === 'undefined' ||
        !workspaceView.checkedPair) return [null];
    return workspaceView.checkedPair(checkedReport, comparison.value);
  },
};

function previewBrief() {
  const id = briefRules.standaloneTopic(briefRequest.value);
  const audit = briefReport.intent[id];
  document.getElementById('brief-match').textContent = id ? 'Proposed role · ' + workloads[id] : 'Keep the original instructions';
  document.getElementById('brief-role').textContent = briefRules.briefRole(id) ?? '';
  document.getElementById('brief-instructions').hidden = !id;
  document.getElementById('brief-detail').textContent = !id ?
    'The experiment keeps the standard client when it cannot identify a single independent task.' :
    id === 'code' ? 'The original selector can choose this role by mistake for multiple functions or a missing log.' :
    audit.falseSelections ? 'This role failed a language check. It selected a request before the receipt was supplied. Keep the original instructions.' :
    'The selector recognized ' + audit.recognized + ' of ' + audit.eligible + ' clear requests in a separate test. ' +
      'The cards above show how often the agent completed the task correctly.';
  const preview = document.getElementById('repair-preview');
  preview.hidden = id !== 'code';
  if (!preview.hidden) {
    const { eligible, other, candidate } = soloReport.screen;
    preview.textContent = (briefRules.repairScreen(briefRequest.value) ?
      'The stricter rule also selects this role.' : 'The stricter rule keeps the original instructions.') +
      ' It recognized ' + candidate.hits + ' of ' + eligible + ' eligible fixes and selected ' +
      candidate.falseSelections + ' of ' + other + ' other requests by mistake. Both rules are experimental.';
  }
}

function showFollowUp(mode) {
  const original = briefReport.results[mode].codex.code;
  const followUp = soloReport.results[mode].codex.code;
  const body = document.getElementById('solo-rows');
  body.replaceChildren();
  for (const [i, run] of [original, followUp].entries()) {
    const row = newRow(body, i === 0 ? 'Mixed tasks' : 'Repairs only');
    for (const arm of [run.baseline, run.optimized]) {
      if (arm === null) {
        row.insertCell().textContent = 'No data';
        continue;
      }
      const price = document.createElement('small');
      price.textContent = dollars(arm.costPerSuccess);
      row.insertCell().append(arm.first + '/' + arm.attempts, price);
    }
  }
  const r = soloReport.intent.code;
  document.getElementById('solo-result').textContent = 'Codex completed ' + soloReport.completed + ' of ' +
    soloReport.planned + ' planned attempts. The second setup timed out during warmup. Its token use is unknown, so savings cannot be estimated.';
  document.getElementById('solo-decision').textContent = 'Keep the standard role. A separate language check found ' +
    r.falseSelections + ' false selections among ' + r.other + ' other requests. One asked for two functions and the other referred to a missing build log.';
}

function customPrices() {
  const study = variant.value === 'checks' ? checksReport : commonReport;
  const agent = controls.querySelector('input:checked').value;
  const [input, cacheRead, output] = customRates.map(field => field.valueAsNumber);
  const summary = document.getElementById('price-conclusion');
  const table = document.getElementById('price-table');
  const body = table.querySelector('tbody');
  body.replaceChildren();
  let count = 0;
  for (const [id, report] of Object.entries(study.results.observed[agent])) {
    const prices = reprice(report, study.warmups[agent], { input, cacheRead, output });
    if (!prices) {
      summary.textContent = 'Enter prices up to 1,000,000. Fresh input and output must be positive. Cache reads can be zero.';
      table.hidden = true;
      return;
    }
    const row = newRow(body, workloads[id]);
    const [pooled] = prices.runs;
    row.insertCell().textContent = dollars(pooled.baseline);
    row.insertCell().textContent = dollars(pooled.optimized);
    row.insertCell().textContent = change(pooled.savings);
    const round = prices.runs.findIndex(r => prices.undefinedCost ? r.savings === null :
      prices.lostAccuracy ? r.declined : r.savings < 0.3 - 8 * Number.EPSILON);
    const scope = round > 0 ? 'Round ' + (study.rounds?.[agent]?.[round - 1] ?? round) : 'Overall';
    row.insertCell().textContent = report.interruption ? 'Incomplete study' : prices.meets ? 'Meets both checks' : scope + ' · ' +
      (prices.undefinedCost ? 'zero passes in a setup' : prices.lostAccuracy ? 'accuracy dropped' : 'under 30% savings');
    if (prices.meets) count++;
  }
  table.hidden = false;
  if (study.results.observed[agent].code.interruption) {
    summary.textContent = 'Only complete pairs are priced here. Missing usage prevents a full cost comparison at any price.';
    return;
  }
  summary.textContent = (agent === 'codex' ? 'Codex' : 'Claude Code') + ' · ' + count +
    ' of 4 workloads met both checks at your prices. Each needs 30% savings and no accuracy loss overall and in every round.';
}

function commonSummary(reports) {
  const checks = variant.value === 'checks';
  commonInfo.querySelector('.heading a').hidden = checks;
  commonInfo.querySelector('.common-summary details').hidden = checks;
  for (const cell of commonInfo.querySelectorAll('th:nth-child(3)')) {
    cell.textContent = checks ? 'Task checks' : 'Shared role';
  }
  commonInfo.classList.toggle('task-checks', checks);
  const total = arm => {
    const sum = key => Object.values(reports).reduce((n, r) => n + r[arm][key], 0);
    const tokens = sum('input') + sum('cacheRead') + sum('cacheWrite') + sum('output');
    return { input: sum('input'), reads: sum('cacheRead'), output: sum('output'),
      tokens, cost: sum('variableCost'), first: sum('first') };
  };
  const original = total('baseline');
  const candidate = total('optimized');
  const attempts = Object.values(reports).reduce((n, r) => n + r.baseline.attempts, 0);
  document.getElementById('common-title').textContent = 'What changed across ' + attempts + ' attempts per setup?';
  document.getElementById('comparison-scope').textContent = (reports.code.interruption ?
    'Only complete paired rounds are shown. ' : 'Each setup used the same 24 requests three times. ') +
    'Trial spend excludes warmups. Cost per success includes every failure in those rounds and one warmup per 200 tasks.';
  const body = document.getElementById('common-usage');
  body.replaceChildren();
  for (const [label, key] of [['Fresh input', 'input'], ['Cached input', 'reads'],
    ['Output', 'output'], ['Total tokens', 'tokens'], ['Trial spend', 'cost']]) {
    const row = newRow(body, label);
    for (const setup of [original, candidate]) {
      row.insertCell().textContent = key === 'cost' ? dollars(setup[key]) : number(setup[key]);
    }
  }
  document.getElementById('common-outcome').textContent = 'First passes went from ' + original.first +
    ' to ' + candidate.first + '. Token use was ' + change(1 - candidate.tokens / original.tokens) +
    ' and estimated trial spending was ' + change(1 - candidate.cost / original.cost) + '.';
  document.getElementById('common-role').textContent = commonReport.role;
  customPrices();
}

function briefUsage(panel, id, report, agent) {
  const { baseline, optimized, activated, gained, lost } = report;
  const usage = document.createElement('dl');
  usage.className = 'brief-usage';
  const entry = (name, text) => {
    const group = document.createElement('div');
    const key = document.createElement('dt');
    const value = document.createElement('dd');
    key.textContent = name;
    value.textContent = text;
    group.append(key, value);
    usage.append(group);
  };
  const total = run => run.input + run.cacheRead + run.cacheWrite + run.output;
  entry('Shorter role used', activated + '/' + optimized.attempts);
  entry('Trial tokens', number(total(baseline)) + ' → ' + number(total(optimized)));
  entry('Passes gained / lost', gained + ' / ' + lost);
  const note = document.createElement('p');
  note.className = 'guide-note';
  if (variant.value === 'checks') {
    const { reminder, noReminder } = report;
    const pair = r => r.before + ' → ' + r.after + ' out of ' + r.attempts;
    note.textContent = 'Extra reminders · ' + reminder.attempts + '/' + optimized.attempts + ' attempts.';
    const details = panel.querySelector('details');
    const split = document.createElement('p');
    split.className = 'guide-note';
    split.textContent = (reminder.attempts ? 'Passes on tasks selected for reminders · ' + pair(reminder) + '. ' : '') +
      'Passes on tasks without reminders · ' + pair(noReminder) +
      (reminder.attempts ? '. The shorter role applied to both groups.' : '. All experimental attempts used the shorter role.');
    details.before(usage, note);
    details.append(split);
    return;
  }
  if (variant.value === 'common') {
    note.textContent = 'Estimated trial spend · ' + dollars(baseline.variableCost) + ' → ' + dollars(optimized.variableCost);
    panel.querySelector('details').before(usage, note);
    return;
  }
  const audit = briefReport.intent[id];
  note.textContent = 'Language check · ' + audit.recognized + '/' + audit.eligible +
    ' recognized, ' + audit.falseSelections + (audit.falseSelections === 1 ? ' false selection.' : ' false selections.');
  const details = panel.querySelector('details');
  details.before(usage, note);
  const { selected, unchanged } = briefReport.byRole[agent][id];
  const pair = r => r.before + ' → ' + r.after + ' out of ' + r.attempts;
  const split = document.createElement('p');
  split.className = 'guide-note';
  split.textContent = 'Passes on selected requests · ' + pair(selected) +
    '. Passes on unchanged requests · ' + pair(unchanged) + '. Sampling can change either result.';
  details.append(split);
}

function replication(agent, mode) {
  const box = document.getElementById('replication').content.firstElementChild.cloneNode(true);
  const body = box.querySelector('tbody');
  const results = [prefixReport, recheckReport].map(study => study[prefixMode.value][mode][agent].extraction);
  for (const [i, report] of results.entries()) {
    const row = newRow(body, i ? '16 new tasks' : '5 tasks');
    for (const run of [report.baseline, report.optimized]) {
      const cost = document.createElement('small');
      cost.textContent = dollars(run.costPerSuccess);
      row.insertCell().append(run.first + '/' + run.attempts, cost);
    }
  }
  box.querySelector('.replication-help').textContent =
    'Each study ran three times. The first mixed extraction with other work. The second used only new extraction requests.';
  box.querySelector('.replication-decision').textContent = prefixMode.value !== 'both'
    ? 'Diagnostic only. The main test uses automatic JSON in both setups.'
    : agent === 'codex' ? 'Accuracy held or improved in each repeat. At full input prices the saving fell below 30% in the new study.'
    : 'The new study lost one correct answer in each of the last two repeats. A lower price cannot make up for that loss.';
  return box;
}

function simulate() {
  const agent = controls.querySelector('input:checked').value;
  const prefix = freshStudy();
  const dataset = prefix ? (variant.value === 'recheck' ? recheckReport : prefixReport)[prefixMode.value] : cacheReport;
  const body = document.getElementById('price-rows');
  body.replaceChildren();
  document.getElementById('price-value').value = readPrice.value + '%';
  for (const [id, report] of Object.entries(dataset.observed[agent])) {
    const r = atReadRate(report, readPrice.valueAsNumber / 100);
    const row = newRow(body, workloads[id]);
    row.insertCell().textContent = dollars(r.original);
    const stable = row.insertCell();
    stable.textContent = dollars(r.stable);
    stable.dataset.label = document.getElementById('price-optimized').textContent;
    row.insertCell().textContent = r.undefinedRun ? 'Inconclusive' : r.lostAccuracy ? 'Accuracy fell' :
      prefix && !report.cacheImproved ? 'Cache test failed' : r.meets ? 'Pass' :
        !r.moreReads ? 'No extra hits' : 'Below target';
  }
}

function tokenChart(reports, mode, label) {
  const prefix = freshStudy();
  prefixMode.parentElement.hidden = !prefix;
  document.getElementById('prefix-help').hidden = !prefix;
  document.getElementById('prefix-protocol').hidden = variant.value !== 'prefix';
  document.getElementById('recheck-protocol').hidden = variant.value !== 'recheck';
  document.getElementById('reuse-help').hidden = prefix;
  document.getElementById('cache-protocol').hidden = prefix;
  document.getElementById('price-optimized').textContent = label;
  simulate();
  const rows = Object.values(reports);
  const bars = document.getElementById('token-bars');
  bars.replaceChildren();
  const amounts = [];
  for (const [id, name] of [['baseline', 'Original'], ['optimized', label]]) {
    const sum = key => rows.reduce((total, row) => total + row[id][key], 0);
    const fresh = sum('input') + sum('cacheWrite');
    const cached = sum('cacheRead');
    const output = sum('output');
    const total = fresh + cached + output;
    amounts.push(dollars(sum('variableCost')));
    const group = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = name + ' · ' + number(total) + ' tokens';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 1000 10');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const legend = document.createElement('div');
    let x = 0;
    for (const [label, value, category] of [['fresh', fresh, 'fresh'], ['cached', cached, 'cached'], ['output', output, 'generated']]) {
      const width = value * 1000 / total;
      const rect = document.createElementNS(svg.namespaceURI, 'rect');
      rect.setAttribute('x', x);
      rect.setAttribute('width', width);
      rect.setAttribute('height', 10);
      rect.setAttribute('class', category);
      svg.append(rect);
      x += width;
      const item = document.createElement('span');
      item.className = category;
      item.textContent = number(value) + ' ' + label;
      legend.append(item);
    }
    group.append(title, svg, legend);
    bars.append(group);
  }
  const attempts = rows.reduce((n, r) => n + r.baseline.attempts, 0);
  document.getElementById('cache-totals').textContent = 'Estimated total for the ' + attempts + ' attempts in each setup ' +
    (mode === 'observed' ? 'with cache discounts' : 'at fresh input prices') + ' · ' + amounts.join(' → ') +
    '. The chart shows each category as a share of its own total.';
}

function preview() {
  const input = reply.value;
  const auto = variant.value === 'raw';
  const eligible = !auto || detector.rawJSON(promptBox.value);
  const result = auto ? detector.automaticJSON(promptBox.value, input) : jsonObject(input);
  delivered.value = result;
  copy.disabled = !result;
  statusText.textContent = !input ? 'Waiting for a reply.' : !eligible ?
    'Unchanged. No clear request for one raw JSON object detected.' :
    auto && input.length > 65536 ? 'Unchanged. Reply exceeds the size limit.' : result === input ?
      'Unchanged. No single fenced JSON object found.' : 'Removed one Markdown fence.';
}

function dollars(value) {
  if (!Number.isFinite(value)) return 'Undefined';
  return '$' + (value > 0 && value < 0.000001 ? value.toPrecision(6) : value.toFixed(6));
}

function previewLookup() {
  if (lookupPanel.hidden) return;
  const text = lookupRequest.value;
  const result = lookupRules[lookupMode.value](text);
  const screen = document.getElementById('lookup-screen');
  const guard = recordReport.guard;
  screen.hidden = false;
  screen.textContent = 'On ' + guard.total + ' extra requests that needed more than a lookup, the original rule selected ' +
    guard.original + ' incorrectly. With the check it selected ' + guard.guarded +
    '. Switching rules keeps the recorded comparison below unchanged.';
  const unsafe = result !== null && lookupRules.guarded(text) === null;
  lookupAnswer.value = result ?? '';
  lookupCopy.disabled = result === null || unsafe;
  lookupState.textContent = !text.trim() ? 'Waiting for a request.' : result === null ?
    'Defer to the agent. The rule left this request unchanged.' : unsafe ?
    'The original rule copied a value. The conversion check would defer this request to the agent.' :
    'Answered locally with zero model tokens. Check the value against the records.';
}

function lookupDetails(report, audit) {
  const box = document.getElementById('lookup-details').content.firstElementChild.cloneNode(true);
  const body = box.querySelector('tbody');
  const { baseline, optimized } = report;
  for (const [label, format] of [
    ['Model calls', run => run.attempts - (run === optimized ? report.resolved : 0)],
    ['Fresh input', run => number(run.input)],
    ['Cached input', run => number(run.cacheRead)],
    ['Output', run => number(run.output)],
    ['Est. cost', run => dollars(run.variableCost)],
  ]) {
    const row = newRow(body, label);
    for (const run of [baseline, optimized]) row.insertCell().textContent = format(run);
  }
  box.querySelector('.lookup-cost').textContent = 'Trial cost excludes warmup. The cost per success includes one warmup per 200 requests.' +
    (report.interruption ? ' The table shows completed runs. A separate interrupted run used at least ' +
      dollars(report.interruption.amount) + ' including warmup. One call has unknown usage.' : '');
  box.querySelector('.lookup-intent').textContent = 'On a separate language test, the rule correctly answered ' +
    audit.answered + '/' + audit.eligible + ' eligible questions. Wrong answers · ' + audit.wrong +
    '. False selections · ' + audit.falseSelections + '/' + audit.unrelated + '.';
  const next = document.createElement('p');
  const link = document.createElement('a');
  link.href = 'https://github.com/DattaDhebe/ape/tree/main/eval/agent/pasted';
  link.textContent = 'Separate offline test ↗';
  next.append(link, ' · A broader rule answered ' + pastedScreen.correct + '/' + pastedScreen.total +
    ' new tasks and ' + pastedScreen.intent.answered + '/' + pastedScreen.intent.eligible +
    ' language examples correctly. No cost comparison was run for it.');
  box.append(next);
  return box;
}

function batchTotals(reports) {
  const rows = Object.values(reports);
  const sum = fn => rows.reduce((total, row) => total + fn(row), 0);
  const list = document.getElementById('batch-totals');
  list.replaceChildren();
  const attempts = sum(r => r.baseline.attempts);
  const tokens = key => sum(r => r[key].input + r[key].cacheRead + r[key].cacheWrite + r[key].output);
  for (const [label, format] of [
    ['Model calls', key => number(key === 'baseline' ? attempts : sum(r => r.calls))],
    ['Total tokens', key => number(tokens(key))],
    ['First passes', key => sum(r => r[key].first) + '/' + attempts],
    ['Estimated trial cost', key => dollars(sum(r => r[key].variableCost))],
  ]) {
    const item = document.createElement('div');
    const term = document.createElement('dt');
    const value = document.createElement('dd');
    const grouped = document.createElement('b');
    term.textContent = label;
    grouped.textContent = format('optimized');
    value.append(format('baseline') + ' → ', grouped);
    item.append(term, value);
    list.append(item);
  }
  document.getElementById('batch-summary').textContent = 'Total token use was ' +
    change(1 - tokens('optimized') / tokens('baseline')) + '. Individual retries in the grouped run · ' +
    sum(r => r.fallback) + '. Final passes · ' + sum(r => r.baseline.success) + ' → ' +
    sum(r => r.optimized.success) + ' out of ' + attempts + '. These totals exclude warmup. ' +
    'The cost per success below includes one warmup spread over 200 tasks.';
}

function change(savings) {
  if (!Number.isFinite(savings)) return 'Undefined';
  if (!savings) return 'Unchanged';
  const percent = Math.abs(savings * 100);
  const label = percent < 0.1 ? '<0.1' : percent < 30 && percent >= 29.95 ? '<30' :
    percent < 50 && percent >= 49.95 ? '<50' : percent.toFixed(1);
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

function card(id, agent, mode, dataset, label, workspaceBaseline) {
  const switchModel = variant.value === 'route' && routeView.switching();
  const revision = revisionStudy();
  const recorded = dataset[mode][agent][id];
  const report = switchModel ? routeView.scaled(recorded) : recorded;
  const other = dataset[Object.keys(dataset).find(k => k !== mode)][agent][id];
  const retry = variant.value === 'retry' ? retryView.check(agent, id, report) : null;
  const eligible = retry?.eligible ?? [report, other].every(r => r.meetsTarget === true && !r.inconclusive);
  const panel = document.getElementById('workload').content.firstElementChild.cloneNode(true);
  const title = panel.querySelector('h2');
  title.id = id;
  title.textContent = workloads[id];
  panel.setAttribute('aria-labelledby', id);
  const badge = panel.querySelector('.badge');
  const conditional = !cacheInfo.hidden && !eligible && report.meetsTarget && !report.inconclusive;
  const diagnostic = switchModel || freshStudy() && prefixMode.value !== 'both' ||
    revision && revisionView.diagnostic();
  const missedRepeat = eligible && (
    variant.value === 'prefix' && id === 'extraction' &&
      !Object.values(recheckReport.both).every(view => view[agent].extraction.meetsTarget) ||
    variant.value === 'brief' && agent === 'codex' && id === 'code' &&
      !Object.values(soloReport.results).every(view => view.codex.code.meetsTarget));
  badge.textContent = diagnostic ? 'Diagnostic' : missedRepeat ? 'First study only' :
    eligible ? 'Meets target' : conditional ? (mode === 'observed' ? 'Discount required' : 'Full price only') : 'Keep original';
  badge.classList.toggle('conditional', conditional || missedRepeat);
  badge.classList.toggle('eligible', eligible && !diagnostic && !missedRepeat);
  if (retry) {
    retryView.table(panel, report);
  } else {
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
  }
  panel.querySelector('.delta').textContent = retry?.unknown ? 'Cost unknown' : 'Cost · ' + change(report.savings);
  if (report.interruption) panel.querySelector('.delta').textContent = 'Inconclusive';
  if (report.baseline?.unknownCalls || report.optimized?.unknownCalls) {
    panel.querySelector('.delta').textContent = 'Cost unknown';
  }
  const undefinedRepeat = report.byRepeat.some(run => run.savings === null);
  if (undefinedRepeat && Number.isFinite(report.savings)) {
    panel.querySelector('.delta').textContent = 'Inconclusive';
  }
  const details = panel.querySelector('details');
  details.open = grid.querySelector('#' + id)?.closest('article').querySelector('details').open ?? false;
  const message = retry ? retry.reason : switchModel ? '' : eligible ? 'Both pricing options meet the target.' :
    report.meetsTarget ? 'The other pricing option misses the target. ' + other.reasons.join(' ') : report.reasons.join(' ');
  panel.querySelector('.reason').textContent = undefinedRepeat && Number.isFinite(report.savings) ?
    'Overall cost per success was ' + change(report.savings) +
    '. At least one repeat had zero passes in a setup, so its cost per success is undefined.' : message;
  if (revision) {
    revisionView.annotate(panel, report, details);
  } else if (workspaceBaseline) {
    workspaceView.annotate(panel, report, workspaceBaseline);
    if (variant.value === 'linked' && linkedComparison.value === 'attachment' &&
        !report.optimized.attached && !report.optimized.unknownCalls) {
      const note = document.createElement('p');
      note.className = 'guide-note';
      note.textContent = 'No file was attached for this workload. Differences can reflect generation or cache history.';
      details.before(note);
    }
  } else if (variant.value === 'dispatch') {
    const { attempts, before, after } = report.selected;
    const note = document.createElement('p');
    note.className = 'guide-note';
    note.textContent = attempts ?
      'Changed instructions on ' + attempts + '/' + report.baseline.attempts + ' attempts. First passes on those tasks · ' +
        before + ' → ' + after + '. On unchanged tasks · ' + (report.baseline.first - before) + ' → ' +
        (report.optimized.first - after) + '.' :
      'No requests selected. Any difference comes from running unchanged instructions again.';
    details.before(note);
  } else if (variant.value === 'route') {
    routeView.annotate(panel, report, details);
  } else if (variant.value === 'work') {
    const note = document.createElement('p');
    note.className = 'guide-note';
    const r = report.selectedPasses;
    note.textContent = 'Earlier command added on ' + r.attempts + '/' + report.optimized.attempts +
      ' attempts. First passes on those questions · ' + r.original + ' → ' + r.learned +
      '. On the other questions · ' + (report.baseline.first - r.original) + ' → ' +
      (report.optimized.first - r.learned) + '.';
    details.before(note);
  } else if (['brief', 'common', 'checks'].includes(variant.value)) {
    briefUsage(panel, id, report, agent);
    if (missedRepeat) panel.querySelector('.reason').textContent =
      'Both prices passed in this study. The follow-up stopped during warmup and found two selection errors.';
  } else if (report.resolved !== undefined) {
    const note = document.createElement('p');
    note.className = 'guide-note';
    note.textContent = 'Local answers · ' + report.resolved + '/' + report.optimized.attempts +
      '. Local errors · ' + report.localErrors + '. The lookup recovered ' + report.localGains +
      ' missed answers. On unchanged requests the agent gained ' + report.otherGains + ' passes and lost ' +
      report.otherLosses + '.';
    details.before(note);
  } else if (variant.value === 'batch') {
    const note = document.createElement('p');
    note.className = 'guide-note';
    const audit = batchReport.intent[id];
    note.textContent = 'Grouped ' + report.grouped + '/' + report.optimized.attempts +
      ' tasks. Model calls ' + report.baseline.attempts + ' → ' + report.calls +
      '. Individual retries · ' + report.fallback + '. Final passes ' +
      report.baseline.success + ' → ' + report.optimized.success +
      '. The detector recognized ' + audit.selected + '/' + audit.eligible +
      ' eligible requests and made ' + audit.falseSelections +
      (audit.falseSelections === 1 ? ' false selection.' : ' false selections.');
    details.before(note);
  } else if (!cacheInfo.hidden) {
    const note = document.createElement('p');
    note.className = 'guide-note';
    const share = r => (100 * r.cacheRead / (r.input + r.cacheWrite + r.cacheRead)).toFixed(1) + '%';
    note.textContent = 'Share of input served from cache · ' + share(report.baseline) + ' → ' + share(report.optimized);
    if (freshStudy()) {
      const prices = report.prices;
      note.textContent += '. Passes gained ' + report.gained + ', lost ' + report.lost + '.';
      const range = document.createElement('p');
      range.className = 'price-range';
      range.textContent = prices?.min === 0 && prices.max === 100 ? 'Passes at all tested prices in this study.' :
        prices ? 'Meets the target with cached input at ' +
        (prices.min === prices.max ? prices.max + '%' : prices.min + '–' + prices.max + '%') +
        ' of the fresh rate.' : 'No tested cache price passes every check.';
      if (report.savings === null && !report.baseline.success && !report.optimized.success) {
        panel.querySelector('.reason').textContent = 'Neither setup produced a correct answer. Cost per success is undefined.';
      }
      if (variant.value === 'prefix' && id === 'extraction' && !diagnostic) {
        const link = document.createElement('a');
        link.href = '#recheck';
        link.textContent = 'See why the repeat study fell short ↗';
        range.append(' ', link);
      }
      details.before(note, range);
    } else details.before(note);
  } else if (variant.value === 'decision') {
    const note = document.createElement('p');
    note.className = 'guide-note';
    note.textContent = 'The example appeared in ' + report.matched + '/' + report.baseline.attempts +
      ' attempts. On those attempts, gains were ' + report.selectedGains + ' and losses were ' +
      report.selectedLosses + '. With unchanged prompts, gains were ' + (report.gained - report.selectedGains) +
      ' and losses were ' + (report.lost - report.selectedLosses) + '.';
    details.before(note);
  } else if (report.matched !== undefined) {
    const note = document.createElement('p');
    note.className = 'guide-note';
    note.textContent = id === 'writing' ? 'Writing was left unchanged and reviewed blind.' :
      'Recognized ' + report.matched + '/' + report.baseline.attempts +
      ' requests. Changed ' + report.changed + ' replies. Passes gained ' + report.gained + ', lost ' + report.lost + '.';
    details.before(note);
  } else if (report.unwrapped !== undefined) {
    const note = document.createElement('p');
    note.className = 'guide-note';
    note.textContent = 'Checked ' + report.selected + '/' + report.baseline.attempts +
      ' replies for an outer fence. Removed ' + report.unwrapped + '.';
    details.before(note);
  } else if (report.selected !== undefined) {
    const note = document.createElement('p');
    note.className = 'guide-note';
    note.textContent = 'Used a shorter guide on ' + report.selected + '/' + report.optimized.attempts +
      ' requests. Input tokens ' + report.baseline.input.toLocaleString('en-US') +
      ' → ' + report.optimized.input.toLocaleString('en-US') + '. Estimated cost for 200 requests including setup ' +
      dollars(report.baseline.projectedCost) + ' → ' + dollars(report.optimized.projectedCost) + '.';
    details.before(note);
  }
  panel.querySelector('.repeats thead th:nth-child(3)').textContent = label;
  const repeats = panel.querySelector('.repeats tbody');
  for (const trial of report.byRepeat) {
    const round = variant.value === 'checks' ? checksReport.rounds[agent][trial.repeat - 1] : trial.repeat;
    const row = newRow(repeats, round);
    for (const run of [trial.baseline, trial.optimized]) {
      const cost = document.createElement('small');
      cost.textContent = retry?.unknown ? 'Unknown' : dollars(run.costPerSuccess);
      const cell = row.insertCell();
      cell.append(run.first + '/' + run.attempts, cost);
      if (workspaceBaseline) {
        const calls = document.createElement('small');
        calls.textContent = number(run.calls) + (run.calls === 1 ? ' call' : ' calls');
        cell.append(calls);
      }
      if (retry || (variant.value === 'batch' && run.first !== run.success)) {
        const final = document.createElement('small');
        final.textContent = run.success + '/' + run.attempts + (retry ? ' by third' : ' final');
        cell.append(final);
      }
    }
    row.insertCell().textContent = retry?.unknown ? 'Unknown' : change(trial.savings);
  }
  return panel;
}

function scenario(report) {
  const box = document.getElementById('accuracy').content.firstElementChild.cloneNode(true);
  const slider = box.querySelector('#target');
  const pilot = box.querySelector('#pilot');
  slider.value = grid.querySelector('#target')?.value ?? '30';
  pilot.checked = grid.querySelector('#pilot')?.checked ?? false;
  box.querySelector('.pilot span').textContent = 'Include 64 development calls (' + dollars(report.developmentCost) + ')';
  function update() {
    const { atMost, need, possible, beyondPerfect, best } = accuracyBudget(report, slider.valueAsNumber, pilot.checked);
    box.querySelector('#target-value').value = slider.value + '%';
    box.querySelector('#reach').textContent = 'The detector reached ' + atMost + ' of ' +
      (report.baseline.attempts - report.baseline.first) + ' original errors. ' +
      (atMost ? 'Correcting them all would make cost per success ' + change(best).toLowerCase() + ' overall.' :
        'It added the example only to requests that already passed.');
    box.querySelector('#threshold').textContent = need === null ?
      'A repeat had no original passes. The required gain is undefined.' :
      'Required extra passes across three repeats · ' + need + '. ' +
      (beyondPerfect ? 'Even perfect answers would miss this target in at least one comparison. Total spend would need to fall.' :
        possible ? 'The selected requests could cover this target.' :
        'The selected requests cannot cover this target in every repeat.');
  }
  slider.addEventListener('input', update);
  pilot.addEventListener('change', update);
  update();
  return box;
}

function render() {
  const agent = controls.querySelector('input:checked').value;
  const revision = revisionStudy();
  const retry = variant.value === 'retry';
  const [workspace, workspaceLabel, workspaceBaseline = 'Standard'] = workspaceStudies[variant.value] ?? [];
  const [dataset, label] = revision ? revisionView.dataset(revision) : retry ? [retryReport[retryMode.value], 'Short retry'] :
    workspace ? [workspace.results, workspaceLabel] : {
    routine: [agentReport, 'Routine'], selective: [selectiveReport, 'Selective'],
    direct: [directReport, 'Direct'], json: [jsonReport, 'Filtered'],
    automatic: [projectReport.automatic, 'Auto'], contract: [projectReport.contract, 'Pipeline'],
    context: [contextReport, 'Scoped'],
    mixed: [mixedReport.results, 'Formatted'], reuse: [cacheReport, 'Stable path'],
    prefix: [prefixReport[prefixMode.value], agent === 'codex' ? 'Stable path' : 'Stable prefix'],
    recheck: [recheckReport[prefixMode.value], agent === 'codex' ? 'Stable path' : 'Stable prefix'],
    brief: [briefReport.results, 'Shorter role'],
    common: [commonReport.results, 'Shared role'],
    checks: [checksReport.results, 'Task checks'],
    dispatch: [dispatchReport.results, 'By task'],
    route: routeView.dataset(agent),
    work: [workReport, 'With memory'],
    decision: [decisionReport.results, 'Example'],
    raw: [autoReport.results, 'Auto'],
    batch: [batchReport.results, 'Grouped'],
    records: [recordReport.results, 'Lookup'],
  }[variant.value];
  const scoped = variant.value === 'context';
  cache.parentElement.hidden = scoped;
  setup.parentElement.hidden = !scoped;
  const mode = scoped ? setup.value : cache.value;
  const reports = dataset[mode][agent];
  cacheInfo.hidden = variant.value !== 'reuse' && !freshStudy();
  if (!cacheInfo.hidden) tokenChart(reports, mode, label);
  batchInfo.hidden = variant.value !== 'batch';
  commonInfo.hidden = !['common', 'checks'].includes(variant.value);
  document.getElementById('try-checks').hidden = variant.value !== 'checks';
  document.getElementById('try-dispatch').hidden = variant.value !== 'dispatch';
  document.getElementById('retry-info').hidden = !retry;
  if (retry) retryView.show(reports, retryMode.value);
  document.getElementById('workspace-info').hidden = !workspace;
  if (typeof workspaceView !== 'undefined') workspaceView.repeats?.(variant.value);
  if (workspace) {
    const selection = variant.value === 'linked' ? linkedReport.combined.selection : workspace.selection;
    workspaceView.show(reports, variant.value, label, workspaceBaseline, selection);
    if (variant.value === 'native') {
      document.getElementById('native-source-status').textContent = workspaceView.nativeSourceStatus(workspace.sources);
    }
  }
  revisionView.show(revision, agent, reports);
  routeView.show(variant.value === 'route', agent);
  document.getElementById('try-work').hidden = variant.value !== 'work';
  if (!commonInfo.hidden) commonSummary(reports);
  briefPanel.hidden = variant.value !== 'brief';
  solo.hidden = briefPanel.hidden || agent !== 'codex';
  if (!solo.hidden) showFollowUp(mode);
  if (!briefPanel.hidden) previewBrief();
  if (!batchInfo.hidden) batchTotals(reports);
  const cards = Object.keys(reports).map(id => card(id, agent, mode, dataset, label, workspace && workspaceBaseline));
  if (variant.value === 'recheck') cards.push(replication(agent, mode));
  const lookup = variant.value === 'records';
  lookupPanel.hidden = !lookup;
  if (lookup) {
    cards.push(lookupDetails(reports.extraction, recordReport.intent));
    previewLookup();
  }
  if (variant.value === 'decision') cards.push(scenario(reports.classification));
  grid.replaceChildren(...cards);
  const count = grid.querySelectorAll('.eligible').length;
  const name = (agent === 'codex' ? 'Codex' : 'Claude Code') +
    (['checked', 'linked'].includes(variant.value) ? ' · ' + workspaceBaseline + ' → ' + workspaceLabel : '');
  const pipeline = ['json', 'contract'].includes(variant.value);
  const raw = variant.value === 'raw';
  const automatic = variant.value === 'automatic' || raw;
  demo.hidden = !pipeline && !raw;
  document.getElementById('request-preview').hidden = !raw;
  document.getElementById('try-title').textContent = raw ? 'Try the detector' : 'Try the JSON filter';
  help.textContent = raw ? 'Change the request to see when the detector removes a Markdown fence. ' +
    'This local preview runs the rule independently of client eligibility. It makes no model calls and cannot check facts.' : originalHelp;
  preview();
  const { baseline, optimized } = reports.extraction ?? reports.classification ?? reports.test;
  if (pipeline || automatic) {
    const note = document.getElementById('delivery').content.firstElementChild.cloneNode(true);
    const gained = optimized.first - baseline.first;
    if (automatic) {
      const { truePositive, falsePositive, trueNegative, falseNegative } = (raw ? autoReport : projectReport).intent;
      note.querySelector('h2').textContent = 'Did it recognize the request?';
      note.querySelector('p:not(.gain)').textContent = 'On a separate language test, it recognized ' +
        truePositive + '/' + (truePositive + falseNegative) + ' explicit requests and selected ' +
        falsePositive + '/' + (trueNegative + falsePositive) + ' unrelated or unclear requests.';
      const link = note.querySelector('a');
      link.textContent = raw ? 'Review the automatic delivery study ↗' : 'Review the language test ↗';
      link.href = 'https://github.com/DattaDhebe/ape/' +
        (raw ? 'tree/main/eval/agent/automatic' : 'blob/main/test/fixtures/raw-object-intent.json');
    } else if (variant.value === 'contract') {
      const link = note.querySelector('a');
      link.textContent = count ? 'Run the local JSON pipeline ↗' : 'Read the project study ↗';
      link.href = 'https://github.com/DattaDhebe/ape/tree/main/eval/agent/delivery' +
        (count ? '#try-a-project-with-a-fixed-output-contract' : '');
    }
    note.querySelector('.gain').textContent = (gained ? gained + ' more replies passed' : 'No additional replies passed') +
      ' out of ' + baseline.attempts +
      '. Both versions used the same ' + (baseline.input + baseline.output + baseline.cacheRead + baseline.cacheWrite)
        .toLocaleString('en-US') + ' trial tokens. No extra calls were made.';
    grid.append(note);
    decision.textContent = name + ' · ' + (count ? 'Raw JSON delivery meets both pricing tests.' :
      'The raw JSON comparison does not establish a consistent 30% saving.');
  } else if (lookup) {
    decision.textContent = name + ' · ' + (reports.extraction.interruption ?
      'Total cost is inconclusive after an interrupted run. These figures show the completed blocks only.' : count ?
      'The lookup passed both pricing checks and preserved first-attempt accuracy.' :
      'Keep the original procedure. This comparison did not pass all checks.');
  } else if (retry) {
    decision.textContent = name + ' · Inconclusive. The original run was interrupted. Keep the standard role.';
  } else if (['guided', 'steady', 'native'].includes(variant.value)) {
    decision.textContent = name + ' · ' + workspaceView.guidedDecision(workspace.selection, reports, count, workspace.sources);
  } else if (workspace && (workspace.interrupted?.agent === agent ||
      Object.values(reports).some(g => g.baseline.unknownCalls || g.optimized.unknownCalls))) {
    decision.textContent = name + ' · Inconclusive. Missing charges prevent a complete cost comparison. Keep the standard setup.';
  } else if (workspace) {
    decision.textContent = name + ' · ' + count + ' of ' + cards.length +
      ' workloads cleared 30% savings without losing accuracy across all repeats and both prices. ' +
      (workspace.qualifies[agent] ? 'Repeat independently before rollout.' : 'Keep the standard setup.');
  } else if (revision) {
    decision.textContent = revisionView.decision(name, count);
  } else if (variant.value === 'dispatch') {
    decision.textContent = reports.code.interruption ?
      name + ' · Inconclusive. Two client exits left total cost unknown. Only round 1 has a complete pair.' :
      name + ' · ' + count + ' of 4 workloads passed at both cache prices. Keep the standard role.';
  } else if (variant.value === 'route') {
    if (routeView.switching()) {
      const trials = Object.values(reports).map(routeView.scaled);
      const hit = key => trials.filter(r => r[key]).length;
      decision.textContent = name + ' · Model switch only. At the selected prices, ' + hit('clears30') +
        ' of 4 workloads clear 30% savings and ' + hit('clears50') + ' clear 50% without an accuracy drop in any repeat.';
    } else {
      decision.textContent = name + ' · ' + count + ' of 4 workloads passed at both cache prices. ' +
        'All four must pass before using a shorter role for every task.';
    }
  } else if (variant.value === 'work') {
    decision.textContent = name + ' · Keep the standard setup. The selector missed too many command questions in an independent test.';
  } else if (variant.value === 'batch') {
    decision.textContent = name + ' · ' + count + ' of 4 workloads passed the cost, accuracy and language checks.';
  } else if (variant.value === 'checks' && reports.code.interruption) {
    decision.textContent = name + ' · Inconclusive. A client failure left total cost unknown. Keep the original instructions.';
  } else if (variant.value === 'common' || variant.value === 'checks') {
    const study = variant.value === 'checks' ? checksReport : commonReport;
    decision.textContent = name + ' · ' + count + ' of 4 workloads passed both pricing and accuracy checks. ' +
      (study.qualifies[agent] ? 'Repeat independently before rollout.' :
        'The role applies to every request, so all four must pass. Keep the original instructions.');
  } else if (variant.value === 'brief') {
    decision.textContent = name + ' · ' + (agent === 'codex' ?
      'Code fixes passed in the mixed study only. The follow-up found two role selection errors.' :
      'No workload passed every check.') + ' The regular launcher keeps its original role.';
  } else if (variant.value === 'decision') {
    decision.textContent = name + ' · ' + (count ? 'Repeat the study before enabling this example.' :
      'Keep the original request. The example missed the deployment criteria.');
  } else if (variant.value === 'recheck') {
    decision.textContent = name + ' · ' + (prefixMode.value === 'both'
      ? 'Keep the original launcher. The repeat study missed at least one required check.'
      : 'Diagnostic only. Changing the JSON setting does not qualify the cache change.');
  } else if (!cacheInfo.hidden) {
    const passing = Object.values(reports).filter(r => r.meetsTarget && !r.inconclusive).length;
    decision.textContent = name + ' · ' + passing + ' of 4 workloads meet the target ' +
      (mode === 'observed' ? 'at the assumed cache discount.' : 'when all input is charged at the fresh rate.') +
      ' Keep the original setup.';
  } else {
    decision.textContent = name + ' · ' + count + ' of ' + cards.length +
      ' workloads meet the target under both pricing options. The goal is 30% lower cost with no loss in accuracy.';
  }
  if (variant.value === 'linked' && linkedComparison.value !== 'role') {
    decision.textContent += linkedReport.combined.selection.eligible ?
      ' The file selection audit passed.' : ' The file selection audit blocks both file comparisons.';
  }
  const { selected, eligible, falseSelections, unrelated } = decisionReport.intent;
  const notes = {
    native: 'Each client attempted 16 synthetic projects four times per setup, for 256 sessions overall. ' +
      'Both requested temperature zero on local Qwen3 4B Instruct. Each session allowed eight calls with up to 2,048 output tokens each. ' +
      'Estimates include reminder tokens, tool turns and failures. The hook and local tools have no separate fee. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    steady: 'Each client attempted 24 synthetic projects four times per setup, for 384 sessions overall. ' +
      'Both setups requested temperature zero on local Qwen3 4B Instruct, with up to eight calls per session and 2,048 output tokens per call. ' +
      'Estimates count failures. Guide selection, JSON cleanup and tools run locally without a separate fee. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    linked: 'Each client attempted the same 16 projects three times per setup. The 288 attempts include 80 completed sessions, one timeout and 207 supplemental attempts. ' +
      'Illustrative US dollar costs count verified calls to local Qwen3 4B Instruct, including failures. Two calls lack verified usage. Local selection and tools have no separate fee. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    guided: 'Each client ran 24 new synthetic projects in three repeats. That gave 72 fresh sessions per setup on each client and 288 overall. ' +
      'Each session allowed up to eight calls to local Qwen3 4B Instruct with a limit of 2,048 output tokens per call. Estimates include failed attempts. Selection and tools run locally without a separate fee. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    checked: 'Each client ran 16 new synthetic projects three times per setup. The three comparisons reuse the same 288 fresh sessions, 96 per setup across both clients. ' +
      'Each session allowed up to eight calls to local Qwen3 4B Instruct with up to 2,048 output tokens per call. Estimates include failures. Local setup and tools have no separate fee. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    desk: 'Each client ran 24 synthetic projects three times per role, for 288 fresh sessions in total. ' +
      'Each session allowed up to eight calls to local Qwen3 4B Instruct. Costs include failed attempts. Local setup and tools have no separate fee. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    sources: 'Each client ran 16 synthetic projects across four workloads three times per setup, for 192 fresh sessions in total. ' +
      'Each session allowed up to eight calls to local Qwen3 4B Instruct and the same five tools. Failed attempts count. Local setup and tools have no separate charge. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    workspace: 'Each setup used 16 synthetic projects in three repeats. Each task started a fresh session with local Qwen3 4B Instruct and allowed up to eight model calls. ' +
      (mode === 'observed' ? 'Cache reads cost 10% of fresh input.' : 'All input is repriced at the fresh rate.'),
    retry: 'Both setups used the standard role first with local Qwen3 4B Instruct. First replies can vary. ' +
      'Only the short retry setup changed roles on attempts two and three. The model saw the same request each time, without prior replies or grades.',
    revision: 'Each setup answered 32 new requests three times with local Qwen3 4B Instruct. ' +
      'Both prices include failures and a warmup per 200 requests. The earlier scores below came from different tasks.',
    lean: 'Each setup ran 32 new tasks in three rounds with local Qwen3 4B Instruct. ' +
      'All three setups received the same requests and project guide. Both prices include failures and one warmup per 200 requests.',
    dispatch: 'The selector chose 4 out of 32 requests on Qwen3 4B Instruct. ' +
      (reports.code?.interruption ? 'The study includes partial results from rounds 2 and 3 in the public record.' :
        'All three rounds count, including failures and unchanged requests.') +
      (agent === 'codex' ? ' Selected Codex turns also reused a path to an empty home.' : ''),
    route: (routeView.confirming() ? 'Eight' : 'Six') + ' tasks per workload, three repeats and one attempt per task. Prices include failures and one warmup per 200 requests. ' +
      (routeView.switching() ? 'Switching models cannot establish savings from a prompt change.' :
        'These results are experimental. The launcher is unchanged.'),
    work: 'Each setup answered 12 questions three times in a read-only npm project. The model received a verified command on three questions. ' +
      'The separate retry test used scripted calls and has no cost estimate. ' +
      (mode === 'observed' ? 'Cached input costs 10% of fresh input in this estimate.' : 'All input uses the same price.'),
    checks: (reports.code?.interruption ? 'The first baseline stopped at task 12. Only rounds ' +
      checksReport.rounds[agent].join(' and ') + ' are compared. ' : 'Each task ran three times per setup. ') +
      'The experiment used a shorter role every time and added a reminder on 6 of 24 tasks. ' +
      (agent === 'codex' ? 'Codex also reused a path with an empty home for each call. ' : '') +
      'These results measure the combined changes. ' +
      (mode === 'observed' ? 'Cached input costs 10% of fresh input in this estimate.' : 'All input uses the same price.'),
    common: 'A single short role replaced the standard role in every local read-only session, including warmups. ' +
      'The relay preserved the full user request, project instructions, system reminders and tools. ' +
      (mode === 'observed' ? 'Cached input costs 10% of fresh input in this estimate.' : 'All input uses the same price.'),
    brief: 'The selector chose a shorter role on ' + Object.values(briefReport.intent).reduce((n, r) => n + r.selected, 0) +
      ' of 32 tasks. Each task ran three times per setup. The request and project rules stayed intact. ' +
      (agent === 'claude' ? 'The custom role also omitted a Git status reminder. ' : '') +
      (mode === 'observed' ? 'Cached input costs 10% of fresh input in this estimate.' : 'All input uses the same price.'),
    records: 'The measured rule requires a request for a single plain value. It forwards all other requests to the same local model. ' +
      'Each of the 18 lookup questions ran three times.',
    batch: 'In one trusted submission, the agent grouped up to three adjacent requests of the same type. ' +
      'Each submission contained six independent tasks. A false selection on a separate 72-request test disqualifies that workload. ' +
      'These results do not apply to single requests.',
    raw: raw ? 'The detector recognized ' + reports.extraction.selected / reports.extraction.repeats +
      ' of 16 requests. Of ' + reports.extraction.unwrapped + ' unwrapped replies, ' +
      reports.extraction.stillWrong + ' still failed the exact answer check. ' +
      (count ? 'This client qualifies on the tested local configuration.' :
        'Keep the original delivery for this client.') : '',
    decision: 'This test added one example to requests that appeared to ask for a single label. ' +
      'On a separate language test, the detector recognized ' + selected + '/' + eligible +
      ' eligible requests and selected ' + falseSelections + '/' + unrelated + ' other requests.',
    reuse: 'Only the temporary folder path is reused. No files or answers carry over. The two runs have separate cold starts and the same task order. ' +
      (mode === 'observed' ? 'Cached input costs 10% of fresh input in this estimate.' : 'This reprices the same calls. It does not simulate an empty cache.'),
    recheck: (agent === 'codex' ? 'Codex keeps the empty client folder at the same path.' :
      'Claude Code omits a request fingerprint from its prompt.') +
      ' Each setup started each of three repeats with an empty cache, one warmup and 16 distinct extraction requests. ' +
      prefixMode.selectedOptions[0].textContent + '. ' +
      (mode === 'observed' ? 'Cached input costs 10% of fresh input in this estimate.' : 'All input uses the same price.'),
    prefix: (agent === 'codex' ? 'Codex keeps the temporary folder path stable.' :
      'Claude Code uses its built-in option to omit the header containing a request fingerprint.') +
      ' Every request starts in an empty client home. Each of three repeats starts a fresh local server per setup for one warmup and 20 distinct requests. ' +
      prefixMode.selectedOptions[0].textContent + '. ' +
      (mode === 'observed' ? 'Cached input costs 10% of fresh input in this estimate.' : 'This reprices the same calls.'),
    mixed: 'The agent handled 20 different tasks three times each. We checked whether it could remove formatting without a template or an extra model call. Both deliveries used the same tokens.',
    automatic: 'The detector left every reply unchanged. It is disabled. This view uses the same requests and answers as the project JSON pipeline.',
    contract: 'The receiving program always expects one raw object. Both versions use the same model calls with the project rules installed. ' +
      (agent === 'codex' ? 'More correct deliveries lowered the cost per success. Total cost stayed the same.' :
        'The original setup had zero passes in two repeats. The cost comparison is inconclusive.'),
    context: 'Cold cache. The project guide was shortened for 7 of 12 requests. Each workload had zero passes in at least one setup, so savings per correct task are undefined. ' +
      (mode === 'trial' ? 'Each setup pays for one warmup.' :
        'Each workload must recover the cost of all 74 calibration calls over 200 future requests.') +
      (agent === 'codex' ? ' An interruption left a possible extra Codex call unmetered. Total setup cost is inconclusive.' : ''),
    json: 'Ten new extraction requests. We graded each original answer twice, before and after a local formatting step. The model and its prompt stayed the same.',
    direct: 'Twelve new requests. A one-line instruction asked for direct answers. In extraction, ' +
      baseline.fenceOnly + ' original and ' + optimized.fenceOnly +
      ' direct answers failed only because of Markdown fences. All counted as failures.',
    selective: 'The selector recognized 8 of 12 tasks. It left four unchanged. ' +
      (agent === 'codex' ? 'The test runner prepared the selected instruction in a temporary AGENTS.md before launch. The Codex hook did not activate in an untrusted test project.' :
        'Claude Code ran a local hook automatically on each request.'),
  };
  methodNote.textContent = notes[variant.value] ?? '';
  if (agent === 'codex' && ['context', 'json', 'direct', 'selective', 'routine'].includes(variant.value)) {
    methodNote.textContent += (methodNote.textContent ? ' ' : '') +
      'Historical run. The local Qwen template omitted developer instructions. The new project JSON study preserves them.';
  }
  methodNote.hidden = !methodNote.textContent;
}

if (typeof jsonObject !== 'function' || typeof agentReport === 'undefined' || typeof selectiveReport === 'undefined' ||
    typeof directReport === 'undefined' || typeof jsonReport === 'undefined' || typeof contextReport === 'undefined' ||
    typeof projectReport === 'undefined' || typeof mixedReport === 'undefined' || typeof cacheReport === 'undefined' ||
    typeof prefixReport === 'undefined' || typeof recheckReport === 'undefined' ||
    typeof briefReport === 'undefined' || typeof briefRules === 'undefined' || typeof soloReport === 'undefined' ||
    typeof commonReport === 'undefined' || typeof reprice !== 'function' ||
    typeof checksReport === 'undefined' || typeof checkRules !== 'function' ||
    typeof dispatchReport === 'undefined' || typeof dispatchRule !== 'function' ||
    typeof revisionReport === 'undefined' || typeof leanReport === 'undefined' ||
    typeof revisionRule !== 'function' || typeof revisionView === 'undefined' ||
    typeof confirmReport === 'undefined' || typeof routeReport === 'undefined' || typeof routeView === 'undefined' || typeof switchPrice !== 'function' ||
    typeof workReport === 'undefined' || typeof workRules === 'undefined' || typeof workScreens === 'undefined' ||
    typeof atReadRate !== 'function' || typeof decisionReport === 'undefined' || typeof accuracyBudget !== 'function' ||
    typeof detector === 'undefined' || typeof autoReport === 'undefined' || typeof batchReport === 'undefined' ||
    typeof recordReport === 'undefined' || typeof pastedScreen === 'undefined' || typeof lookupRules === 'undefined') {
  decision.textContent = 'Recorded results unavailable. See the evidence on GitHub.';
} else {
  if (typeof retryReport === 'undefined' || typeof retryView === 'undefined') variant.querySelector('[value="retry"]').remove();
  for (const [id, [report]] of Object.entries(workspaceStudies)) {
    if (!report || typeof workspaceView === 'undefined') variant.querySelector('[value="' + id + '"]')?.remove();
  }
  if (typeof workspaceView !== 'undefined') {
    document.getElementById('workspace-info').addEventListener('change', render);
  }
  function openView() {
    const id = location.hash.slice(1);
    if ([...variant.options].some(option => option.value === id)) variant.value = id;
    if (id === 'route') document.getElementById('route-mode').value = 'results';
    if (id === 'confirm') {
      variant.value = 'route';
      routeView.selectFollowUp();
    }
    if (id === 'try-json' || !id) variant.value = 'contract';
    render();
  }
  openView();
  routeView.listen(render);
  revisionView.listen(render);
  retryMode.addEventListener('change', render);
  prefixMode.addEventListener('change', render);
  briefRequest.addEventListener('input', previewBrief);
  for (const [id, text] of [
    ['brief-code', briefRequest.defaultValue],
    ['brief-label', 'Classify the request as billing, technical or sales. Give one label only. I need to correct a duplicate charge.'],
    ['brief-previous', 'Write a short email to the team with the date and location from our previous message.'],
    ['brief-missing', "Extract the fields into one JSON object for me. I'll send the receipt in a minute."],
    ['brief-log', "Fix the JS function below and return its code. You'll need the error log from last night's build to know which inputs failed.\n\nfunction parseRow(row) { return row.split(','); }"],
    ['brief-two', "Fix both JavaScript functions so they return zero when the input is empty. Return only the corrected functions.\nfunction min(x) { return Math.min(...x); }\nfunction max(x) { return Math.max(...x); }"],
  ]) {
    document.getElementById(id).addEventListener('click', () => {
      briefRequest.value = text;
      previewBrief();
    });
  }
  readPrice.addEventListener('input', simulate);
  for (const field of customRates) field.addEventListener('input', customPrices);
  document.getElementById('reset-rates').addEventListener('click', () => {
    for (const field of customRates) field.value = field.defaultValue;
    customPrices();
  });
  window.addEventListener('hashchange', openView);
  variant.addEventListener('change', () => {
    if (location.protocol === 'https:' || location.protocol === 'http:') {
      history.replaceState(null, '', '#' + variant.value);
    }
  });
  preview();
  lookupRequest.addEventListener('input', previewLookup);
  lookupMode.addEventListener('change', previewLookup);
  const example = lookupRequest.defaultValue;
  for (const [id, text] of [
    ['lookup-exact', example],
    ['lookup-convert', 'For id R9, return only the ship_date as a weekday.\n' +
      '[{"id":"R8","ship_date":"2025-04-01"},{"id":"R9","ship_date":"2025-04-02"}]'],
    ['lookup-duplicate', example.replace('R81', 'R18')],
    ['lookup-extra', example.replace('only the bin.', 'the bin and explain why.')],
    ['lookup-clear', ''],
  ]) {
    document.getElementById(id).addEventListener('click', () => {
      lookupRequest.value = text;
      previewLookup();
    });
  }
  reply.addEventListener('input', preview);
  promptBox.addEventListener('input', preview);
  for (const [id, text] of [
    ['require-object', promptBox.defaultValue],
    ['require-fence', 'Return the owner and deadline as one JSON object in a Markdown code block. Maya owns the demo. No deadline was set.'],
    ['no-format', 'Maya owns the demo. No deadline was set. Who owns it and when is it due?'],
  ]) {
    document.getElementById(id).addEventListener('click', () => {
      promptBox.value = text;
      preview();
    });
  }
  document.getElementById('clear').addEventListener('click', () => {
    reply.value = '';
    if (variant.value === 'raw') promptBox.value = '';
    preview();
    reply.focus();
  });
  for (const [button, field, status] of [[copy, delivered, statusText], [lookupCopy, lookupAnswer, lookupState]]) {
    button.addEventListener('click', async () => {
      const text = field.value;
      try {
        await navigator.clipboard.writeText(text);
        if (text === field.value) status.textContent = 'Copied.';
      } catch {
        if (text !== field.value) return;
        field.select();
        status.textContent = 'Use your device’s copy command.';
      }
    });
  }
  controls.hidden = false;
  controls.addEventListener('change', render);
}
