// Optional native check in disposable Git projects. The local provider rejects
// every inference request. No credentials, model, tool execution or logs needed.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runInNewContext } from 'node:vm';
import { executable } from '../eval/agent/runtime.mjs';

const installer = fileURLToPath(new URL('../install.mjs', import.meta.url));
const model = 'qwen2.5-coder:7b';
const request = 'Fix total in cart.js so an empty cart returns zero.';
const shared = 'Keep the exported cart functions compatible.';
const own = 'Leave the existing currency labels alone.';
const normalize = text => text.replaceAll('\r\n', '\n').trimEnd();

export function verifyActivation(packet, agent, prompt, rule, copies) {
  const messages = agent === 'codex' ? packet.input : packet.messages;
  assert.ok(packet.model === model && !packet.previous_response_id &&
    !messages.some(m => m.role === 'assistant'), 'Expected a fresh native session.');
  const last = messages.findLast(m => m.role === 'user');
  assert.ok(last?.content.at(-1)?.text === prompt, 'Changed user request.');
  const blocks = [packet.system, packet.instructions, ...messages.map(m => m.content)].flat();
  const context = normalize(blocks.map(part => typeof part === 'string' ? part : part?.text).join('\n'));
  const count = text => context.split(text).length - 1;
  assert.equal(count(prompt), 1, 'Repeated user request.');
  assert.equal(count(rule), copies, 'Unexpected coding rule count.');
  const tools = packet.tools.map(t => t.name);
  assert.ok(agent === 'codex' ? tools.some(t => ['exec_command', 'shell_command'].includes(t))
    : tools.includes('Read') && tools.includes('Edit'), 'Missing native coding tools.');
  return count;
}

export function verifyRequest(packet, agent, rule, existing, imported) {
  const count = verifyActivation(packet, agent, request, rule, 1);
  assert.equal(count(shared), Number(existing && (agent === 'codex' || imported)), 'Unexpected shared rules.');
  assert.equal(count(own), Number(existing && agent === 'claude'), 'Unexpected Claude rules.');
}

function environment(home) {
  const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'LANG'];
  const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
  return { ...env, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TMP: home, TEMP: home, TMPDIR: home, CODEX_HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_TMPDIR: home,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1',
    ANTHROPIC_AUTH_TOKEN: 'mock-only', ANTHROPIC_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: model, HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1',
    NO_PROXY: '127.0.0.1' };
}

export async function session(cwd, home, agent, inspect, prompt = request, prepareHome) {
  await mkdir(home);
  // Only the hook probe needs an isolated configuration. Normal setup
  // checks keep ignoring all client configuration outside the project.
  if (prepareHome) await prepareHome(environment(home));
  const prefix = '/' + randomUUID();
  let calls = 0, failure;
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.origin || !req.url.startsWith(prefix + '/')) return res.writeHead(404).end();
      const path = req.url.slice(prefix.length).split('?')[0];
      if (path === '/api/tags') return res.end(JSON.stringify({ models: [{ name: model }] }));
      if (path === '/api/version') return res.end('{"version":"0.40.22"}');
      if (path === '/api/show') return res.end('{}');
      if (path === '/v1/models') return res.end(JSON.stringify({ data: [{ id: model }] }));
      if (req.method !== 'POST' || path !== (agent === 'codex' ? '/v1/responses' : '/v1/messages')) {
        return res.writeHead(404).end();
      }
      let body = '';
      for await (const chunk of req.setEncoding('utf8')) {
        body += chunk;
        if (body.length > 2 ** 20) throw new Error();
      }
      calls++;
      inspect(JSON.parse(body));
    } catch (error) {
      failure = error instanceof assert.AssertionError ? error : new Error('Unexpected native request format.');
    }
    // Claude retries 400 with fewer capabilities. Codex retries 403.
    const code = agent === 'codex' ? 400 : 403;
    const type = agent === 'codex' ? 'invalid_request_error' : 'permission_error';
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type, message: 'No inference in setup check' } }));
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + prefix;
    const env = { ...environment(home), CODEX_OSS_BASE_URL: base + '/v1', ANTHROPIC_BASE_URL: base };
    const args = agent === 'codex'
      ? ['exec', '--oss', '--local-provider', 'ollama', '--model', model, '--ephemeral',
        ...(prepareHome ? [] : ['--ignore-user-config']),
        '--sandbox', 'read-only', '--json', '-c', 'analytics.enabled=false', '-c', 'web_search="disabled"', '-']
      : ['-p', '--model', model, '--no-session-persistence', '--tools', 'Read,Edit', '--strict-mcp-config',
        '--setting-sources', 'project', '--permission-mode', 'dontAsk', '--disable-slash-commands', '--max-turns', '1'];
    const child = spawn(executable(agent), args, { cwd, env, windowsHide: true, timeout: 45000,
      stdio: ['pipe', 'ignore', 'ignore'] });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    const [code] = await once(child, 'close').catch(() => { throw new Error('Cannot start ' + agent + '.'); });
    if (failure) throw failure;
    assert.ok(code && calls === 1, agent + ' must reach the rejecting mock exactly once.');
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

