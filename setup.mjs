import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

const rule = readFileSync(new URL('./profiles/coding.md', import.meta.url), 'utf8').trim();
const shared = 'AGENTS.md';
const copilot = '.github/copilot-instructions.md';
const guides = [shared, 'CLAUDE.md', 'GEMINI.md', copilot];
const receipt = '.agent-prompt-engineer.json';
const targets = {
  all: guides, both: guides.slice(0, 2), codex: [shared], claude: [guides[1]], gemini: [guides[2]],
  copilot: [copilot], cursor: [shared], windsurf: [shared], cline: [shared], opencode: [shared], agents: [shared],
};
const choices = Object.keys(targets).join(', ');
const help = `Usage: agent-prompt-engineer setup [--agent NAME] [--target DIR] [--dry-run | --check | --yes]
       agent-prompt-engineer setup --undo [--yes | --dry-run]
       agent-prompt-engineer setup --print

Choose ${choices}.
Use a trusted project root. The default is the current directory.
Review the plan and approve it interactively or pass --yes. Piped input only previews.
--check verifies project files. --undo restores the entire recorded setup if unchanged.
For other agents, copy --print into project instructions. Restart the agent after setup.`;

const hash = text => createHash('sha256').update(text).digest('hex');
function append(text) {
  const original = text ?? '';
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const gap = !original || original === '\uFEFF' ? '' : original.endsWith('\n') ? eol : eol + eol;
  const body = original + gap + rule + eol;
  if (Buffer.byteLength(body) > 32768) throw new Error('Adding the rule would exceed 32 KiB.');
  return body;
}

