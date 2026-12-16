import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const usage = `Usage: node install.mjs --target DIR [--mode project|agents|copilot|skill] [--dry-run]

Choose an existing project directory. Run with --dry-run to preview changes.
  project  Add AGENTS.md plus Claude Code and Gemini CLI imports (default).
  agents   Add AGENTS.md only.
  copilot  Add .github/copilot-instructions.md only.
  skill    Add .agents/skills/agent-prompt-engineer/ for on-demand use.

Matching files are left alone. Conflicting files and symbolic links stop installation.`;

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

function main() {
  const { values } = parseArgs({ options: {
    target: { type: 'string' }, mode: { type: 'string', default: 'project' },
    'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) return console.log(usage);
  if (!values.target?.trim()) throw new Error('Specify --target DIR.');
  const root = resolve(values.target);
  if (!inspect(root)?.isDirectory()) throw new Error('Choose an existing directory without links: ' + root);

  const skill = 'skills/agent-prompt-engineer/';
  const modes = {
    project: ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'].map(file => [file, file]),
    agents: [['AGENTS.md', 'AGENTS.md']],
    copilot: [['AGENTS.md', '.github/copilot-instructions.md']],
    skill: [
      [skill + 'SKILL.md', '.agents/' + skill + 'SKILL.md'],
      [skill + 'agents/openai.yaml', '.agents/' + skill + 'agents/openai.yaml'],
      ['LICENSE', '.agents/' + skill + 'LICENSE'],
    ],
  };
  if (!Object.hasOwn(modes, values.mode)) throw new Error('Choose --mode project, agents, copilot or skill.');
  const files = modes[values.mode];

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

try {
  main();
} catch (error) {
  console.error('Installation failed: ' + error.message + '\nSee node install.mjs --help.');
  process.exitCode = 1;
}
