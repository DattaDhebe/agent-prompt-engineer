'use strict';

function codingSetupFor(agent) {
  const rule = "Turn plain requests into working changes. Silently identify the goal, constraints and a way to verify it. Keep project rules. Ask only about blocking gaps. Reuse context. Search by symbol or error and read relevant ranges. Skip unrelated files and repeated output. Make the smallest complete change. Run focused checks, widening for shared behavior. Diagnose failures before retrying. Briefly report changes, verification and gaps.";
  if (agent === 'custom') return { message: rule };
  const shared = ['AGENTS.md'];
  const targets = {
    codex: shared, cursor: shared, windsurf: shared, cline: shared, opencode: shared, agents: shared,
    claude: ['CLAUDE.md'],
    gemini: ['GEMINI.md'],
    copilot: ['.github/copilot-instructions.md'],
  };
  targets.both = [...targets.codex, ...targets.claude];
  targets.all = [...targets.both, ...targets.gemini, ...targets.copilot];
  if (!Object.hasOwn(targets, agent)) throw new Error('Unknown coding agent');
  const paths = targets[agent];
  const files = paths.length === 1 ? paths[0] : paths.slice(0, -1).join(', ') + ' and ' + paths.at(-1);
  // The browser saves a basename. Show the full project path alongside it.
  const downloads = paths.map(path => ({ path, name: path.split('/').pop(), content: rule + '\n' }));
  const command = 'npx --ignore-scripts github:DattaDhebe/ape#2680125f447ed2efab705186da1d44bb115dfb77 setup --agent ' + agent;
  const message = [
    'Run this preview in the project root.',
    command + ' --dry-run',
    'Show me the planned file changes and wait for my approval. Only after I approve, rerun with --yes in place of --dry-run. If successful, replace --yes with --check and report the result.',
  ].join('\n');
  return { files, downloads, message, command, check: command + ' --check', undo: command + ' --undo' };
}

// Mirror install.mjs includesRule in strict mode, retaining line numbers.
// Only the selected text is available. Nothing follows an import on disk.
function inspectCodingRules(files) {
  const rule = codingSetupFor('custom').message;
  const standard = ['AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md', 'GEMINI.md', 'copilot-instructions.md'];
  const invalid = () => ({ status: 'review', lines: [
    'Choose up to five different guides from one project, or a single custom .md or .txt file.',
  ] });
  if (!Array.isArray(files) || !files.length || files.length > standard.length) return invalid();

  function scan(name, source) {
    const text = source.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
    if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069\uFEFF]/.test(text)) {
      return { error: 'Check the encoding for unsupported characters.' };
    }
    const client = name === 'CLAUDE.md' || name === 'GEMINI.md';
    const mention = /@(?:\.\/)?AGENTS\.md\b/i;
    const copies = [], imports = [];
    let fence, comment;
    for (const [index, line] of text.split('\n').entries()) {
      const n = index + 1;
      if (fence) {
        if (fence.end.test(line)) fence = undefined;
        continue;
      }
      const start = line.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1];
      if (start && !comment) {
        fence = { n, end: new RegExp('^ {0,3}' + start[0] + '{' + start.length + ',}\\s*$') };
        continue;
      }
      const badImport = { error: 'Put the AGENTS.md import on its own line. Check line ' + n + '.' };
      if (comment || line.includes('<!--') || line.includes('-->')) {
        if (client && !comment && mention.test(line.split('<!--')[0])) return badImport;
        for (const marker of line.match(/<!--|-->/g) ?? []) {
          const open = marker === '<!--';
          if (!!comment === open) return { error: 'Malformed comment on line ' + n + '.' };
          comment = open ? n : undefined;
        }
        continue;
      }
      if (/^(?: {4}| *\t)/.test(line)) continue;
      const content = line.trim();
      if (content === rule) copies.push(n);
      else if (/^@(?:\.\/)?AGENTS\.md$/.test(content)) {
        if (client) imports.push(n);
        if (name === 'AGENTS.md') return { error: 'The file imports itself on line ' + n + '.' };
      } else if (client && mention.test(content)) return badImport;
    }
    if (fence) return { error: 'Unclosed code fence on line ' + fence.n + '.' };
    if (comment) return { error: 'Unclosed comment on line ' + comment + '.' };
    return { copies, imports, empty: !text.trim() };
  }

  const guides = new Map();
  for (const file of files) {
    if (typeof file?.name !== 'string' || typeof file.text !== 'string') return invalid();
    let name = file.name;
    if (!standard.includes(name)) {
      if (files.length !== 1 || !/^[^/\\\x00-\x1f]+\.(?:md|txt)$/i.test(name)) return invalid();
      name = 'Custom instructions';
    }
    if (guides.has(name)) return invalid();
    guides.set(name, scan(name, file.text));
  }

  const shared = guides.get('AGENTS.md');
  const lines = [];
  let review = false, missing = false;
  const at = ns => ns.length === 1 ? 'line ' + ns[0] :
    'lines ' + ns.slice(0, 5).join(', ') + (ns.length > 5 ? ' and ' + (ns.length - 5) + ' more' : '');
  for (const [name, { copies, imports, empty, error }] of guides) {
    if (error) {
      lines.push(name + ' · ' + error);
      review = true;
      continue;
    }
    if (name === 'AGENTS.override.md' && !copies.length) {
      if (empty) {
        lines.push('AGENTS.override.md is empty. ' + (shared ? 'Codex can use AGENTS.md.' : 'Select AGENTS.md to check the shared rule.'));
        if (!shared) missing = true;
      } else {
        lines.push('AGENTS.override.md takes precedence in Codex and lacks the APE rule.');
        review = true;
      }
      continue;
    }
    const facts = [];
    if (copies.length) facts.push(copies.length + ' APE ' + (copies.length === 1 ? 'rule' : 'rules') + ' on ' + at(copies));
    if (imports.length) facts.push(imports.length + ' AGENTS.md ' + (imports.length === 1 ? 'import' : 'imports') + ' on ' + at(imports));
    let finding = name + ' · ' + (facts.join(' and ') || 'No active APE rule') + '.';
    const total = copies.length + imports.length * (shared?.copies?.length ?? 0);
    if (imports.length && !shared?.copies) {
      finding += shared ? ' Resolve the shared file issue first.' : ' Select AGENTS.md to check the import.';
      review = true;
    } else if (!total) {
      if (imports.length) finding += ' The shared file lacks the APE rule.';
      missing = true;
    }
    if (imports.length > 1) {
      finding += ' Review repeated imports.';
      review = true;
    }
    if (total > 1) {
      finding += imports.length ? ' Check for duplicate rules across ' + total + ' copies.' : ' Keep one copy of the rule.';
      review = true;
    }
    lines.push(finding);
  }
  return { status: review ? 'review' : missing ? 'missing' : 'ok', lines };
}