export async function browserGuide(agent) {
  if (!['codex', 'claude'].includes(agent)) throw new Error('Expected codex or claude.');
  const file = agent === 'codex' ? 'AGENTS.md' : 'CLAUDE.md';
  const source = await readFile(new URL('../docs/workbench.js', import.meta.url), 'utf8');
  const { downloads } = runInNewContext(source + '\ncodingSetupFor(agent)', { agent });
  assert.equal(downloads.length, 1);
  const [{ path, name, content }] = downloads;
  assert.equal(path, file);
  assert.equal(name, file);
  return { file, content };
}

export async function withProject(run) {
  const root = await mkdtemp(join(tmpdir(), 'ape-setup-'));
  const cwd = join(root, 'project');
  try {
    await mkdir(cwd);
    const options = { cwd, env: environment(root), windowsHide: true, stdio: 'ignore' };
    const git = spawnSync('git', ['init', '--quiet', '--template=', '--initial-branch=main'], options);
    assert.equal(git.status, 0, 'Cannot initialize the test project.');
    await run({ cwd, root, options });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

async function trial(mode, agents, rule) {
  const existing = mode !== 'all';
  const imported = mode === 'both';
  await withProject(async ({ cwd, root, options }) => {
    const setup = (...flags) => {
      const run = spawnSync(process.execPath, [installer, 'setup', '--agent', mode, '--target', cwd, ...flags], options);
      assert.equal(run.status, 0, 'Setup failed for ' + mode + ' ' + flags.join(' '));
    };
    const fixture = 'export const total = prices => prices.reduce((a, b) => a + b);\n';
    await writeFile(join(cwd, 'cart.js'), fixture);
    if (mode === 'download') {
      const [agent] = agents;
      const { file, content } = await browserGuide(agent);
      assert.equal(content, rule + '\n');
      await writeFile(join(cwd, file), content, { flag: 'wx' });
      await session(cwd, join(root, agent), agent, packet => verifyRequest(packet, agent, rule, false, false));
      assert.equal(await readFile(join(cwd, file), 'utf8'), content);
      assert.equal(await readFile(join(cwd, 'cart.js'), 'utf8'), fixture);
      console.log(agent, 'loaded the downloaded', file, 'once with coding tools and the original request.');
      return;
    }
    const originals = { 'AGENTS.md': shared, 'CLAUDE.md': own + (imported ? '\r\n@AGENTS.md' : '') };
    if (existing) for (const [file, data] of Object.entries(originals)) await writeFile(join(cwd, file), data);
    setup('--yes');
    setup('--check');
    for (const agent of agents) {
      await session(cwd, join(root, agent), agent, packet => verifyRequest(packet, agent, rule, existing, imported));
    }
    setup('--undo', '--yes');
    for (const [file, data] of Object.entries(originals)) {
      const fileData = readFile(join(cwd, file), 'utf8');
      if (existing) assert.ok(await fileData === data, 'Original project rules changed.');
      else await assert.rejects(fileData, { code: 'ENOENT' });
    }
    assert.ok(await readFile(join(cwd, 'cart.js'), 'utf8') === fixture, 'Fixture changed.');
    console.log('setup --agent', mode, 'verified native context, tools and undo for', agents.join(' + '));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: { agent, download } } = parseArgs({ options: {
    agent: { type: 'string', default: 'both' }, download: { type: 'boolean' },
  } });
  if (!['codex', 'claude', 'both'].includes(agent)) throw new Error('Use node scripts/check-setup.mjs [--download] [--agent codex|claude|both]');
  const rule = normalize(await readFile(new URL('../profiles/coding.md', import.meta.url), 'utf8'));
  const clients = agent === 'both' ? ['codex', 'claude'] : [agent];
  if (download) {
    for (const client of clients) await trial('download', [client], rule);
  } else for (const mode of [...clients, 'both', 'all']) {
    await trial(mode, clients.includes(mode) ? [mode] : clients, rule);
  }
}
