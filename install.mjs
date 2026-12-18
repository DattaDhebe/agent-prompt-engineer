#!/usr/bin/env node
import { createHash } from 'node:crypto';
import {
  accessSync, closeSync, constants, fstatSync, ftruncateSync, lstatSync, mkdirSync,
  openSync, readFileSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const usage = `Usage: node install.mjs --target DIR [--mode project|routine|agents|copilot|skill|claude] [--dry-run | --check]
       node install.mjs setup [--agent NAME] [--target DIR] [--dry-run | --check | --yes]
       node install.mjs --target DIR (--merge | --undo-merge) [--dry-run]

Choose an existing project directory. Run with --dry-run to preview installation.
Use --check to inspect the files without writing. Missing, blocked or conflicting
files return exit code 1. A file check cannot confirm your agent loaded the rules.
  project  Add AGENTS.md plus Claude Code and Gemini CLI imports (default).
  routine  Reproduce a failed experiment in a test directory. See eval/agent.
  agents   Add AGENTS.md only.
  copilot  Add .github/copilot-instructions.md only.
  skill    Add .agents/skills/agent-prompt-engineer/ for on-demand use.
  claude   Add .claude/skills/agent-prompt-engineer/ for on-demand use in Claude Code.

Matching files are left alone. Conflicting files and symbolic links stop installation.
Project and agents modes warn if AGENTS.override.md hides the shared rules in Codex.

For an existing project, --merge appends marked guidance and preserves local rules.
Preview with --merge --dry-run. Review existing rules for conflicts first.
--undo-merge restores the original bytes and removes only files created by the merge.
Use the same installer version. Any changes to the three files block automatic undo.
Use a trusted directory with no concurrent edits and regular UTF-8 files up to 32 KiB.

Run a local read-only task after setup with agent-prompt-engineer ask codex|claude [--full] [--4b] [--track].
Use ask --help for the local model and client requirements.`;

const inspect = path => lstatSync(path, { throwIfNoEntry: false });

// Inspect each directory before touching its children, including during a dry run.
function checkParents(root, file, create) {
  let dir = root;
  for (const part of file.split('/').slice(0, -1)) {
    dir = join(dir, part);
    const entry = inspect(dir);
    if (entry && !entry.isDirectory()) throw new Error('Expected a directory without links at ' + dir);
    if (!entry && !create) return false;
    if (!entry) mkdirSync(dir);
  }
  return true;
}

// A mention in a code sample or comment does not activate an import.
function includesRule(text, rule, strict = false) {
  let found = false;
  let endFence;
  let comment = false;
  for (const line of text.split('\n')) {
    if (endFence) {
      if (endFence.test(line)) endFence = undefined;
      continue;
    }
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence && !comment) {
      endFence = new RegExp('^ {0,3}' + fence[0] + '{' + fence.length + ',}\\s*$');
      continue;
    }
    if (comment || line.includes('<!--') || (strict && line.includes('-->'))) {
      if (strict && !comment && /@(?:\.\/)?AGENTS\.md\b/i.test(line.split('<!--')[0])) {
        throw new Error('Put the AGENTS.md import on a line of its own.');
      }
      for (const marker of line.match(/<!--|-->/g) ?? []) {
        if (strict && comment === (marker === '<!--')) throw new Error('Malformed Markdown comment.');
        comment = marker === '<!--';
      }
      continue;
    }
    if (/^(?: {4}| *\t)/.test(line)) continue;
    const content = line.trim();
    if (content === rule || (rule.startsWith('@') && /^@(?:\.\/)?AGENTS\.md$/.test(content))) {
      if (!strict) return true;
      found = true;
    } else if (strict && rule.startsWith('@') && /@(?:\.\/)?AGENTS\.md\b/i.test(content)) {
      throw new Error('Put the AGENTS.md import on a line of its own.');
    }
  }
  if (strict && (endFence || comment)) throw new Error('Unclosed Markdown fence or comment.');
  return found;
}

const normalize = data => data.toString('utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').trimEnd();

// Leave overrides in place. Other agents can still use AGENTS.md through their imports.
function overrideProblem(root, mode, source) {
  if (!['project', 'agents', 'routine'].includes(mode)) return;
  const path = join(root, 'AGENTS.override.md');
  try {
    const entry = inspect(path);
    if (!entry) return;
    if (!entry.isFile()) return 'Expected a regular file without links. Check which rules Codex loads.';
    const current = normalize(readFileSync(path));
    if (!current) return;
    const rule = normalize(readFileSync(new URL(source, import.meta.url)));
    if (!includesRule(current, rule)) {
      return 'Codex gives this file precedence over AGENTS.md. Review it and merge the shared rule there if desired.';
    }
  } catch (error) {
    return 'Cannot verify which rules Codex loads. ' + error.message;
  }
}