function setupFor(mode, version, step = 'preview') {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid release');
  const descriptions = {
    project: ['AGENTS.md, CLAUDE.md and GEMINI.md', 'agent-instructions.zip'],
    agents: ['AGENTS.md', 'AGENTS.md'],
    copilot: ['.github/copilot-instructions.md', 'AGENTS.md'],
    skill: ['.agents/skills/agent-prompt-engineer/', 'agent-prompt-engineer.zip'],
    claude: ['.claude/skills/agent-prompt-engineer/', 'agent-prompt-engineer.zip'],
    'local-codex': ['codex', 'agent-instructions.zip'],
    'local-claude': ['claude', 'agent-instructions.zip'],
  };
  const repo = 'DattaDhebe/ape';
  const base = 'npx --ignore-scripts github:' + repo + '#v' + version;
  if (mode === 'merge') {
    const choices = {
      preview: ['--merge --dry-run', 'Preview only. Review your existing instructions and the shared rule below for conflicts.'],
      apply: ['--merge', 'This appends marked guidance and creates missing guides. Close other editors first. Check setup, then start a fresh session.'],
      check: ['--check', 'Inspect the project files without editing them. Start a fresh session to load the instructions.'],
      restore: ['--undo-merge --dry-run', 'Preview only. Use the same installer version. Changes to any of the three guides block automatic undo.'],
      undo: ['--undo-merge', 'This restores original files and removes guides created by the merge. Use the same version and keep other editors closed.'],
    };
    if (!Object.hasOwn(choices, step)) throw new Error('Unknown merge step');
    const [flags, advice] = choices[step];
    return { command: base + ' --target . ' + flags, advice, merge: true,
      url: 'https://github.com/' + repo + '#existing-project-instructions' };
  }
  if (!Object.hasOwn(descriptions, mode)) throw new Error('Unknown mode');
  const [files, asset] = descriptions[mode];
  // The launcher ships from the Git tag. Instruction downloads
  // are unchanged from the last release containing the ZIP assets.
  const downloads = ['0.5.0', '0.6.0'].includes(version) ? '0.4.1' : version;
  const url = 'https://github.com/' + repo + '/releases/download/v' + downloads + '/' + asset;
  if (mode.startsWith('local-')) {
    return { command: base + ' ask ' + files, asset, url, local: true,
      advice: 'Install the project rules first. Requires the native client and local Ollama with qwen2.5-coder:7b already installed. ' +
        'Paste the relevant code or data. Each request starts a read-only session. Use /exit to finish.' };
  }
  const command = base + ' --target .' +
    (mode === 'project' ? '' : ' --mode ' + mode);
  const onDemand = mode === 'skill' || mode === 'claude';
  const next = onDemand
    ? 'Start a new session and ask the agent to use agent-prompt-engineer to improve a prompt.'
    : 'Start a new session and give your agent a task.';
  return {
    command, asset,
    url,
    advice: 'The command installs ' + files + '. ' +
      (mode === 'copilot' ? 'For manual setup, save the download at that path. ' : '') + next,
  };
}

