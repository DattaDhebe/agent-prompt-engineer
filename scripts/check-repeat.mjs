// Optional native smoke test with generated feedback. The Node wrapper
// selects interactive input on a pipe so both output streams stay separate.
// These cases check a notice and accounting, never answer accuracy.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repeatNote } from '../profiles/rejection.mjs';

const small = process.argv[2] === '--4b';
if (process.argv.length !== (small ? 3 : 2)) throw new Error('Use node scripts/check-repeat.mjs [--4b]');
const install = fileURLToPath(new URL('../install.mjs', import.meta.url));
const command = `import { pathToFileURL } from 'node:url';
Object.defineProperty(process.stdin, 'isTTY', { value: true });
await import(pathToFileURL(process.argv[1]));`;
const task = 'Reply with just the word BLUE in capital letters.';
const input = [task, '/fail', task, '/retry', '/retry', '/pass', '/exit', ''].join('\n');

for (const agent of ['codex', 'claude']) {
  const cwd = await mkdtemp(join(tmpdir(), 'ape-rating-'));
  try {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));
    Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') });
    const options = { cwd, env, windowsHide: true, encoding: 'utf8', stdio: 'pipe' };
    execFileSync('git', ['init', '--quiet', '--template=', '--initial-branch=main'], options);
    execFileSync(process.execPath, [install, '--target', '.'], options);
    const initial = (await readdir(cwd)).sort().join('\n');
    for (const full of [false, true]) {
      const args = ['--input-type=module', '-e', command, install, 'ask', agent, '--track',
        ...(small ? ['--4b'] : []), ...(full ? ['--full'] : [])];
      const out = spawnSync(process.execPath, args, { ...options, input, timeout: 300000 });
      if (out.status !== 0) {
        // Never include a model reply, client log or local path in diagnostics.
        const reason = out.stderr?.match(/(?:codex|claude) failed \((?:\d+|timeout)\)|Local model required|Expected a single local inference|Timed out waiting|ollama serve exited|Local server unavailable|Run at the Git project root/)?.[0];
        throw new Error([agent, 'tracking session failed', out.status, out.signal, out.error?.code, reason,
          (out.stdout?.trim().split(/\r?\n/).filter(Boolean).length ?? 0) + ' output lines'].filter(Boolean).join(' · '));
      }
      const { stdout, stderr } = out;
      const replies = stdout.replaceAll('\r\n', '\n').split('\n');
      const notices = stderr.split(repeatNote).length - 1;
      const calls = stderr.split('Tokens · fresh ').length - 1;
      const costs = stderr.split('Estimated turn cost · $').length - 1;
      // Require a genuine positive fixture. A variable answer cannot
      // demonstrate exact repetition or its bypass.
      if (replies.length !== 5 || replies.at(-1) || !replies.slice(0, 4).every(t => t === 'BLUE')) {
        throw new Error(agent + ' did not produce four matching one-word replies. Detection unverified.');
      }
      if (calls !== 4 || costs !== 4 || notices !== (full ? 0 : 1) ||
          (!full && stderr.split(repeatNote)[0].split('Tokens · fresh ').length !== 4) ||
          !stderr.includes('Tasks 1 · calls 1 · first pass 0/1 · eventual pass 0/1') ||
          !stderr.includes('per success unavailable') ||
          !/Tasks 2 · calls 4 · first pass 0\/2 · eventual pass 1\/2\r?\nEstimated total (\$[\d.]+) · per success \1\r?$/m.test(stderr)) {
        throw new Error(agent + ' unexpected accounting or advisory.');
      }
      console.log(agent, small ? '4B' : '7B', full ? 'bypass' : 'normal', { calls, costs, notices });
    }
    execFileSync(process.execPath, [install, '--target', '.', '--check'], options);
    if ((await readdir(cwd)).sort().join('\n') !== initial) throw new Error('Unexpected project changes.');
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
  }
}
