import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from '../run.mjs';

const endpoint = 'http://127.0.0.1:11434';
export async function localModel(model) {
  const api = async name => {
    const response = await fetch(endpoint + '/api/' + name, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Local Ollama unavailable.');
    return response.json();
  };
  const tag = (await api('tags')).models.find(t => t.name === model);
  if (!tag?.digest || tag.remote_model || tag.remote_host || /cloud(:latest)?$/i.test(model)) {
    throw new Error('Choose a locally installed, non-cloud Ollama model.');
  }
  return { model, digest: tag.digest, ollama: (await api('version')).version };
}

// Keep logins, user configuration, proxies and external services out of the test.
function environment(home, base, model) {
  const allowed = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'LANG'];
  const env = Object.fromEntries(allowed.filter(k => process.env[k]).map(k => [k, process.env[k]]));
  return {
    ...env, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    CODEX_HOME: home, CODEX_OSS_BASE_URL: base + '/v1',
    CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1',
    ANTHROPIC_AUTH_TOKEN: 'ollama', ANTHROPIC_BASE_URL: base, ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
  };
}

function cli(agent, model) {
  if (agent === 'codex') return ['exec', '--oss', '--local-provider', 'ollama',
    '--model', model, '--ephemeral', '--ignore-user-config', '--sandbox', 'read-only',
    '--json', '-c', 'analytics.enabled=false', '-c', 'features.shell_tool=false',
    '-c', 'features.multi_agent=false', '-c', 'features.goals=false', '-c', 'web_search="disabled"', '-'];
  if (agent === 'claude') return ['-p', '--model', model, '--output-format', 'json',
    '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--setting-sources', 'project',
    '--permission-mode', 'dontAsk', '--disable-slash-commands', '--max-turns', '1'];
  throw new Error('Expected codex or claude.');
}

export function executable(agent) {
  return agent === 'claude' ? process.env.APE_CLAUDE_BIN || 'claude' : 'codex';
}

// A loopback-only observer checks instruction loading without saving prompts,
// authorization headers, filesystem paths or agent session transcripts.
async function observe(model, request, marker, calls) {
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, endpoint).pathname;
      const inference = ['/v1/responses', '/v1/messages'].includes(path);
      if (!inference && !['/api/tags', '/api/version', '/api/show', '/v1/models'].includes(path)) {
        res.writeHead(404).end();
        return;
      }
      const bytes = [];
      for await (const chunk of req) bytes.push(chunk);
      const body = Buffer.concat(bytes).toString('utf8');
      if (inference) {
        const data = JSON.parse(body);
        if (data.model !== model || calls.length >= 4) throw new Error('Unexpected model or excess calls.');
        const tools = (data.tools || []).map(t => t.name || t.type);
        const context = JSON.stringify([data.system, data.instructions, data.input, data.messages]);
        const includes = text => context.includes(JSON.stringify(text).slice(1, -1));
        const call = { task: includes(request), marker: !!marker && includes(marker),
          tools, toolsHash: sha256(JSON.stringify(data.tools ?? [])) };
        calls.push(call);
      }
      const upstream = await fetch(endpoint + path, { method: req.method, body: body || undefined,
        headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(120000) });
      res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json' });
      for await (const part of upstream.body) res.write(part);
      res.end();
    } catch {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return server;
}

export async function session({ agent, model, request, marker = '', prepare, debug = false }) {
  const args = cli(agent, model);
  const root = await mkdtemp(join(tmpdir(), 'ape-run-'));
  const cwd = join(root, 'project');
  const home = join(root, 'home');
  const calls = [];
  let server;
  try {
    await mkdir(cwd);
    await mkdir(home);
    server = await observe(model, request, marker, calls);
    const env = environment(home, 'http://127.0.0.1:' + server.address().port, model);
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd, env });
    if (prepare) await prepare(cwd);
    const result = await new Promise(resolve => {
      const child = execFile(executable(agent), args, { cwd, env, timeout: 150000, windowsHide: true,
        maxBuffer: 2 ** 20 }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
      child.stdin.on('error', () => {});
      child.stdin.end(request);
    });
    if (debug) console.error({ error: result.error?.code, calls });
    if (result.error) throw new Error(agent + ' session failed (' + (result.error.code ?? 'timeout') + ').');
    return { stdout: result.stdout, calls };
  } finally {
    if (server) {
      server.close();
      server.closeAllConnections();
    }
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