function checkSetup(root, files, mode, problem) {
  const projectRule = mode === 'project' && normalize(readFileSync(new URL('AGENTS.md', import.meta.url)));
  function issue(status, file, advice) {
    console.log(status, file, '-', advice);
    process.exitCode = 1;
  }
  for (const [source, file] of files) {
    try {
      const path = join(root, file);
      const entry = checkParents(root, file, false) && inspect(path);
      if (!entry) {
        issue('Missing', file, 'Install this file or merge the instructions manually.');
        continue;
      }
      if (!entry.isFile()) {
        issue('Blocked', file, 'Expected a regular file without links.');
        continue;
      }
      const data = readFileSync(path);
      const current = normalize(data);
      const expected = readFileSync(new URL(source, import.meta.url));
      const rule = normalize(expected);
      if (data.equals(expected)) console.log('Installed', file);
      else if (current === rule) console.log('Compatible', file, '- Formatting differs.');
      else if (mode !== 'skill' && mode !== 'claude' && (includesRule(current, rule) ||
        (projectRule && rule.startsWith('@') && includesRule(current, projectRule)))) {
        console.log('Compatible', file, '- Found the rule alongside local instructions. Review them for conflicts.');
      } else {
        const advice = rule.startsWith('@') ? 'Add ' + rule + ' on its own line.' : 'Compare with ' + source + ' and merge manually.';
        issue('Differs', file, advice);
      }
    } catch (error) {
      issue('Blocked', file, error.message);
    }
  }
  if (problem) issue('Blocked', 'AGENTS.override.md', problem);
}

const limit = 32 * 1024;
const marker = /^\uFEFF?<!-- agent-prompt-engineer merge v1 (new|0|[1-9]\d*) [a-f0-9]{64} -->\r?$/m;

function safeFile(entry, path) {
  if (!entry.isFile() || entry.nlink !== 1 || entry.size > limit) {
    throw new Error('Expected a regular file without links up to 32 KiB at ' + path);
  }
}

function mergeInput(path) {
  const entry = inspect(path);
  if (!entry) return null;
  safeFile(entry, path);
  const data = readFileSync(path);
  const text = data.toString('utf8');
  if (!Buffer.from(text).equals(data) || /\r(?!\n)|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(text) ||
      text.indexOf('\uFEFF', 1) !== -1) throw new Error('Expected plain UTF-8 instructions at ' + path);
  return text;
}

// A marker records the exact prefix length, even for a BOM, a missing final
// newline or an empty file. A common digest binds all three original files.
function mergedText({ file, original, required }, rule, shared, digest) {
  const text = original ?? '';
  if (/<!--\s*\/?\s*agent-prompt-engineer\b|agent-prompt-engineer\s+merge\b/i.test(text)) {
    throw new Error('Malformed or duplicate merge markers in ' + file);
  }
  const body = normalize(text);
  const active = includesRule(body, rule, true);
  const imports = includesRule(body, '@AGENTS.md', true);
  if (file === 'AGENTS.md' && imports) throw new Error('AGENTS.md cannot import itself.');
  if (active || imports) return original;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const gap = !text || text === '\uFEFF' ? '' : text.endsWith('\n') ? eol : eol + eol;
  const length = original === null ? 'new' : Buffer.byteLength(text);
  const result = text + gap + [
    '<!-- agent-prompt-engineer merge v1 ' + length + ' ' + digest + ' -->',
    shared ? required : rule,
    '<!-- /agent-prompt-engineer merge -->', '',
  ].join(eol);
  if (Buffer.byteLength(result) > limit) throw new Error('Merged file exceeds 32 KiB at ' + file);
  return result;
}

// Only append or truncate a verified suffix. Keep the original inode and
// permissions, and never replace a file that appeared after preflight.
function update(path, from, to) {
  if (mergeInput(path) !== from) throw new Error('Instructions changed at ' + path);
  if (to === null) return unlinkSync(path);
  const fd = openSync(path, from === null ? 'wx' : constants.O_RDWR | (constants.O_NOFOLLOW ?? 0));
  let incomplete = false;
  try {
    safeFile(fstatSync(fd), path);
    if (from !== null && !readFileSync(fd).equals(Buffer.from(from))) throw new Error('Instructions changed at ' + path);
    if (from !== null && from.length > to.length) return ftruncateSync(fd, Buffer.byteLength(to));
    try {
      writeFileSync(fd, to.slice(from?.length ?? 0));
    } catch (error) {
      // In particular, a full disk can leave a partially written marker.
      if (from === null) incomplete = true;
      else ftruncateSync(fd, Buffer.byteLength(from));
      throw error;
    }
  } finally {
    closeSync(fd);
    if (incomplete) unlinkSync(path);
  }
}

