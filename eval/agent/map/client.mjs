import { execFile, execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executable } from '../runtime.mjs';

import { mapRole, projectMap } from '../../../profiles/project-map.mjs';
import { guidance, names } from '../workspace/client.mjs';

const server = fileURLToPath(new URL('../checked/tools.mjs', import.meta.url));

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
      '--sandbox', 'read-only', '--json', ...settings.flatMap(s => ['-c', s]), '-'];
  }
  if (agent !== 'claude') throw new Error('Unsupported client.');
  return ['-p', ...(roleFile ? ['--system-prompt-file', roleFile] : []), '--model', model, '--output-format', 'json', '--no-session-persistence', '--tools', '',
    '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { repo } }),
    '--allowedTools', ...names.map(n => 'mcp__repo__' + n), '--setting-sources', 'project',
    '--permission-mode', 'dontAsk', '--disable-slash-commands', '--max-turns', String(limit)];
}

export function project(open, { item, arm, agent }, work) {
  // The frozen fixture creates an empty project and client home. Its baseline
  // path installs no hook, including in the two arms tested here.
  return open(agent, 'baseline', async ({ root, cwd, env }) => {
    const config = join(root, 'config.json');
    const log = join(root, 'tools.jsonl');
    const options = { cwd, env, windowsHide: true, stdio: 'ignore' };
    const guide = join(cwd, agent === 'codex' ? 'AGENTS.md' : 'CLAUDE.md');
    const map = arm === 'baseline' ? null : projectMap(Object.keys(item.files));
    const roleFile = arm === 'optimized' && map ? join(root, 'role.md') : undefined;
    if (roleFile) await writeFile(roleFile, mapRole, { flag: 'wx' });
    const projectRules = guidance + '\n' + (map ? '\n' + map + '\n' : '');
    await writeFile(guide, projectRules, { flag: 'wx' });
    for (const [path, text] of Object.entries(item.files)) {
      if (!/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(path)) throw new Error('Invalid project path.');
      const target = resolve(cwd, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text, { flag: 'wx' });
    }
    // Start with the same synthetic files and a clean tree in both arms. In
    // particular, Git status must not give one client a free file listing.
    execFileSync('git', ['add', '--', '.'], options);
    execFileSync('git', ['-c', 'user.name=Example', '-c', 'user.email=sample@example.invalid',
      'commit', '--quiet', '-m', 'Initial project'], { ...options, env: { ...env,
        GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' } });
    const instructions = await readFile(guide, 'utf8');
    if (instructions !== projectRules) throw new Error('Unexpected project instructions.');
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
  });
}
