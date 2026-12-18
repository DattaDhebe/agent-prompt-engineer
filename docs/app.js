'use strict';

const el = id => document.getElementById(id);
const text = (id, value) => { el(id).textContent = value; };
const number = n => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const characters = s => [...s].length;
const countLabel = s => number(characters(s)) + (characters(s) === 1 ? ' character' : ' characters');
const svgNS = 'http://www.w3.org/2000/svg';
const benchmarks = presets();

function activeTool() {
  const name = location.hash.slice(1).split('/')[0];
  return ['editor', 'builder', 'prompts', 'savings'].includes(name) ? name : 'start';
}
function navigate() {
  const current = activeTool();
  el('openSetup').hidden = current === 'start';
  document.querySelector('.guides').hidden = current === 'start';
  if (location.hash.startsWith('#start/')) {
    const agent = location.hash.slice('#start/'.length);
    if (Array.from(el('startAgent').options).some(o => o.value === agent)) {
      mode = 'Message';
      el('startAgent').value = agent;
      el('startAgent').onchange();
    }
  }
  if (current === 'prompts') showPrompt();
  if (current === 'savings') selectBenchmark(item => '#savings/' + item.run === location.hash);
  for (const section of document.querySelectorAll('main section')) section.hidden = section.id !== current;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = el(current + '-title').textContent + ' · Agent Prompt Engineer';
  if (location.hash === '#setup' && !el('setup').open) openSetup();
  if (location.hash === '#rule-check') {
    el('rule-check').open = true;
    el('rule-check').scrollIntoView();
    return;
  }
  el('rule-check').open = false;
  clearRuleCheck();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', navigate);

// Read only the explicit selection. Keep neither file handles nor contents
// in the UI. Closing the panel invalidates any unfinished read.
let ruleCheck = 0;
function clearRuleCheck() {
  ruleCheck++;
  el('ruleFiles').value = '';
  el('ruleFindings').replaceChildren();
  delete el('ruleFindings').dataset.status;
  el('clearRules').hidden = true;
}
function showRuleCheck({ status, lines }) {
  const heading = document.createElement('strong');
  heading.textContent = { ok: 'Rule found without duplicates', missing: 'Missing rule', review: 'Review needed' }[status];
  const list = document.createElement('ul');
  for (const line of lines) {
    const li = document.createElement('li');
    li.textContent = line;
    list.append(li);
  }
  el('ruleFindings').dataset.status = status;
  el('ruleFindings').replaceChildren(heading, list);
}
el('rule-check').ontoggle = () => {
  if (!el('rule-check').open) clearRuleCheck();
};
el('clearRules').onclick = () => {
  clearRuleCheck();
  el('chooseRules').focus();
};
el('chooseRules').onclick = () => el('ruleFiles').click();
el('ruleFiles').onchange = async () => {
  const files = Array.from(el('ruleFiles').files);
  clearRuleCheck();
  if (!files.length) return;
  const current = ruleCheck;
  el('clearRules').hidden = false;
  if (files.length > 5 || files.some(f => f.size > 32768 || !/\.(?:md|txt)$/i.test(f.name))) {
    return showRuleCheck({ status: 'review', lines: ['Choose up to five .md or .txt files of 32 KiB or less each.'] });
  }
  try {
    const contents = await Promise.all(files.map(async file => {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (value.includes('\0')) throw new Error();
      return { name: file.name, text: value };
    }));
    if (current === ruleCheck) showRuleCheck(inspectCodingRules(contents));
  } catch {
    if (current === ruleCheck) showRuleCheck({ status: 'review', lines: ['Choose readable, UTF-8 text files.'] });
  }
};

function openSetup() {
  el('setup').showModal();
  el('setup').scrollTop = 0;
}
el('openSetup').onclick = openSetup;
el('closeSetup').onclick = () => el('setup').close();
el('setup').onclose = () => {
  el('codingManual').open = el('codingTerminal').open = el('otherSetup').open = false;
  el('codingAgent').onchange();
  if (el('installMode').value === 'merge') el('installMode').onchange();
  if (location.hash === '#setup') location.replace('#start');
};
function codingFileButton({ path, name, content }) {
  const button = el('codingDownload').content.firstElementChild.cloneNode(true);
  button.dataset.path = path;
  button.querySelector('span').textContent = path;
  button.setAttribute('aria-label', 'Download ' + path);
  button.onclick = () => downloadText(name, content, 'text/markdown');
  return button;
}
function showCodingSetup() {
  const item = codingSetupFor(el('codingAgent').value);
  const manual = !item.command;
  text('codingFiles', manual
    ? 'Add the rule to your project instructions. If your agent cannot save rules, paste it before each task.'
    : 'Setup can add project guidance to ' + item.files + '.');
  text('codingAction', manual ? 'Paste the rule' : 'Send one setup message');
  text('codingCopyLabel', manual ? 'Copy rule' : 'Copy message');
  text('codingMessage', item.message);
  el('codingManual').hidden = el('codingTerminal').hidden = el('codingRequirements').hidden = manual;
  if (manual) el('codingManual').open = false;
  el('codingDownloads').replaceChildren(...(item.downloads ?? []).map(codingFileButton));
  if (manual) return;
  text('codingRule', item.downloads[0].content);
  const operation = el('codingOperation').value;
  text('codingCommand', item[operation]);
  text('codingAdvice', {
    command: 'Review the file plan in your terminal and confirm to apply.',
    check: 'Verify the project files without changing them.',
    undo: 'Undo covers the entire setup and stops if you’ve edited a managed file.',
  }[operation]);
}
// Keep one registry of clients and pinned setup commands for the start
// page, the advanced dialog and the downloadable practice projects.
const modes = ['Message', 'Command', 'Rule'];
let mode = 'Message';
el('startAgent').replaceChildren(...Array.from(el('codingAgent').options, option => option.cloneNode(true)));
function renderStart() {
  const agent = el('codingAgent').value;
  const item = codingSetupFor(agent);
  const custom = !item.command;
  el('startAgent').value = agent;
  if (custom) mode = 'Rule';
  for (const name of modes) {
    const button = el('via' + name);
    button.disabled = custom && name !== 'Rule';
    button.setAttribute('aria-pressed', String(mode === name));
  }
  const rule = codingSetupFor('custom').message;
  const [preview, action, advice] = {
    Message: [item.message, 'Copy setup message',
      'Paste this into your agent in a trusted project. Review the proposed changes, approve them and start a fresh session.'],
    Command: [item.command, 'Copy command',
      'Run this at the root of a trusted project. Review the changes before confirming. Start a new agent session after setup.'],
    Rule: [rule, 'Copy project rule', custom
      ? 'Add this once to your agent’s project instructions. If it cannot save rules, paste the rule with each request.'
      : 'Add this paragraph once to a file your agent reads. Keep the existing rules and imports, then start a fresh session.'],
  }[mode];
  text('startPreview', preview);
  el('startPreview').classList.toggle('commandPreview', mode === 'Command');
  text('startCopyLabel', action);
  text('startAdvice', advice);
  text('startDestination', custom ? 'No installation required. Remove the paragraph to undo.'
    : mode === 'Rule' ? (item.downloads.length === 1 ? 'Use ' : 'Choose one active file from ') + item.files + '. Remove the paragraph to undo.'
    : 'Requires Node.js 22 or 24 and Git. Setup preserves existing instructions in ' + item.files + '. See More options for downloads, checks and undo.');
  text('practiceDifference', custom ? 'Apply project-rule.txt manually'
    : item.downloads.length === 1 ? 'Includes ' + item.files : 'Includes ' + item.downloads.length + ' instruction files');
  text('practiceAdvice', custom
    ? 'Open each folder separately. Apply project-rule.txt only to ape/. In fresh sessions, give both projects this request.'
    : 'Open each folder separately in the same agent. Check that project instructions are on. Give each fresh session the same request.');
}
for (const name of modes) {
  el('via' + name).onclick = () => {
    mode = name;
    renderStart();
  };
}
el('startAgent').onchange = () => {
  if (el('codingAgent').value === 'custom') mode = 'Message';
  el('codingAgent').value = el('startAgent').value;
  el('codingAgent').onchange();
};
el('startMore').onclick = openSetup;
el('copyStart').onclick = () => copyFrom('startPreview');
el('copyPractice').onclick = () => copyFrom('practicePrompt');
el('downloadPractice').onclick = () => {
  const agent = el('startAgent').value;
  downloadFile('ape-practice-' + agent + '.zip', practiceZip(agent), 'application/zip');
};

el('codingAgent').onchange = () => {
  el('codingOperation').value = 'command';
  showCodingSetup();
  renderStart();
};
el('codingOperation').onchange = showCodingSetup;
el('codingAgent').onchange();
el('copyCodingMessage').onclick = () => copyFrom('codingMessage');
el('copyCodingRule').onclick = () => copyFrom('codingRule');
el('copyCodingCommand').onclick = () => copyFrom('codingCommand');
function showSetup() {
  const item = setupFor(el('installMode').value, installVersion, el('mergeAction').value);
  el('mergeOptions').hidden = !item.merge;
  text('installCommand', item.command);
  text('setupAdvice', item.advice);
  text('manualDownload', item.merge ? 'Merge guide' : item.local ? 'Project rules ZIP' :
    item.asset.endsWith('.zip') ? 'Download ZIP' : 'Download AGENTS.md');
  el('manualDownload').href = item.url;
}
el('mergeAction').onchange = showSetup;
el('installMode').onchange = () => {
  el('mergeAction').value = 'preview';
  showSetup();
};
el('installMode').onchange();
el('copyCommand').onclick = () => copyFrom('installCommand');
text('projectRules', projectRules);
el('copyRules').onclick = () => copyFrom('projectRules');

let notice;
function notify(message) {
  clearTimeout(notice);
  (el('setup').open ? el('setup') : document.body).append(el('notice'));
  text('notice', message);
  el('notice').hidden = false;
  notice = setTimeout(() => { el('notice').hidden = true; }, 3500);
}
let shown = false;
function offerSupport() {
  if (shown || el('setup').open || activeTool() === 'start') return;
  shown = true;
  el(activeTool()).querySelector('.split').after(el('thanks'));
  el('thanks').hidden = false;
}
el('dismissThanks').onclick = () => { el('thanks').hidden = true; };

async function copyFrom(id) {
  const target = el(id);
  if (!target.textContent) return;
  try {
    await navigator.clipboard.writeText(target.textContent);
    notify('Copied to clipboard');
    if (id !== 'sampleText') offerSupport();
  } catch {
    target.focus();
    window.getSelection().selectAllChildren(target);
    notify('Text selected. Use your device’s Copy command.');
  }
}
el('copyResult').onclick = () => copyFrom('result');
el('copyTemplate').onclick = () => copyFrom('template');

// Share only a public example identifier. Never copy user input into a link.
async function shareDemo() {
  const tool = activeTool();
  const id = tool === 'start' ? el('startAgent').value : tool === 'savings' ? benchmarks[el('benchmark').selectedIndex].run : selectedTask.id;
  const url = demoLink(tool, id);
  try {
    await navigator.clipboard.writeText(url);
    notify('Demo link copied. Your text stays private.');
  } catch {
    window.prompt('Copy this public demo link', url);
  }
}
el('shareDemo').onclick = shareDemo;
el('shareExample').onclick = shareDemo;

let selectedTask = library[0];
let position = 0;
for (const item of library) el('libraryTask').add(new Option(item.title, item.id));
el('libraryTask').onchange = () => { location.hash = 'prompts/' + el('libraryTask').value; };
el('copySystem').onclick = () => copyFrom('systemPrompt');
el('copySample').onclick = () => copyFrom('sampleText');
el('prevCase').onclick = () => showCase(position - 1);
el('nextCase').onclick = () => showCase(position + 1);
el('costLink').onclick = () => {
  selectBenchmark(item => item.run === (selectedTask.run === 'logs' ? 'replay' : selectedTask.run));
};
function selectBenchmark(matches) {
  const index = benchmarks.findIndex(matches);
  if (index < 0) return;
  el('benchmark').selectedIndex = index;
  el('benchmark').onchange();
}

function showCase(index) {
  const rows = selectedTask.cases;
  position = (index + rows.length) % rows.length;
  const item = rows[position];
  text('caseNumber', (position + 1) + ' of ' + rows.length);
  text('sampleText', item.input);
  text('originalAnswer', item.before);
  text('newAnswer', item.after);
  text('expectedAnswer', item.expected);
  el('originalAnswer').classList.toggle('miss', item.before !== item.expected);
}

function showPrompt() {
  const id = location.hash.split('/')[1];
  selectedTask = library.find(task => task.id === id) || library[0];
  const task = selectedTask;
  el('libraryTask').value = task.id;
  text('promptTitle', task.title);
  text('systemPrompt', task.prompt);
  text('tokenDelta', task.savedPercent + '% fewer tokens');
  text('compareModel', task.model);
  const correct = key => task.cases.filter(c => c[key] === c.expected).length;
  text('accuracy', 'Checks passed  ' + correct('before') + '/' + task.cases.length +
    ' → ' + correct('after') + '/' + task.cases.length);
  el('reportLink').href = 'https://github.com/DattaDhebe/ape/blob/main/eval/' + task.run + '-results.json';
  text('batchInfo', 'Across ' + task.cases.length + ' cases the batch used ' + number(task.beforeTokens) +
    ' → ' + number(task.afterTokens) + ' tokens. Generation and testing cost ' + number(task.setup) +
    ' tokens, with estimated break-even at ' + task.breakEven + ' future uses.');
  showCase(task.cases.findIndex(c => c.key === task.featured));
}

// Keep each draft in page memory so switching examples does not discard edits.
function choose(id, samples, apply) {
  const picker = el(id);
  samples.forEach((item, i) => picker.add(new Option(item.label, String(i))));
  picker.onchange = () => apply(samples[picker.selectedIndex]);
  picker.onchange();
}

const examples = [
  { label: 'Meeting notes', value: 'I would like you to summarize {{notes}} in order to prepare a handoff.\n\nPlease make sure that you list each owner and deadline. In the event that a deadline is missing, use null.' },
  { label: 'Code review', value: 'I want you to review {{diff}} for new correctness bugs. Please include a file, line and reproduction for each.\n\nIn the event that no bugs are found, return an empty array.' },
  { label: 'Customer reply', value: 'Please draft a reply to {{ticket}} in a concise manner. I need you to use only the facts in {{policy}}.\n\nIn the event that eligibility is unclear, ask one question.' },
  { label: 'Blank prompt', value: '' },
];
let draft;
const source = el('source');
function renderResult() {
  const out = el('result');
  out.replaceChildren();
  let cursor = 0;
  let selected = 0;
  for (const edit of draft.edits) {
    if (!edit.enabled) continue;
    selected++;
    const mark = document.createElement('mark');
    mark.textContent = edit.replacement;
    out.append(draft.value.slice(cursor, edit.start), mark);
    cursor = edit.end;
  }
  out.append(draft.value.slice(cursor));
  const before = characters(draft.value);
  const saved = before - characters(out.textContent);
  text('change', saved ? number(saved) + ' characters saved' : '');
  text('before', countLabel(draft.value));
  text('after', countLabel(out.textContent));
  text('editCount', selected + ' of ' + draft.edits.length);
  text('toggle', selected === draft.edits.length ? 'Deselect all' : 'Select all');
  el('toggle').hidden = !draft.edits.length;
  el('copyResult').disabled = !out.textContent.trim();
  el('clear').disabled = !draft.value;
  el('undo').disabled = !draft.undo;
}

function renderEdits() {
  const box = el('edits');
  box.replaceChildren();
  const note = value => {
    const p = document.createElement('p');
    p.textContent = value;
    box.append(p);
  };
  if (!draft.edits.length) note(draft.value.trim() ? 'No common filler phrases found. Your text is unchanged.' : 'Enter a prompt to see suggestions.');
  for (const edit of draft.edits) {
    const label = document.createElement('label');
    label.className = 'edit';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = edit.enabled;
    check.onchange = () => { edit.enabled = check.checked; renderResult(); };
    const change = document.createElement('span');
    const old = document.createElement('del');
    old.textContent = draft.value.slice(edit.start, edit.end);
    const arrow = document.createElementNS(svgNS, 'svg');
    const use = document.createElementNS(svgNS, 'use');
    use.setAttribute('href', '#arrow');
    arrow.append(use);
    const updated = document.createElement('ins');
    updated.textContent = edit.replacement;
    change.append(old, arrow, updated);
    const why = document.createElement('small');
    why.textContent = edit.reason;
    label.append(check, change, why);
    box.append(label);
  }
  if (draft.limited) note('Showing the first 100 edits. The remaining text is preserved unchanged.');
  renderResult();
}
function refresh() {
  const edits = suggestEdits(draft.value);
  draft.limited = edits.length > 100;
  draft.edits = edits.slice(0, 100).map(edit => ({
    ...edit, enabled: !draft.skipped?.has(edit.start + ':' + edit.replacement),
  }));
  renderEdits();
}
source.oninput = () => {
  // Carry decisions across edits to the rest of the prompt, including an inserted prefix.
  let left = 0;
  let right = 0;
  const old = draft.value;
  const next = source.value;
  const common = Math.min(old.length, next.length);
  while (left < common && old[left] === next[left]) left++;
  while (right < common - left && old.at(-1 - right) === next.at(-1 - right)) right++;
  draft.skipped = new Set();
  for (const edit of draft.edits) {
    if (edit.enabled) continue;
    const offset = edit.end <= left ? 0 : edit.start >= old.length - right ? next.length - old.length : null;
    if (offset !== null) draft.skipped.add((edit.start + offset) + ':' + edit.replacement);
  }
  draft.value = next;
  draft.undo = null;
  refresh();
};
el('clear').onclick = () => {
  draft.undo = { value: draft.value, edits: draft.edits, limited: draft.limited };
  source.value = draft.value = '';
  refresh();
  source.focus();
};
el('undo').onclick = () => {
  Object.assign(draft, draft.undo);
  draft.undo = null;
  source.value = draft.value;
  renderEdits();
};
el('toggle').onclick = () => {
  const enable = draft.edits.some(edit => !edit.enabled);
  for (const edit of draft.edits) edit.enabled = enable;
  renderEdits();
};
choose('example', examples, item => {
  draft = item;
  source.value = draft.value;
  if (draft.edits) renderEdits();
  else refresh();
});

// Template assembly never interprets input as HTML.
const starters = [
  { label: 'Meeting notes', goal: 'Extract the demo owner and deadline from the meeting notes.', rules: 'Use null for missing values. Ignore dates for other events.', format: 'Return only JSON with keys "owner" and "deadline".', variable: 'notes' },
  { label: 'Bug report', goal: 'Turn the report into steps to reproduce the bug.', rules: 'Keep the environment and exact error text. Flag any missing information.', format: 'List numbered steps, then expected and actual behavior.', variable: 'report' },
  { label: 'Translation', goal: 'Translate the passage into {{language}}.', rules: 'Preserve names, URLs, code, numbers and paragraph breaks.', format: 'Return the translation alone.', variable: 'passage' },
  { label: 'Blank template', goal: '', rules: '', format: '', variable: 'input' },
];
const fields = ['goal','rules','format','variable'];
choose('starter', starters, item => {
  function update() {
    const { text: content, token, error } = buildTemplate(...fields.map(key => item[key]));
    text('template', content || '');
    text('templateCount', content ? countLabel(content) : '');
    text('variableHint', error || 'Replace ' + token + ' and any other placeholders with your own values.');
    el('copyTemplate').disabled = el('save').disabled = Boolean(error);
  }
  for (const key of fields) {
    el(key).value = item[key];
    el(key).oninput = () => { item[key] = el(key).value; update(); };
  }
  update();
});
function downloadText(name, content, type) {
  downloadFile(name, content, type + ';charset=utf-8');
}
function downloadFile(name, content, type) {
  const download = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type }));
  download.href = url;
  download.download = name;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
