import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { executable } from '../runtime.mjs';

const same = (a, b) => typeof b === 'string' && isAbsolute(b) && relative(a, b) === '';

// Inspect only a disposable fixture. No thread, hook execution or trust edits.
export async function listHooks(cwd, env) {
  const home = env?.CODEX_HOME;
  if (!home || !isAbsolute(home) || !isAbsolute(cwd) || !env.PATH || same(home, cwd) ||
      !['HOME', 'USERPROFILE', 'TEMP'].every(k => same(home, env[k])) ||
      ['APPDATA', 'LOCALAPPDATA', 'TMP', 'TMPDIR'].some(k => env[k] && !same(home, env[k])) ||
      [homedir(), join(homedir(), '.codex'), process.env.CODEX_HOME].some(p => same(home, p) || same(cwd, p))) {
    throw new Error('Expected an isolated Codex home and project.');
  }
  const files = [home, join(cwd, '.codex')].flatMap(dir => ['hooks.json', 'config.toml'].map(f => join(dir, f)));
  const child = spawn(executable('codex'), ['app-server', '--stdio', '-c', 'analytics.enabled=false'], {
    cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  return new Promise((resolve, reject) => {
    let pending = 1, buffer = '', bytes = 0, hooks, error;
    const fail = message => {
      if (error) return;
      error = new Error(message);
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => fail('Codex hook inspection timed out.'), 20000);
    child.on('error', () => fail('Cannot start Codex hook inspection.'));
    child.stdin.on('error', () => fail('Cannot send Codex hook query.'));
    child.stdout.on('error', () => fail('Cannot read Codex hook response.'));
    child.once('close', code => {
      clearTimeout(timer);
      if (error || code !== 0 || !hooks || buffer.trim()) reject(error ?? new Error('Incomplete Codex hook inspection.'));
      else resolve(hooks);
    });
    const send = request => child.stdin.write(JSON.stringify(request) + '\n');
    function receive({ id, method, result, error }) {
      if (error) return fail('Codex hook query failed.');
      if (id === undefined && method) return; // asynchronous notification
      if (hooks || id !== pending || !result || method) return fail('Unexpected Codex response.');
      if (id === 1) {
        if (!same(home, result.codexHome)) return fail('Unexpected Codex home.');
        pending = 2;
        send({ method: 'initialized' });
        return send({ method: 'hooks/list', id: 2, params: { cwds: [cwd] } });
      }
      const row = result.data?.[0];
      if (!Array.isArray(result.data) || result.data.length !== 1 || !same(cwd, row?.cwd) ||
          !Array.isArray(row.errors) || row.errors.length || !Array.isArray(row.hooks) ||
          row.hooks.some(h => !files.some(path => same(path, h?.sourcePath)))) {
        return fail('Unexpected Codex hook sources or configuration errors.');
      }
      hooks = row.hooks;
      child.stdin.end();
    }
    child.stdout.setEncoding('utf8').on('data', chunk => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 2 ** 20) return fail('Oversized Codex hook response.');
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (error) break;
        try { receive(JSON.parse(line)); }
        catch { fail('Invalid Codex hook response.'); }
      }
    });
    send({ method: 'initialize', id: 1, params: { clientInfo: { name: 'ape_hook_check', version: '1' } } });
  });
}
