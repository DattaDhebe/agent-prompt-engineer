import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executable } from '../runtime.mjs';

import { guidance, names } from '../workspace/client.mjs';

const server = fileURLToPath(new URL('../checked/tools.mjs', import.meta.url));
import { steadyRole } from '../../../profiles/steady.mjs';

function environment(home) {
  const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'LANG'];
  return {
    ...Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]])),
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TMP: home, TEMP: home, TMPDIR: home, CODEX_HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_TMPDIR: home,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1',
    ENABLE_TOOL_SEARCH: 'false', ANTHROPIC_AUTH_TOKEN: 'local-only', HTTP_PROXY: 'http://127.0.0.1:1',
    HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1',
  };
}

function client(agent, model, cwd, config, limit, roleFile) {
  const repo = { command: process.execPath, args: [server], env: { APE_WORKSPACE_CONFIG: config } };
  if (agent === 'codex') {
    const settings = [
      ...(roleFile ? ['model_instructions_file=' + JSON.stringify(roleFile)] : []),
      'analytics.enabled=false', 'features.shell_tool=false', 'features.multi_agent=false',
      'features.goals=false', 'web_search="disabled"', 'features.apps=false',
      'mcp_servers.repo.command=' + JSON.stringify(repo.command),
      'mcp_servers.repo.args=' + JSON.stringify(repo.args),
      'mcp_servers.repo.cwd=' + JSON.stringify(cwd),
      'mcp_servers.repo.env.APE_WORKSPACE_CONFIG=' + JSON.stringify(config),
      'mcp_servers.repo.required=true',
      ...names.map(name => 'mcp_servers.repo.tools.' + name + '.approval_mode="approve"'),
    ];
    return ['exec', '--oss', '--local-provider', 'ollama', '--model', model, '--ephemeral',
      '--ignore-user-config', '--sandbox', 'read-only', '--json', ...settings.flatMap(s => ['-c', s]), '-'];
  }
  if (agent !== 'claude') throw new Error('Unsupported client.');
  return ['-p', ...(roleFile ? ['--system-prompt-file', roleFile] : []), '--model', model, '--output-format', 'json', '--no-session-persistence', '--tools', '',
    '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { repo } }),
    '--allowedTools', ...names.map(n => 'mcp__repo__' + n), '--setting-sources', 'project',
    '--permission-mode', 'dontAsk', '--disable-slash-commands', '--max-turns', String(limit)];
}

// Keep path text fixed for a collection without reusing any home or project.
// mkdir is exclusive, so a concurrent session cannot inherit another's files.
let parent;
export async function withStableRoot(work) {
  if (parent) throw new Error('A collection is already active.');
  parent = true;
  let created;
  try {
    created = await mkdtemp(join(await realpath(tmpdir()), 'ape-steady-'));
    parent = created;
    return await work();
  } finally {
    parent = undefined;
    if (created) await rmdir(created);
  }
}

// These fixtures contain synthetic files only. Never copy a real checkout,
// a user's CLI settings, grader data or the reference answer into this project.
export async function project({ item, arm, agent }, work) {
  if (!parent) return withStableRoot(() => project({ item, arm, agent }, work));
  if (typeof parent !== 'string') throw new Error('Collection is starting.');
  const root = join(parent, 'session');
  await mkdir(root);
  try {
    const home = join(root, 'home');
    const cwd = join(root, 'project');
    const config = join(root, 'config.json');
    const log = join(root, 'tools.jsonl');
    const env = environment(home);
    await mkdir(cwd);
    await mkdir(home);
    const options = { cwd, env, windowsHide: true, stdio: 'ignore' };
    execFileSync('git', ['init', '--quiet', '--template=', '--initial-branch=main'], options);
    const guide = join(cwd, agent === 'codex' ? 'AGENTS.md' : 'CLAUDE.md');
    await writeFile(guide, guidance + '\n', { flag: 'wx' });
    for (const [path, text] of Object.entries(item.files)) {
      if (!/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(path)) throw new Error('Invalid project path.');
      const target = resolve(cwd, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text, { flag: 'wx' });
    }
    // Use the same synthetic, clean starting revision on both sides. In
    // particular, Git status must not give one client a free file listing.
    execFileSync('git', ['add', '--', '.'], options);
    execFileSync('git', ['-c', 'user.name=Example', '-c', 'user.email=sample@example.invalid',
      'commit', '--quiet', '-m', 'Initial project'], { ...options, env: { ...env,
        GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' } });
    // Native role selection is confined to this fresh, empty client home.
    // Both projects keep the same existing guidance and clean Git status.
    let roleFile;
    if (arm !== 'baseline' && arm !== 'optimized') throw new Error('Invalid setup.');
    const guideChoice = arm === 'optimized' ? steadyRole(item.request) : null;
    if (guideChoice) {
      roleFile = join(home, 'role.md');
      await writeFile(roleFile, guideChoice.role, { flag: 'wx', mode: 0o600 });
    }
    const instructions = await readFile(guide, 'utf8');
    if (instructions !== guidance + '\n') throw new Error('Unexpected project instructions.');
    await writeFile(config, JSON.stringify({ files: Object.keys(item.files), file: item.file,
      publicTests: item.publicTests, feedback: false, log }), { flag: 'wx', mode: 0o600 });
    await writeFile(log, '', { flag: 'wx', mode: 0o600 });
    const run = async (url, model, limit) => {
      const settings = { ...env, CODEX_OSS_BASE_URL: url + '/v1', ANTHROPIC_BASE_URL: url,
        ANTHROPIC_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model };
      const args = client(agent, model, cwd, config, limit, roleFile);
      return new Promise(resolve => {
        const child = execFile(executable(agent), args, { cwd, env: settings, windowsHide: true,
          timeout: 480000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve({ ok: !err, stdout }));
        child.stdin.on('error', () => {});
        child.stdin.end(item.request);
      });
    };
    const result = await work(run);
    if (await readFile(guide, 'utf8') !== instructions) throw new Error('Project instructions changed.');
    for (const [path, text] of Object.entries(item.files)) {
      if (path !== item.file && await readFile(resolve(cwd, path), 'utf8') !== text) throw new Error('Unexpected file edit.');
    }
    const final = item.file ? await readFile(resolve(cwd, item.file), 'utf8') : null;
    const tools = (await readFile(log, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
    return { result, tools, final };
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
