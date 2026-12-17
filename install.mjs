#!/usr/bin/env node
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const usage = `Usage: node install.mjs --target DIR [--mode project|routine|agents|copilot|skill|claude] [--dry-run | --check]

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

Run a local read-only task after setup with agent-prompt-engineer ask codex|claude [--full].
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
function includesRule(text, rule) {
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
    if (comment || line.includes('<!--')) {
      for (const marker of line.match(/<!--|-->/g) ?? []) comment = marker === '<!--';
      continue;
    }
    if (/^(?: {4}| *\t)/.test(line)) continue;
    const content = line.trim();
    if (content === rule || (rule.startsWith('@') && /^@(?:\.\/)?AGENTS\.md$/.test(content))) return true;
  }
  return false;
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
      else if (mode !== 'skill' && mode !== 'claude' && includesRule(current, rule)) {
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

function main() {
  const { values } = parseArgs({ options: {
    target: { type: 'string' }, mode: { type: 'string', default: 'project' },
    'dry-run': { type: 'boolean' }, check: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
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
  } else main();
} catch (error) {
  if (ask) console.error(error.message);
  else console.error('Installation failed: ' + error.message + '\nSee node install.mjs --help.');
  process.exitCode = 1;
}
