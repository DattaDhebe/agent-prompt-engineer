import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, opendir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256 } from '../../run.mjs';
import { commandMemory, projectCommand } from '../../../profiles/work.mjs';

const locks = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock' };
const conflicts = /^(?:\.npmrc|\.yarnrc(?:\.ya?ml)?|\.yarn|\.pnp\..+|\.?pnpmfile\..+|pnpm-workspace\.ya?ml|pnpm-lock\.yml|npm-shrinkwrap\.json|bun\.lockb?|bunfig\.toml|deno\.(?:jsonc?|lock)|lerna\.json|rush\.json|nx\.json|turbo\.json|\.nvmrc|\.node-version|\.tool-versions)$/i;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Bound the read itself. Never follow a link to a different manifest or lock.
async function source(path, limit) {
  const file = await lstat(path);
  if (!file.isFile() || !file.size || file.size > limit || file.nlink !== 1) throw new Error();
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await handle.stat();
    if (stat.dev !== file.dev || stat.ino !== file.ino || !stat.isFile()) throw new Error();
    const data = Buffer.alloc(file.size + 1);
    if ((await handle.read(data)).bytesRead !== file.size) throw new Error();
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data.subarray(0, file.size));
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error();
    return text;
  } finally {
    await handle.close();
  }
}

function uniqueJSON(text) {
  // JSON.parse silently drops duplicate keys. Count the original member names,
  // including escaped names, and compare with the surviving object members.
  let keys = -1; // JSON.parse visits the outer wrapper too.
  const result = JSON.parse(text, function (_, value) {
    if (!Array.isArray(this)) keys++;
    return value;
  });
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"(?:\s*:)?/g)) if (token[0].endsWith(':')) keys--;
  if (keys || !object(result)) throw new Error();
  return result;
}

function manifest(text) {
  const pkg = uniqueJSON(text);
  if (!object(pkg.scripts) ||
      ['workspaces', 'overrides', 'resolutions', 'pnpm', 'config', 'volta', 'devEngines'].some(k => Object.hasOwn(pkg, k)) ||
      Object.values(pkg.scripts).some(s => typeof s !== 'string' || !s.trim() || s.includes('\0'))) return null;
  return pkg;
}