function demoLink(tool, taskId) {
  const base = 'https://dattadhebe.github.io/ape/';
  if (tool === 'start' && typeof taskId === 'string' && taskId !== 'all') {
    try { codingSetupFor(taskId); } catch { return base; }
    return base + '#start/' + taskId;
  }
  if (tool === 'editor') return base + '#editor';
  if (tool === 'prompts' && ['tickets', 'logs', 'reviews'].includes(taskId)) return base + '#prompts/' + taskId;
  if (tool === 'savings' && presets().some(item => item.run === taskId)) return base + '#savings/' + taskId;
  if (tool === 'builder' || tool === 'savings') return base + '#' + tool;
  return base;
}

function buildTemplate(goal, rules, format, variable) {
  if (!goal.trim()) return { error: 'Enter a task to start.' };
  const name = variable.trim().replace(/\s+/g, '_');
  if (!/^[\p{L}_][\p{L}\p{M}\p{N}_-]*$/u.test(name)) {
    return { error: 'Start the input name with a letter or underscore. Use letters, numbers, spaces, hyphens or underscores.' };
  }
  const token = '{{' + name + '}}';
  const lines = [goal, rules, format].map(line => line.trim()).filter(Boolean);
  if (!lines.some(line => line.includes(token))) lines.push(token);
  return { text: lines.join('\n\n'), token };
}

// Each row is derived from one archived run. The log preset includes the separate setup run.
function presets() {
  return [
    { label: 'CI logs', run: 'replay', batch: 200, bi: 21910, bo: 519, ci: 19510, co: 519, si: 1819, so: 88 },
    { label: 'Product reviews', run: 'reviews', batch: 6, bi: 779, bo: 12, ci: 581, co: 12, si: 1741, so: 79 },
    { label: 'Ticket routing', run: 'triage-revised', batch: 15, bi: 1907, bo: 30, ci: 1352, co: 30, si: 3623, so: 93 },
    { label: 'Ticket holdout', run: 'triage-holdout',
      batch: 9, bi: 1182, bo: 18, ci: 849, co: 18, si: 5654, so: 129,
      evidence: 'On 9 new synthetic tickets, qwen2.5-coder:7b passed 8/9 checks before the rewrite and 9/9 after. Setup includes the rewrite and both rounds of testing.' },
  ];
}

// Keep prices in integer millionths of a dollar per million tokens until the final display.
// An exactly tied cost must never suggest switching prompts or an extra break-even task.
function project(values) {
  const read = key => String(values[key] ?? '').trim();
  const numbers = {};
  for (const key of ['bi','bo','ci','co','si','so','batch','uses']) {
    if (!/^\d{1,12}$/.test(read(key))) return { error: 'Enter whole counts between 0 and 999,999,999,999.' };
    numbers[key] = BigInt(read(key));
  }
  const { bi, bo, ci, co, si, so, batch, uses } = numbers;
  if (!batch || !uses) return { error: 'Tasks per batch and future tasks must both be positive.' };
  for (const key of ['pi','po']) {
    if (!/^(?:\d{1,8}(?:\.\d{0,6})?|\.\d{1,6})$/.test(read(key))) {
      return { error: 'Use nonnegative prices with up to eight whole digits and six decimal places.' };
    }
    const [whole, frac = ''] = read(key).split('.');
    numbers[key] = BigInt(whole + frac.padEnd(6, '0'));
  }
  const { pi, po } = numbers;
  if (!pi && !po) return { error: 'Enter at least one nonzero price to compare costs.' };
  const original = bi * pi + bo * po;
  const candidate = ci * pi + co * po;
  const setup = si * pi + so * po;
  const saved = original - candidate;
  const cost = units => Number(units) / Number(batch) / 1e12;
  return {
    base: cost(original * uses),
    revised: cost(candidate * uses + setup * batch),
    delta: cost(saved * uses - setup * batch),
    netTokens: Number((bi + bo - ci - co) * uses - (si + so) * batch) / Number(batch),
    breakEven: saved > 0n ? (setup * batch + saved - 1n) / saved : null,
  };
}