export async function setup(args, { inspect, mergeInput, update, includesRule, normalize }) {
  const { values: opt, tokens } = parseArgs({ args, tokens: true, options: {
    agent: { type: 'string' }, target: { type: 'string' }, 'dry-run': { type: 'boolean' },
    yes: { type: 'boolean' }, check: { type: 'boolean' }, undo: { type: 'boolean' },
    print: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (opt.help) return console.log(help);
  if (opt.print && args.length === 1) return console.log(rule);
  if (opt.print || tokens.length !== new Set(tokens.map(t => t.name)).size ||
      [opt.check, opt.yes, opt['dry-run']].filter(Boolean).length > 1 || (opt.check && opt.undo) ||
      (opt.target !== undefined && !opt.target.trim())) throw new Error(help);
  const root = resolve(opt.target ?? '.');
  for (let dir = root; ; dir = dirname(dir)) {
    if (!inspect(dir)?.isDirectory()) throw new Error('Expected an existing project without linked directories.');
    if (dir === dirname(dir)) break;
  }
  const interactive = process.stdin.isTTY && process.stderr.isTTY && !opt.check && !opt['dry-run'] && !opt.yes;
  const terminal = interactive ? createInterface({ input: process.stdin, output: process.stderr, historySize: 0 }) : null;
  try {
    const choose = terminal && !opt.agent && !opt.undo;
    const agent = opt.agent ?? (choose ? (await terminal.question('Choose ' + choices + ' [all] ')).trim().toLowerCase() || 'all' : 'all');
    if (!Object.hasOwn(targets, agent)) throw new Error('Choose ' + choices + '.');
    const files = targets[agent];
    const github = join(root, '.github');
    const read = file => {
      if (file === copilot && inspect(github) && !inspect(github).isDirectory()) {
        throw new Error('Expected a .github directory without links.');
      }
      return mergeInput(join(root, file));
    };
    if (!opt.undo && ['all', 'both', 'codex'].includes(agent) && read('AGENTS.override.md')?.trim()) {
      throw new Error('AGENTS.override.md takes precedence in Codex. Review the override before setup.');
    }

    // A receipt contains only known paths, byte counts and checksums. Never
    // trust it for a write until the exact installed suffix is reconstructed.
    const prior = read(receipt);
    let saved = { version: 1, madeGithub: false, files: {} };
    const restore = [];
    if (prior !== null) {
      try { saved = JSON.parse(prior); } catch { throw new Error('Unreadable setup receipt. No changes made.'); }
      if (saved?.version !== 1 || typeof saved.madeGithub !== 'boolean' || !saved.files ||
          !Object.keys(saved.files).length || Object.keys(saved.files).some(f => !guides.includes(f)) ||
          (saved.madeGithub && !Object.hasOwn(saved.files, copilot)) ||
          prior !== JSON.stringify({ version: 1, madeGithub: saved.madeGithub, files: saved.files }, null, 2) + '\n') {
        throw new Error('Invalid setup receipt. No changes made.');
      }
      for (const [file, note] of Object.entries(saved.files)) {
        const text = read(file);
        const n = note?.bytes;
        if (text === null || !(n === null || (Number.isSafeInteger(n) && n >= 0 && n < Buffer.byteLength(text))) ||
            JSON.stringify(note) !== JSON.stringify({ bytes: n, sha256: hash(text) })) {
          throw new Error('Setup changed at ' + file + '. Review edits before continuing.');
        }
        const original = n === null ? null : Buffer.from(text).subarray(0, n).toString('utf8');
        if (append(original) !== text) throw new Error('Cannot verify the original prefix at ' + file + '.');
        restore.push({ file, from: text, to: original });
      }
    }
    if (opt.undo && !prior) throw new Error('No recorded setup to undo.');
    if (opt.undo && opt.agent && restore.some(t => !files.includes(t.file))) {
      throw new Error('This setup also manages other agents. Preview the full plan with setup --undo --dry-run.');
    }

    const changes = [];
    const contains = text => includesRule(normalize(text ?? ''), rule, true);
    const active = new Set();
    console.log('Project', root);
    if (opt.undo) changes.push(...restore);
    else {
      for (const file of files) {
        const from = read(file);
        const imports = (file === 'CLAUDE.md' || file === 'GEMINI.md') &&
          includesRule(normalize(from ?? ''), '@AGENTS.md', true);
        const viaShared = imports && (active.has(shared) || contains(read(shared)));
        const direct = contains(from);
        if (direct && viaShared) {
          if (!opt.check && changes.some(c => c.file === shared) && saved.files[file]) continue;
          throw new Error('Duplicate guidance via ' + file + ' and AGENTS.md. Review the imports.');
        }
        if (direct || viaShared) {
          console.log('Ready', file, viaShared ? 'via AGENTS.md' : '');
        } else {
          if (opt.check) throw new Error('Missing active guidance in ' + file + '. Run setup.');
          const to = append(from);
          changes.push({ file, from, to });
          saved.files[file] = { bytes: from === null ? null : Buffer.byteLength(from), sha256: hash(to) };
          if (file === copilot && !inspect(github)) saved.madeGithub = true;
        }
        active.add(file);
      }
      // An earlier single-client install may have appended a local rule
      // after an import. Retire only that verified suffix once the shared
      // file supplies it, even when enabling Codex in a later step.
      if (changes.some(c => c.file === shared)) {
        for (const item of restore) {
          if (!['CLAUDE.md', 'GEMINI.md'].includes(item.file) || !item.to ||
              !includesRule(normalize(item.to), '@AGENTS.md', true)) continue;
          changes.push(item);
          delete saved.files[item.file];
        }
      }
    }
    if (!changes.length) return console.log('Project files verified. Check the active rules in a fresh agent session.');
    if (!opt.undo) console.log('\nCoding rule\n' + rule + '\n');
    changes.push({ file: receipt, from: prior, to: opt.undo ? null : JSON.stringify(saved, null, 2) + '\n' });
    for (const { file, from, to } of changes) {
      const action = to === null ? 'Remove' : from === null ? 'Create' :
        file === receipt ? 'Update' : opt.undo ? 'Restore' :
          from.length > to.length ? 'Reuse AGENTS.md import and remove managed copy from' : 'Append to';
      console.log(action, file);
      if (from !== null && !(inspect(join(root, file)).mode & 0o222)) throw new Error('Read-only file ' + file);
    }
    if (opt['dry-run'] || (!terminal && !opt.yes)) return console.log('Preview only. Pass --yes to apply this plan.');
    if (terminal && !/^y(es)?$/i.test((await terminal.question('Apply this project plan? [y/N] ')).trim())) {
      return console.log('No changes made.');
    }
    const made = [];
    let createdDirectory = false;
    function apply(file, from, to) {
      if (read(file) !== from) throw new Error('File changed during setup at ' + file);
      const path = join(root, file);
      if (file === receipt && from !== null && to !== null) {
        update(path, from, null);
        try { update(path, null, to); } catch (error) { update(path, null, from); throw error; }
      } else update(path, from, to);
    }
    try {
      for (const item of changes) {
        if (item.file === copilot && !inspect(github) && item.from === null) {
          mkdirSync(github);
          createdDirectory = true;
        }
        apply(item.file, item.from, item.to);
        made.push(item);
      }
    } catch (error) {
      for (const item of made.reverse()) {
        try { apply(item.file, item.to, item.from); } catch { console.error('Review interrupted setup at', item.file); }
      }
      if (createdDirectory) try { rmdirSync(github); } catch { /* Keep any new contents. */ }
      throw error;
    }
    if (opt.undo && saved.madeGithub && inspect(github)?.isDirectory()) {
      try { rmdirSync(github); } catch { /* Preserve new project files. */ }
    }
    console.log(opt.undo ? 'Restored prior project instructions.' :
      'Setup complete. Open a new agent session in this project. Describe the change in your own words.');
  } finally {
    terminal?.close();
  }
}