el('save').onclick = () => {
  downloadText('prompt-template.txt', el('template').textContent, 'text/plain');
  offerSupport();
};

function usd(value) {
  const small = value > 0 && value < 0.000001;
  return '$' + (small ? value.toExponential(3) : value.toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 6,
  }));
}
const counts = ['bi','bo','ci','co','si','so','pi','po','batch','uses'];
function calculate() {
  const report = project(Object.fromEntries(counts.map(key => [key, el(key).value])));
  text('warning', report.error || '');
  el('estimate').hidden = Boolean(report.error);
  if (report.error) return;
  const { base, revised, delta, netTokens, breakEven } = report;
  text('headline', delta ? usd(Math.abs(delta)) + (delta > 0 ? ' saved' : ' extra') : 'Same cost');
  text('subhead', 'Across ' + number(Number(el('uses').value)) + ' future tasks, including setup.');
  text('baseCost', usd(base));
  text('newCost', usd(revised));
  const max = Math.max(base, revised) || 1;
  el('baselineBar').value = base / max;
  el('newBar').value = revised / max;
  text('net', number(netTokens));
  text('breakEven', breakEven === null ? 'No cost reduction' : breakEven === 0n ? 'Immediate' :
    number(breakEven) + (breakEven === 1n ? ' task' : ' tasks'));
}
for (const key of counts) {
  el(key).inputMode = ['pi','po'].includes(key) ? 'decimal' : 'numeric';
  el(key).autocomplete = 'off';
  el(key).oninput = () => {
    text('evidence', 'Custom projection. Use the same number of tasks in both batches.');
    calculate();
  };
}
choose('benchmark', benchmarks, item => {
  const fields = { ...item, uses: 200, pi: 1, po: 4 };
  for (const key of counts) el(key).value = fields[key];
  text('evidence', item.evidence ?? 'From ' + item.batch + ' synthetic examples on qwen2.5-coder:7b. Edit any field to try your numbers.');
  calculate();
});
navigate();
