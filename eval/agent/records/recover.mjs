// Recovery for the two stopped blocks only. The companion test compares
// these functions to the original sources. Allow up to 120 seconds for
// /api/version during GPU discovery. All measurement timeouts stay fixed.
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { answer, provider } from '../../../local.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { deliver } from '../../../profiles/format.mjs';
import { check } from '../mixed/run.mjs';
import { waitForCold } from '../context/cold.mjs';
import { pending, protocol } from './run.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { constants } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

async function privateAddress() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return `127.0.0.1:${port}`;
}

async function poll(url, ready, child) {
  const deadline = performance.now() + 120_000;
  let cause;
  while (performance.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      throw new Error(`ollama serve exited during startup (${child.exitCode ?? child.signalCode})`);
    }
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (ready(await response.json())) return;
      cause = undefined;
    } catch (error) {
      cause = error;
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${url}`, { cause });
}

export async function withLocalServer(work, { context, warm }) {
  if (!Number.isSafeInteger(context) || context < 4096 || typeof warm !== 'boolean') throw new Error('Invalid server settings.');
  const address = await privateAddress();
  const endpoint = 'http://' + address;
  const child = spawn('ollama', ['serve'], {
    windowsHide: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      OLLAMA_HOST: address,
      OLLAMA_KEEP_ALIVE: warm ? '10m' : '0',
      OLLAMA_NUM_PARALLEL: '1',
      OLLAMA_NO_CLOUD: '1',
      OLLAMA_NOPRUNE: '1',
      OLLAMA_CONTEXT_LENGTH: String(context),
    },
  });
  const closed = new Promise(resolve => child.once('close', () => resolve(true)));
  const stop = signal => {
    if (child.pid && child.exitCode === null && child.signalCode === null) child.kill(signal);
  };
  const onExit = () => stop('SIGKILL');
  const onSignal = signal => process.exit(128 + constants.signals[signal]);
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'];
  process.once('exit', onExit);
  for (const signal of signals) process.once(signal, onSignal);
  try {
    await once(child, 'spawn');
    await poll(endpoint + '/api/version', data => Boolean(data.version), child);
    return await work(endpoint);
  } finally {
    stop('SIGTERM');
    if (!await Promise.race([closed, sleep(3000, false, { ref: false })])) {
      stop('SIGKILL');
      await closed;
    }
    process.off('exit', onExit);
    for (const signal of signals) process.off(signal, onSignal);
  }
}

export async function collect(frozen, agent, { slot, destination } = {}) {
  const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (version !== frozen.plan.agents[agent]) throw new Error('Different client version.');
  const header = { agent, version, planSha256: frozen.planSha256 };
  await mkdir(local, { recursive: true });
  await writeFile(destination, JSON.stringify(header) + '\n', { flag: 'wx', mode: 0o600 });
  const cwd = await mkdtemp(join(tmpdir(), 'ape-mixed-'));
  try {
    const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'LANG'];
    const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
    Object.assign(env, { HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') });
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', '--template='], { cwd, env });
    await writeFile(join(cwd, 'AGENTS.md'), frozen.guide);
    await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
    await withLocalServer(async endpoint => {
      if (!isDeepStrictEqual(await provider(endpoint), frozen.plan.runtime)) throw new Error('Different local model.');
      await waitForCold(endpoint);
      let tools;
      for (const [index, { id, repeat, request }] of frozen.schedule.entries()) {
        const result = await answer({ agent, cwd, request, endpoint, slot });
        const row = { id, repeat, ...result, delivery: deliver(request, result.answer) };
        await appendFile(destination, JSON.stringify(row) + '\n');
        tools ??= row.call.tools;
        check(frozen, agent, index, row, tools);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
        const { models } = await state.json();
        if (!state.ok || models?.length !== 1 || models[0].context_length !== codexContext ||
            models[0].digest !== frozen.plan.runtime.digest) throw new Error('Unexpected server state.');
        console.log(agent, index + 1, '/', frozen.schedule.length, result.input, result.cacheRead, result.output);
      }
      await appendFile(destination, JSON.stringify({ complete: frozen.planSha256 }) + '\n');
    }, { context: codexContext, warm: true });
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

async function main() {
  const [agent, arm] = process.argv.slice(2);
  if (!((agent === 'claude' && arm === 'baseline') || (agent === 'codex' && arm === 'optimized'))) {
    throw new Error('Expected claude baseline or codex optimized.');
  }
  const study = await protocol();
  await collect(pending(study, arm), agent, { destination: join(local, 'record-' + agent + '-' + arm + '.jsonl') });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
