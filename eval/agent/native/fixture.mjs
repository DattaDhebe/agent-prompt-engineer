import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { listHooks } from '../cue/list.mjs';

const scriptDigest = '2e10218d22bb63c68602ff9f156a2ae4753666f254c59d1dab74aa677b6f7572';
const create = { flag: 'wx', mode: 0o600 };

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

// Only this fixed, local script can be installed. No workspace, command or
// hook definition is supplied by a caller or a benchmark request.
async function prepare({ cwd, home, root, env }, agent, arm) {
  const codex = agent === 'codex';
  const config = join(home, 'config.toml');
  const project = '[projects.' + JSON.stringify(cwd) + ']\ntrust_level = "trusted"\n';
  if (codex) await writeFile(config, project, create);
  if (arm === 'baseline') return;

  const source = await readFile(new URL('../../../profiles/task-hook.mjs', import.meta.url));
  if (createHash('sha256').update(source).digest('hex') !== scriptDigest) throw new Error('Unexpected hook source.');
  const script = join(root, 'task-hook.mjs').replaceAll('\\', '/');
  if (!/^(?:[a-z]:)?\/[a-z0-9_./ -]+$/i.test(script)) throw new Error('Unsupported test path.');
  await writeFile(script, source, create);
  const command = 'node --permission --allow-fs-read="' + script + '" "' + script + '"';
  const settings = JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command, timeout: 5 }] }] } });
  const dir = join(cwd, codex ? '.codex' : '.claude');
  const file = join(dir, codex ? 'hooks.json' : 'settings.json');
  await mkdir(dir);
  await writeFile(file, settings, create);
  if (!codex) return;

  // Model a reviewed definition in the disposable home only. Refuse
  // additional, changed or previously approved commands.
  async function inspect(status) {
    const hooks = await listHooks(cwd, env);
    const [h] = hooks;
    if (hooks.length !== 1 || !h.enabled || h.isManaged || h.source !== 'project' ||
        h.eventName !== 'userPromptSubmit' || h.trustStatus !== status || !h.key || !h.currentHash ||
        h.handlerType !== 'command' || h.command !== command || h.timeoutSec !== 5 || h.async ||
        relative(file, h.sourcePath) !== '' || !(await readFile(script)).equals(source) ||
        await readFile(file, 'utf8') !== settings) throw new Error('Unexpected synthetic hook.');
    return h;
  }
  const hook = await inspect('untrusted');
  const state = '[hooks.state.' + JSON.stringify(hook.key) + ']\ntrusted_hash = ' + JSON.stringify(hook.currentHash) + '\n';
  if (await readFile(config, 'utf8') !== project) throw new Error('Unexpected project configuration.');
  await writeFile(config, state, { flag: 'a' });
  const reviewed = await inspect('trusted');
  if (reviewed.key !== hook.key || reviewed.currentHash !== hook.currentHash) throw new Error('Changed hook.');
}

// Keep the same path text across trials, while replacing every file.
export async function withFixture(work) {
  const parent = await mkdtemp(join(await realpath(tmpdir()), 'ape-native-'));
  const root = join(parent, 'session');
  let closed = false, busy = false;
  async function open(agent, arm, callback) {
    if (closed || busy) throw new Error('Expected a single active fixture.');
    if (!['codex', 'claude'].includes(agent) || !['baseline', 'optimized'].includes(arm) ||
        typeof callback !== 'function') throw new Error('Invalid fixture request.');
    busy = true;
    try {
      await mkdir(root);
      try {
        const home = join(root, 'home'), cwd = join(root, 'project');
        const env = environment(home);
        await mkdir(home);
        await mkdir(cwd);
        execFileSync('git', ['init', '--quiet', '--template=', '--initial-branch=main'],
          { cwd, env, windowsHide: true, stdio: 'ignore' });
        const fixture = { cwd, home, root, env };
        await prepare(fixture, agent, arm);
        return await callback(fixture);
      } finally {
        if (relative(root, await realpath(root)) !== '') throw new Error('Changed fixture root.');
        await rm(root, { recursive: true, maxRetries: 10, retryDelay: 200 });
      }
    } finally {
      busy = false;
    }
  }
  try {
    return await work(open);
  } finally {
    closed = true;
    await rmdir(parent);
  }
}
