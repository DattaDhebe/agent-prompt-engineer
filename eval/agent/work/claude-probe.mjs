// Optional integration check. Set APE_CLAUDE_BIN to the native Claude Code
// executable and run this file with Node. The model is scripted. Claude
// runs the commands and delivers hook input and context through its own CLI.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { executable } from '../runtime.mjs';
import { sha256 } from '../../run.mjs';
import { pauseAdvice, stallMonitor } from '../../../profiles/work.mjs';

const events = ['UserPromptSubmit', 'PostToolUse', ...Array(3).fill('PostToolUseFailure')];
const commands = ['node --version', ...Array(3).fill('node --ape-unknown-option')];
const model = 'local-probe';
const request = 'Run the fixed local Node version and bad option checks for the observer test.';
const done = 'Probe complete.';

// Hand-authored Messages API stream. The server never forwards a request,
// and no input from the client can influence the commands.
function reply(res, step) {
  const command = commands[step];
  const block = command ? { type: 'tool_use', name: 'Bash', id: 'toolu_probe' + step, input: {} }
    : { type: 'text', text: '' };
  const delta = command ? { type: 'input_json_delta', partial_json: JSON.stringify({ command }) }
    : { type: 'text_delta', text: done };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const emit = (type, data) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n');
  emit('message_start', { message: { type: 'message', id: 'msg_probe' + step, model, role: 'assistant',
    content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  emit('content_block_start', { index: 0, content_block: block });
  emit('content_block_delta', { index: 0, delta });
  emit('content_block_stop', { index: 0 });
  emit('message_delta', { delta: { stop_reason: command ? 'tool_use' : 'end_turn', stop_sequence: null },
    usage: { output_tokens: 2 } });
  emit('message_stop');
  res.end();
}

function environment(home, base) {
  const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'LANG'];
  const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
  return { ...env, PATH: dirname(process.execPath) + delimiter + env.PATH,
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TMPDIR: home, TMP: home, TEMP: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_TMPDIR: home,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
    GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    DISABLE_AUTOUPDATER: '1', ANTHROPIC_BASE_URL: base, ANTHROPIC_AUTH_TOKEN: 'mock-only',
    ANTHROPIC_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model,
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1' };
}

function observer(cwd) {
  const monitor = stallMonitor();
  let session, prompt, firstFailure;
  return (input, step) => {
    if (step >= events.length || input.hook_event_name !== events[step] || input.cwd !== cwd) return;
    if (step === 0) {
      if (input.prompt !== request || !input.session_id || !input.prompt_id) return;
      session = input.session_id;
      prompt = input.prompt_id;
      return { status: 'prompt' };
    }
    const command = input.tool_input?.command;
    if (session !== input.session_id || prompt !== input.prompt_id || input.tool_name !== 'Bash' ||
        command !== commands[step - 1] || input.tool_use_id !== 'toolu_probe' + (step - 1)) return;
    const status = input.hook_event_name === 'PostToolUse' ? 'ok' : 'failed';
    const message = status === 'failed' ? input.error : input.tool_response?.stdout;
    if (typeof message !== 'string') return;
    const key = sha256(JSON.stringify([command, message]));
    if (status === 'failed') {
      if (input.is_interrupt !== false || !/bad option.*--ape-unknown-option/i.test(message)) return;
      firstFailure ??= key;
      if (key !== firstFailure) return;
    } else if (input.tool_response.interrupted !== false || !/^v\d+\.\d+\.\d+/.test(message)) return;
    // The scripted commands cannot change this disposable project. They all
    // run in the same prompt, so turn and revision are fixed for this test.
    const advice = monitor.observe({ turn: 1, revision: 0, status, message, key });
    return { status, advice };
  };
}

async function probe() {
  if (!process.env.APE_CLAUDE_BIN) throw new Error('Set APE_CLAUDE_BIN to an installed native executable.');
  const bin = resolve(executable('claude'));
  const root = await mkdtemp(join(tmpdir(), 'ape-claude-probe-'));
  const cwd = join(root, 'project');
  const home = join(root, 'home');
  const prefix = '/' + randomUUID();
  const markers = events.map(() => randomUUID());
  const hooks = [];
  const calls = [];
  const observe = observer(cwd);
  const server = createServer(async (req, res) => {
    try {
      const path = req.url.split('?')[0];
      if (req.method !== 'POST' || req.headers.origin || ![prefix + '/hook', prefix + '/v1/messages'].includes(path)) {
        return res.writeHead(404).end();
      }
      const buffers = [];
      let size = 0;
      for await (const part of req) {
        if ((size += part.length) > 4 * 1024 * 1024) return res.writeHead(413).end();
        buffers.push(part);
      }
      const input = JSON.parse(Buffer.concat(buffers).toString('utf8'));
      if (path === prefix + '/hook') {
        const step = hooks.length;
        const observed = step === calls.length && observe(input, step);
        if (!observed) return res.writeHead(400).end();
        const { status, advice } = observed;
        hooks.push({ status, advisory: advice?.period ?? null });
        const additionalContext = advice ? markers[step] + '\n' + advice.text : markers[step];
        return res.end(JSON.stringify({ hookSpecificOutput: { hookEventName: events[step], additionalContext } }));
      }
      const step = calls.length;
      if (step >= events.length || hooks.length !== step + 1 || input.model !== model || !input.stream ||
          input.tools?.length !== 1 || input.tools[0].name !== 'Bash') return res.writeHead(400).end();
      const latest = input.messages.slice(input.messages.findLastIndex(m => m.role === 'assistant') + 1);
      const tool = latest.flatMap(m => m.content).find(b => b.type === 'tool_result');
      const content = JSON.stringify(latest);
      calls.push({ context: content.includes(markers[step]), adviceDelivered: content.includes(pauseAdvice),
        result: step ? tool?.tool_use_id === 'toolu_probe' + (step - 1) &&
          !!tool.is_error === (events[step] === 'PostToolUseFailure')
          : content.includes(request) });
      reply(res, step);
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  try {
    await mkdir(join(cwd, '.claude'), { recursive: true });
    await mkdir(home);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + prefix;
    // The hook forwards input in memory to this run's loopback observer.
    await writeFile(join(cwd, 'hook.mjs'), `import { readFileSync } from 'node:fs';
const result = await fetch(${JSON.stringify(base + '/hook')}, {
  method: 'POST', body: readFileSync(0), redirect: 'error', signal: AbortSignal.timeout(5000)
});
process.stdout.write(await result.text());
`);
    const settings = { hooks: Object.fromEntries([...new Set(events)].map((name, i) => [name, [{
      ...(i ? { matcher: '^Bash$' } : {}),
      hooks: [{ type: 'command', command: 'node hook.mjs', timeout: 10 }],
    }]])) };
    await writeFile(join(cwd, '.claude', 'settings.json'), JSON.stringify(settings));
    const env = environment(home, base);
    const args = ['-p', '--model', model, '--output-format', 'json', '--no-session-persistence',
      '--tools', 'Bash', '--allowedTools', ...[...new Set(commands)].map(c => 'Bash(' + c + ')'),
      '--strict-mcp-config', '--setting-sources', 'project', '--permission-mode', 'dontAsk',
      '--disable-slash-commands', '--max-turns', String(events.length)];
    const result = await new Promise(resolve => {
      const child = execFile(bin, args, { cwd, env, windowsHide: true, timeout: 45000, maxBuffer: 2 ** 20 },
        (err, stdout) => resolve({ code: err ? err.code ?? 'timeout' : 0, stdout }));
      child.stdin.on('error', () => {});
      child.stdin.end(request);
    });
    let complete = false;
    try {
      complete = !result.code && JSON.parse(result.stdout).result === done;
    } catch { /* Never log unparsed CLI output. */ }
    const ok = complete && calls.length === events.length && hooks.length === events.length &&
      hooks.every((h, i) => h.advisory === (i === commands.length ? 1 : null)) &&
      calls.every((c, i) => c.context && c.result && c.adviceDelivered === (i === commands.length));
    console.log(JSON.stringify({ ok, code: result.code, complete, hooks, calls }, null, 2));
    if (!ok) process.exitCode = 1;
  } finally {
    server.close();
    server.closeAllConnections();
    await rm(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 150 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await probe();
