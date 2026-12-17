import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFile, lstat, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { briefRole, briefTopic } from './brief.mjs';
import { projectTurn } from './context.mjs';
import { sha256 } from '../eval/run.mjs';
import { parseTurn } from '../eval/agent/collect.mjs';
import { executable } from '../eval/agent/runtime.mjs';
import { adaptCodex, needsAdapter } from './ollama.mjs';
import { provider } from '../local.mjs';

const loopback = 'http://127.0.0.1:11434';
const model = 'qwen2.5-coder:7b';

// The established local transport is pinned by published study plans. A
// parity test compares this isolated variant with that transport byte for
// byte outside the native role setup. No project or user settings change.
function client(agent, home, url) {
  // Dedicated CLI homes keep account settings, logins and session histories out of the bridge.
  const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'LANG'];
  const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
  Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig') });
  if (agent === 'codex') {
    // Fresh Codex homes may otherwise trigger background Git catalog fetches.
    // Restrict only the isolated child, leaving the project's Git config alone.
    Object.assign(env, { CODEX_HOME: home, CODEX_OSS_BASE_URL: url + '/v1',
      GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0' });
    return { env, args: ['exec', '--oss', '--local-provider', 'ollama', '--model', model, '--ephemeral',
      '--ignore-user-config', '--sandbox', 'read-only', '--json', '-c', 'analytics.enabled=false',
      '-c', 'features.shell_tool=false', '-c', 'features.multi_agent=false', '-c', 'features.goals=false',
      '-c', 'web_search="disabled"', '-'] };
  }
  if (agent !== 'claude') throw new Error('Choose codex or claude.');
  Object.assign(env, { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1', ANTHROPIC_AUTH_TOKEN: 'ollama',
    ANTHROPIC_BASE_URL: url, ANTHROPIC_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: model });
  return { env, args: ['-p', '--model', model, '--output-format', 'json', '--no-session-persistence',
    '--tools', '', '--strict-mcp-config', '--setting-sources', 'project', '--permission-mode', 'dontAsk',
    '--disable-slash-commands', '--max-turns', '1'] };
}

// Send a single local turn to Ollama. Never relay credentials, arbitrary URLs
// or client headers. A fresh random path confines the bridge to this invocation.
export async function briefAnswer({ agent, cwd, request, enabled = [], endpoint = loopback, historical = false, slot }) {
  if (!request.trim()) throw new Error('Expected a nonempty request.');
  if (agent === 'claude') {
    // Print mode reads project settings without a trust dialog. Do not inherit
    // hook commands or backend overrides from a project's settings file.
    const settings = await lstat(join(cwd, '.claude', 'settings.json')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (settings) throw new Error('This isolated Claude runner requires a project without .claude/settings.json.');
  }
  const runtime = await provider(endpoint);
  const file = await readFile(join(cwd, 'AGENTS.md'), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const source = file.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').trimEnd();
  const prefix = '/' + randomUUID();
  const calls = [];
  let layoutError;
  const server = createServer(async (req, res) => {
    try {
      if (!req.url.startsWith(prefix + '/') || req.headers.origin) return res.writeHead(404).end();
      const path = req.url.slice(prefix.length).split('?')[0];
      const turn = path === (agent === 'codex' ? '/v1/responses' : '/v1/messages');
      if (!turn && !['/api/tags', '/api/version', '/api/show', '/v1/models'].includes(path)) {
        return res.writeHead(404).end();
      }
      const buffers = [];
      let size = 0;
      for await (const part of req) {
        if ((size += part.length) > 4 * 1024 * 1024) throw new Error();
        buffers.push(part);
      }
      let body = Buffer.concat(buffers).toString('utf8');
      if (turn) {
        const packet = JSON.parse(body);
        if (packet.model !== model || calls.length) return res.writeHead(400).end();
        // An installed policy must match the actual relay packet. Frozen
        // experiments pass their predeclared topic arrays directly.
        const topics = typeof enabled === 'function'
          ? await enabled({ agent, source, request, runtime, packet }) : enabled;
        const choice = projectTurn(agent, packet, request, source, topics);
        let parts = 0;
        if (agent === 'codex' && !historical && needsAdapter(runtime)) {
          try {
            const adapted = adaptCodex(packet);
            body = JSON.stringify(adapted.packet);
            parts = adapted.parts;
          } catch (error) {
            layoutError = error;
            return res.writeHead(400).end();
          }
        } else if (choice?.topic) body = JSON.stringify(packet);
        calls.push({ topic: choice?.topic ?? null, guide: choice ? sha256(choice.guide) : null,
          ...(parts ? { developerParts: parts } : {}),
          tools: sha256(JSON.stringify(packet.tools ?? [])) });
      }
      const result = await fetch(endpoint + path, { method: req.method, body: body || undefined,
        headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(150000) });
      res.writeHead(result.status, { 'content-type': result.headers.get('content-type') || 'application/json' });
      for await (const chunk of result.body) res.write(chunk);
      res.end();
    } catch {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    }
  });
  const home = slot === undefined ? await mkdtemp(join(tmpdir(), 'ape-local-')) :
    await (await import('./home.mjs')).freshHome(slot);
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port + prefix;
    const { env, args } = client(agent, home, url);
    const role = briefRole(briefTopic(request));
    if (!role) throw new Error('Expected an independent task.');
    const path = join(home, 'role.md');
    await writeFile(path, role, { flag: 'wx', mode: 0o600 });
    if (agent === 'codex') args.splice(-1, 0, '-c', 'model_instructions_file=' + JSON.stringify(path));
    else args.push('--system-prompt-file', path);
    const output = await new Promise((resolve, reject) => {
      const child = execFile(executable(agent), args, { cwd, env, windowsHide: true, timeout: 180000,
        maxBuffer: 2 ** 20 }, (err, stdout) => err ?
        reject(layoutError ?? new Error(agent + ' failed (' + (err.code ?? 'timeout') + ').')) : resolve(stdout));
      child.stdin.on('error', () => {});
      child.stdin.end(request);
    });
    if (calls.length !== 1) throw new Error('Expected a single local inference.');
    return { runtime, call: calls[0], ...parseTurn(agent, output) };
  } finally {
    server.close();
    server.closeAllConnections();
    await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}