function mergeProject(root, files, undo, preview) {
  for (let dir = root; ; dir = dirname(dir)) {
    if (!inspect(dir)?.isDirectory()) throw new Error('Expected a directory without links at ' + dir);
    if (dirname(dir) === dir) break;
  }
  if (mergeInput(join(root, 'AGENTS.override.md'))) throw new Error('Remove or reconcile AGENTS.override.md before merging.');
  let merged = false;
  const entries = files.map(([source, file]) => {
    const path = join(root, file);
    const current = mergeInput(path);
    const found = current?.match(marker);
    if (found) merged = true;
    const original = !found ? current : found[1] === 'new' ? null :
      Buffer.from(current).subarray(0, Number(found[1])).toString('utf8');
    return { file, path, current, original, required: normalize(readFileSync(new URL(source, import.meta.url))) };
  });
  if (undo && !merged) throw new Error('No verified merge to undo.');
  const { original, required: rule } = entries[0];
  const agents = normalize(original ?? '');
  const shared = !agents || agents === rule;
  const digest = createHash('sha256').update(JSON.stringify(entries.map(e => [e.file, e.original, e.required]))).digest('hex');
  const plan = entries.map(entry => {
    const { file, path, current, original } = entry;
    const expected = mergedText(entry, rule, shared, digest);
    if (merged && current !== expected) throw new Error('Merge differs at ' + file + '. Review local edits manually.');
    const to = undo ? original : expected;
    if (to !== current) {
      if (current !== null && !(inspect(path).mode & 0o222)) throw new Error('Read-only file at ' + path);
      accessSync(current === null || to === null ? root : path, constants.W_OK);
    }
    return { path, from: current, to };
  });
  const done = [];
  try {
    for (const item of plan) {
      const { path, from, to } = item;
      if (from === to) console.log('Unchanged', path);
      else {
        const action = to === null ? 'remove' : undo ? 'restore' : from === null ? 'create' : 'append to';
        if (preview) console.log('Would ' + action, path);
        else {
          update(path, from, to);
          done.push(item);
          console.log(undo ? 'Undid merge in' : 'Merged', path);
        }
      }
    }
  } catch (error) {
    for (const { path, from, to } of done.reverse()) {
      try { update(path, to, from); } catch { console.error('Review interrupted change at', path); }
    }
    throw error;
  }
}

function main() {
  const { values, tokens } = parseArgs({ tokens: true, options: {
    target: { type: 'string' }, mode: { type: 'string', default: 'project' },
    'dry-run': { type: 'boolean' }, check: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    merge: { type: 'boolean' }, 'undo-merge': { type: 'boolean' },
  } });
  if (values.help) return console.log(usage);
  if (values.check && values['dry-run']) throw new Error('Choose either --check or --dry-run.');
  if (!values.target?.trim()) throw new Error('Specify --target DIR.');
  const root = resolve(values.target);
  if (!inspect(root)?.isDirectory()) throw new Error('Choose an existing directory without links: ' + root);

  const skill = folder => ['SKILL.md', 'agents/openai.yaml', 'LICENSE'].map(file => {
    const path = 'skills/agent-prompt-engineer/' + file;
    return [path, folder + '/' + path];
  });
  const modes = {
    project: ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'].map(file => [file, file]),
    routine: [['profiles/routine.md', 'AGENTS.md'], ['CLAUDE.md', 'CLAUDE.md']],
    agents: [['AGENTS.md', 'AGENTS.md']],
    copilot: [['AGENTS.md', '.github/copilot-instructions.md']],
    skill: skill('.agents'),
    claude: skill('.claude'),
  };
  if (!Object.hasOwn(modes, values.mode)) throw new Error('Choose --mode project, routine, agents, copilot, skill or claude.');
  const files = modes[values.mode];
  if (values.merge || values['undo-merge']) {
    const flags = tokens.filter(t => t.kind === 'option').map(t => t.name);
    if (values.mode !== 'project' || values.check || (values.merge && values['undo-merge']) ||
        flags.length !== new Set(flags).size) {
      throw new Error('Choose --merge or --undo-merge in project mode with --target and optional --dry-run.');
    }
    return mergeProject(root, files, values['undo-merge'], values['dry-run']);
  }
  const problem = overrideProblem(root, values.mode, files[0][0]);
  if (values.check) return checkSetup(root, files, values.mode, problem);
  if (problem) console.warn('Warning: AGENTS.override.md - ' + problem);

  // Check the full bundle for conflicts before creating even the first directory.
  const plan = files.map(([source, file]) => {
    const data = readFileSync(new URL(source, import.meta.url));
    const path = join(root, file);
    const existing = checkParents(root, file, false) && inspect(path);
    if (existing && (!existing.isFile() || !readFileSync(path).equals(data))) {
      throw new Error('Refusing to replace ' + path + '. Review and merge the instructions manually.');
    }
    return { file, path, data, existing };
  });
  for (const { file, path, data, existing } of plan) {
    if (existing) console.log('Unchanged', path);
    else if (values['dry-run']) console.log('Would create', path);
    else {
      checkParents(root, file, true);
      writeFileSync(path, data, { flag: 'wx' });
      console.log('Created', path);
    }
  }
}

const ask = process.argv[2] === 'ask';
try {
  if (ask) {
    const { runAsk } = await import('./ask.mjs');
    await runAsk(process.argv.slice(3), 'agent-prompt-engineer ask');
  } else if (process.argv[2] === 'setup') {
    const { setup } = await import('./setup.mjs');
    await setup(process.argv.slice(3), { inspect, mergeInput, update, includesRule, normalize });
  } else main();
} catch (error) {
  if (ask) console.error(error.message);
  else console.error('Installation failed: ' + error.message + '\nSee node install.mjs --help.');
  process.exitCode = 1;
}
