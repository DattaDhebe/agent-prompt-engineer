// Isolated CLI integration probe. Only fixed, read-only file lookups
// can come from this loopback provider. No saved user credentials or data.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { executable } from '../runtime.mjs';
import { withProject } from '../prefix/probe.mjs';
import { sha256 } from '../../run.mjs';
import { stallMonitor } from '../../../profiles/work.mjs';

const model = 'qwen2.5-coder:7b';
const calls = process.platform === 'win32'
  ? ['Get-Content -LiteralPath AGENTS.md', ...Array(3).fill('Get-Content -LiteralPath absent.txt')]
  : ['cat AGENTS.md', ...Array(3).fill('cat absent.txt')];

function reply(res, step, tool) {
  const cmd = calls[step];
  const id = 'resp_' + step;
  const call = { type: 'function_call', id: 'fc_' + step, call_id: 'call_' + step, name: tool,
    arguments: JSON.stringify(tool === 'exec_command' ? { cmd, login: false } : { command: cmd, login: false }) };
  const content = [{ type: 'output_text', text: 'Probe complete.', annotations: [] }];
  const message = { type: 'message', id: 'msg_probe', role: 'assistant', content };
  const item = cmd ? call : message;
  let sequence_number = 0;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (type, data) => res.write('event: ' + type + '\ndata: ' +
    JSON.stringify({ type, sequence_number: sequence_number++, ...data }) + '\n\n');
  send('response.created', { response: { id, model, status: 'in_progress', output: [] } });
  send('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress',
    ...(cmd ? { arguments: '' } : { content: [] }) } });
  if (cmd) {
    send('response.function_call_arguments.delta', { output_index: 0, item_id: item.id, delta: call.arguments });
    send('response.function_call_arguments.done', { output_index: 0, item_id: item.id, arguments: call.arguments });
  } else send('response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta: content[0].text });
  send('response.output_item.done', { output_index: 0, item: { ...item, status: 'completed' } });
  send('response.completed', { response: { id, model, status: 'completed', output: [item],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
  res.end();
}

async function probe(cwd, home) {
  const prefix = '/' + randomUUID();
  let steps = 0, failure, rejected = 0;
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.origin || !req.url.startsWith(prefix + '/')) return res.writeHead(404).end();
      const path = req.url.slice(prefix.length).split('?')[0];
      if (path === '/api/tags') return res.end(JSON.stringify({ models: [{ name: model }] }));
      if (path === '/api/version') return res.end('{"version":"0.40.22"}');
      if (path === '/api/show') return res.end('{}');
      if (path === '/v1/models') return res.end(JSON.stringify({ data: [{ id: model }] }));
      if (path !== '/v1/responses' || steps > calls.length) return res.writeHead(400).end();
      let body = '';
      for await (const chunk of req.setEncoding('utf8')) {
        body += chunk;
        if (body.length > 2 ** 20) throw new Error('Large request.');
      }
      const packet = JSON.parse(body);
      const outcome = packet.input?.at(-1)?.output;
      if (steps && /rejected.*approval|approval.*reject/i.test(JSON.stringify(outcome))) rejected++;
      const tool = packet.tools.find(t => ['exec_command', 'shell_command'].includes(t.name))?.name;
      if (!tool) throw new Error('Shell unavailable.');
      reply(res, steps++, tool);
    } catch (e) {
      failure = e instanceof SyntaxError ? 'Unknown protocol.' : e.message;
      res.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'LANG'];
    const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
    Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
      TMP: home, TEMP: home, TMPDIR: home, PATH: dirname(process.execPath) + delimiter + env.PATH,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
      CODEX_HOME: home, GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0',
      CODEX_OSS_BASE_URL: 'http://127.0.0.1:' + server.address().port + prefix + '/v1' });
    const args = ['exec', '--oss', '--local-provider', 'ollama', '--model', model, '--ephemeral',
      '--ignore-user-config', '--sandbox', 'read-only', '--json', '-c', 'analytics.enabled=false',
      '-c', 'features.multi_agent=false', '-c', 'features.goals=false', '-c', 'web_search="disabled"',
      '-'];
    const stdout = await new Promise((resolve, reject) => {
      const child = execFile(executable('codex'), args, { cwd, env, windowsHide: true,
        timeout: 30000, maxBuffer: 1024 * 1024 }, (err, output) => {
        if (err) reject(new Error(failure || 'Isolated Codex probe failed at step ' + steps));
        else resolve(output);
      });
      child.stdin.on('error', () => {});
      child.stdin.end('Read the guide once, then check the missing synthetic file three times.');
    });
    const messages = stdout.trimEnd().split('\n').map(line => JSON.parse(line));
    const monitor = stallMonitor();
    const results = [];
    for (const event of messages) {
      if (event.type !== 'item.completed' || event.item.type !== 'command_execution') continue;
      const { command, aggregated_output: message, exit_code: code } = event.item;
      const status = code === 0 ? 'ok' : Number.isInteger(code) ? 'failed' : 'unknown';
      const advice = monitor.observe({ turn: 1, revision: 0, status, message, key: sha256(JSON.stringify([command, message])) });
      results.push({ command: command.includes(calls[results.length]), status, missing: /cannot find path|no such file|does not exist/i.test(message),
        advisory: advice?.period ?? null });
    }
    if (steps === 5 && rejected === 4 && results.length === 4 &&
        results.every(r => r.command && r.status === 'unknown' && !r.missing && r.advisory === null)) {
      console.log({ steps, rejected, warnings: 0, positiveTest: 'unverified' });
      return;
    }
    console.log({ steps, results });
    if (steps !== 5 || results.length !== 4 || results.some((r, i) => !r.command ||
        r.status !== (i ? 'failed' : 'ok') || r.missing !== Boolean(i) ||
        r.advisory !== (i === 3 ? 1 : null))) throw new Error('Unexpected native events.');
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = await mkdtemp(join(tmpdir(), 'ape-codex-probe-'));
  try {
    await withProject(cwd => probe(cwd, home));
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}