// Keep the offline exercise in sync with examples/save-button (checked in practice-zip.test.mjs).
function practiceFiles(agent) {
  if (typeof agent !== 'string') throw new Error('Unknown coding agent');
  const setup = codingSetupFor(agent);
  const save = String.raw`// Fix the Save button so a double-click sends just one request.
// Let me retry if saving fails. Run "node check.mjs" to verify the fix.

// Each button has its own handler. send(text) returns a promise.
// A save should pass the server's result or error back to the caller.
export function createSaveButton(send) {
  return async function save(text) {
    return send(text);
  };
}
`;
  const check = String.raw`import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createSaveButton } from './save.mjs';

export async function check(makeButton) {
  const pending = Promise.withResolvers();
  const sent = [];
  const save = makeButton(text => {
    sent.push(text);
    return sent.length === 1 ? pending.promise : Promise.resolve('updated');
  });
  let otherSent = false;
  const other = makeButton(async () => {
    otherSent = true;
    return 'separate';
  });

  const first = save('draft');
  const second = save('draft');
  const independent = other('notes');
  // Allow queued work to start while we still control the first request.
  await new Promise(setImmediate);
  const startedIndependently = otherSent;
  pending.resolve('saved');
  const [result, , note] = await Promise.all([first, second, independent]);
  assert.equal(sent.length, 1, 'Double-click sent ' + sent.length + ' requests. Expected one.');
  assert.equal(sent[0], 'draft', 'Send the original text unchanged.');
  assert.equal(result, 'saved', 'Return the server result from the first click.');
  assert.ok(startedIndependently && note === 'separate', 'Another button must save independently.');
  assert.equal(await save('revision'), 'updated', 'A later click must save again.');
  assert.deepEqual(sent, ['draft', 'revision'], 'Send the updated text exactly once.');

  const failure = new Error('Offline');
  let attempts = 0;
  const retry = makeButton(async () => {
    if (++attempts === 1) throw failure;
    return 'recovered';
  });
  await assert.rejects(retry('draft'), error => error === failure, 'Preserve the original error.');
  assert.equal(attempts, 1, 'Wait for another click before retrying.');
  assert.equal(await retry('draft'), 'recovered', 'Allow another click after failure.');
  assert.equal(attempts, 2, 'Retry exactly once on the next click.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await check(createSaveButton);
    console.log('PASS · One request per double-click. Later saves, independent buttons and retries work.');
  } catch (error) {
    console.error('FAIL · ' + String(error?.message ?? error).split('\n')[0]);
    process.exitCode = 1;
  }
}
`;
  const files = {
    'standard/save.mjs': save, 'standard/check.mjs': check,
    'ape/save.mjs': save, 'ape/check.mjs': check,
  };
  if (agent === 'custom') files['project-rule.txt'] = setup.message + '\n';
  else for (const { path, content } of setup.downloads) files['ape/' + path] = content;
  return files;
}

function practiceZip(agent) {
  const files = Object.entries(practiceFiles(agent));
  const encoder = new TextEncoder();
  const zip = [];
  const directory = [];
  const u16 = n => [n & 255, (n >>> 8) & 255];
  const u32 = n => [...u16(n), ...u16(n >>> 16)];

  for (const [path, text] of files) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    let crc = -1;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    // Both headers use UTF-8, stored bytes and a fixed DOS timestamp of 1980-01-01.
    const header = [
      ...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(33),
      ...u32(~crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0),
    ];
    directory.push(...u32(0x02014b50), ...u16(20), ...header,
      ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(zip.length), ...name);
    zip.push(...u32(0x04034b50), ...header, ...name, ...data);
  }
  const offset = zip.length;
  zip.push(...directory, ...u32(0x06054b50), ...u32(0), ...u16(files.length), ...u16(files.length),
    ...u32(directory.length), ...u32(offset), ...u16(0));
  return Uint8Array.from(zip);
}