// Recognize a narrow set of lock formats. The bytes are fingerprinted, never
// evaluated or used to construct commands.
function recognized(manager, text) {
  if (manager === 'npm') {
    const lock = uniqueJSON(text);
    return [1, 2, 3].includes(lock.lockfileVersion) &&
      (!Object.hasOwn(lock, 'packages') || object(lock.packages)) && !lock.packages?.['']?.workspaces;
  }
  if (/^(?:<<<<<<<|=======|>>>>>>>|\t|[^# \r\n:][^:\r\n]*$)/m.test(text)) return false;
  if (manager === 'pnpm') {
    return /^lockfileVersion: (['"]?)[1-9]\d?(?:\.\d+)?\1[ \t]*(?:\r?\n|$)/.test(text) &&
      !/\nlockfileVersion:/.test(text);
  }
  return /^(?:#[^\n]*\n|\r?\n)*(?:# yarn lockfile v1|__metadata:\r?\n +version: \d+)(?:\r?\n|$)/.test(text);
}

// The observer must rotate environment on any toolchain, configuration or
// other relevant state change not captured in the root manifest and lock.
export async function snapshot(cwd, environment) {
  if (typeof cwd !== 'string' || !cwd || typeof environment !== 'string' || !/^[a-f0-9]{64}$/.test(environment)) return null;
  try {
    const root = await realpath(cwd);
    if (relative(resolve(cwd), root) || !(await lstat(cwd)).isDirectory()) return null;
    const files = [];
    let count = 0;
    for await (const entry of await opendir(root)) {
      if (++count > 4096 || entry.isSymbolicLink() || conflicts.test(entry.name)) return null;
      const name = entry.name.toLowerCase();
      if (name === 'package.json' || Object.values(locks).includes(name)) {
        if (name !== entry.name || !entry.isFile()) return null;
        files.push(name);
      }
    }
    if (files.length !== 2 || !files.includes('package.json')) return null;
    const text = await source(join(root, 'package.json'), 256 * 1024);
    const pkg = manifest(text);
    if (typeof pkg?.packageManager !== 'string') return null;
    const manager = /^(npm|pnpm|yarn)@(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.exec(pkg.packageManager)?.[1];
    if (!manager || !files.includes(locks[manager])) return null;
    const lock = await source(join(root, locks[manager]), 4 * 1024 * 1024);
    if (!recognized(manager, lock)) return null;
    const test = Object.hasOwn(pkg.scripts, 'test') ? projectCommand(manager, 'test') : null;
    const build = Object.hasOwn(pkg.scripts, 'build') ? projectCommand(manager, 'build') : null;
    if (!test && !build) return null;
    const fingerprint = sha256(JSON.stringify([root, sha256(text), locks[manager], sha256(lock), environment]));
    return { manager, fingerprint, test, build };
  } catch {
    return null;
  }
}

async function npmCLI() {
  const bin = dirname(process.execPath);
  for (const base of [join(bin, 'node_modules'), join(bin, '../lib/node_modules'), join(bin, '../share/nodejs')]) {
    const cli = join(base, 'npm/bin/npm-cli.js');
    if ((await lstat(cli).catch(() => null))?.isFile()) return cli;
  }
  throw new Error('Bundled npm CLI unavailable.');
}

function check(ok) {
  if (!ok) throw new Error('Project command experiment failed.');
}

// Only this throwaway fixture is executable. Never accept a caller's working
// directory, script text, npm configuration or command as probe input.
export async function experiment(withConfirmed) {
  const cli = await npmCLI();
  const home = await mkdtemp(join(await realpath(tmpdir()), 'ape-project-'));
  try {
    const cwd = join(home, 'project');
    await mkdir(cwd);
    const win = process.platform === 'win32';
    const env = {
      HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TMP: home, TEMP: home, TMPDIR: home,
      PATH: dirname(process.execPath), NODE: process.execPath,
      npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
      npm_config_update_notifier: 'false', npm_config_ignore_scripts: 'true', npm_config_loglevel: 'silent',
      npm_config_cache: join(home, 'cache'), npm_config_userconfig: join(home, 'user.npmrc'),
      npm_config_globalconfig: join(home, 'global.npmrc'), npm_config_logs_max: '0',
    };
    if (win) Object.assign(env, { SystemRoot: process.env.SystemRoot, ComSpec: join(process.env.SystemRoot, 'System32/cmd.exe') });
    const npm = args => execFileSync(process.execPath, [cli, ...args], {
      cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 15000,
    }).trim();
    const version = npm(['--version']);
    const environment = sha256(JSON.stringify([process.version, cli, version, env]));
    // The leading @ keeps cmd.exe from stripping the executable's quotes.
    const node = win ? '@"%NODE%"' : '"$NODE"';
    const pkg = { name: 'synthetic', version: '1.0.0', packageManager: 'npm@' + version,
      scripts: { test: node + ' --version', build: node + ' -v' } };
    const lock = JSON.stringify({ name: pkg.name, version: pkg.version, lockfileVersion: 3, packages: { '': { name: pkg.name, version: pkg.version } } });
    const save = data => writeFile(join(cwd, 'package.json'), JSON.stringify(data));
    await save(pkg);
    await writeFile(join(cwd, locks.npm), lock);
    const current = () => snapshot(cwd, environment);
    const initial = await current();
    check(initial?.test === 'npm test' && initial.build === 'npm run build');
    const counts = { sessions: 0, verifiedExits: 0, confirmed: 0, replayRejected: 0, crossTopicRejected: 0,
      abortReset: 0, scriptInvalidated: 0, lockInvalidated: 0, environmentInvalidated: 0 };
    const memory = commandMemory();
    const events = [];
    for (let i = 0; i < 2; i++) {
      const session = randomBytes(32).toString('hex');
      counts.sessions++;
      for (const topic of ['test', 'build']) {
        const before = await current();
        check(before?.fingerprint === initial.fingerprint);
        check(npm(topic === 'test' ? ['test'] : ['run', 'build']) === process.version);
        const after = await current();
        check(after?.fingerprint === initial.fingerprint);
        const event = { before, after, session, command: initial[topic], exit: 0, verified: true };
        events.push(event);
        counts.verifiedExits++;
        memory.observe(event);
        const request = topic + ' command?';
        if (!i) {
          memory.observe(event);
          check(memory.suggest(request, after) === null);
          counts.replayRejected++;
        } else {
          check(memory.suggest(request, after)?.command === initial[topic]);
          counts.confirmed++;
          if (topic === 'test') {
            check(memory.suggest('build command?', after) === null);
            counts.crossTopicRejected++;
          }
        }
      }
    }
    if (withConfirmed) {
      try {
        await withConfirmed({ cwd, current, memory });
      } finally {
        memory.clear();
      }
      for (const event of events) memory.observe(event);
    }
    memory.observe({ ...events.at(-1), verified: false, exit: null });
    check(!memory.suggest('test command?', initial) && !memory.suggest('build command?', initial));
    counts.abortReset++;
    function invalidate(changed) {
      check(changed && changed.fingerprint !== initial.fingerprint);
      for (const event of events) memory.observe(event);
      check(memory.suggest('test command?', initial) && memory.suggest('build command?', initial));
      check(!memory.suggest('test command?', changed) && !memory.suggest('build command?', initial));
    }
    invalidate(await snapshot(cwd, sha256(environment)));
    counts.environmentInvalidated++;
    await save({ ...pkg, scripts: { ...pkg.scripts, test: node + ' -v' } });
    invalidate(await current());
    counts.scriptInvalidated++;
    await save(pkg);
    await writeFile(join(cwd, locks.npm), lock + '\n');
    invalidate(await current());
    counts.lockInvalidated++;
    return counts;
  } catch {
    throw new Error('Isolated npm experiment failed.');
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  experiment().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error('Isolated npm experiment unavailable.');
    process.exitCode = 1;
  });
}
