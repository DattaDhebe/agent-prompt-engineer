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
  const deadline = performance.now() + 30_000;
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

export async function waitForCold(endpoint) {
  await poll(endpoint + '/api/ps', ({ models }) => Array.isArray(models) && models.length === 0);
}

export function withColdServer(work, context = 4096) {
  return withLocalServer(work, { context, warm: false });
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
