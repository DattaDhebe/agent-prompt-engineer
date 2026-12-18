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
