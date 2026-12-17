import { once } from 'node:events';
import { createServer } from 'node:http';

const routes = new Set(['GET /api/tags', 'GET /api/version', 'POST /api/show',
  'GET /v1/models', 'POST /v1/responses']);

function counters(usage) {
  const input = usage?.input_tokens;
  const output = usage?.output_tokens;
  const cacheRead = usage?.input_tokens_details?.cached_tokens;
  const cacheWrite = usage?.cache_creation_input_tokens ?? usage?.cache_write_input_tokens ?? 0;
  if (![input, output, cacheRead, cacheWrite, input + output].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !input || !output || cacheRead > input ||
      (usage.total_tokens !== undefined && usage.total_tokens !== input + output) ||
      (usage.cached_input_tokens !== undefined && usage.cached_input_tokens !== cacheRead) ||
      (usage.cache_creation_input_tokens !== undefined && usage.cache_creation_input_tokens !== cacheWrite) ||
      (usage.cache_write_input_tokens !== undefined && usage.cache_write_input_tokens !== cacheWrite)) return null;
  return { input: input - cacheRead, output, cacheRead, cacheWrite, extraCost: 0 };
}

// Observe one SSE event at a time. Parsing failures disable measurement only.
function observer() {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '', valid = true, result = null, id, done = false;
  function event(frame) {
    let name;
    const fields = [];
    for (const line of frame.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:') && !name) name = line.slice(6).trim();
      else if (line.startsWith('data:')) fields.push(line.slice(5).trimStart());
      else if (!/^(id|retry):/.test(line)) return false;
    }
    if (!fields.length) return !name;
    if (done) return false;
    const data = fields.join('\n');
    if (data === '[DONE]' && !name && result) {
      done = true;
      return true;
    }
    if (result) return false;
    const { type, response, error } = JSON.parse(data);
    if ((name && name !== type) || !type?.startsWith('response.') || error || response?.error ||
        ['response.failed', 'response.incomplete', 'response.cancelled', 'response.error'].includes(type)) return false;
    if (response?.id !== undefined) {
      id ??= response.id;
      if (typeof id !== 'string' || response.id !== id) return false;
    }
    if (type !== 'response.completed') return response?.usage == null &&
      (response?.status === undefined || ['queued', 'in_progress'].includes(response.status));
    if (response?.status !== undefined && response.status !== 'completed') return false;
    result = counters(response?.usage);
    return !!result;
  }
  return {
    write(chunk) {
      if (!valid) return;
      try {
        const frames = (pending + decoder.decode(chunk, { stream: true })).split(/\r?\n\r?\n/);
        pending = frames.pop();
        valid = pending.length <= 2 ** 20 && frames.every(frame => frame.length <= 2 ** 20 && event(frame));
      } catch {
        valid = false;
      }
    },
    read() {
      return valid && !(pending + decoder.decode()).trim() ? result : null;
    },
  };
}

async function relay(req, res, endpoint, signal, observe) {
  try {
    const parts = [];
    let bytes = 0;
    for await (const part of req) {
      if ((bytes += part.length) > 4 * 1024 * 1024) throw new Error();
      parts.push(part);
    }
    const upstream = await fetch(endpoint + req.url, { method: req.method, redirect: 'error',
      headers: { 'content-type': 'application/json' }, body: bytes ? Buffer.concat(parts) : undefined,
      signal: AbortSignal.any([signal, AbortSignal.timeout(300_000)]) });
    const type = upstream.headers.get('content-type') || 'application/json';
    const stream = observe && upstream.status === 200 && /^text\/event-stream(?:;|$)/i.test(type) ? observer() : null;
    res.writeHead(upstream.status, { 'content-type': type });
    // Keep draining Ollama if Codex exits before the final usage event.
    const disconnect = new AbortController();
    res.on('close', () => disconnect.abort());
    for await (const chunk of upstream.body) {
      stream?.write(chunk);
      if (!res.destroyed && !res.write(chunk)) {
        await once(res, 'drain', { signal: disconnect.signal }).catch(() => {});
      }
    }
    res.end();
    return stream?.read() ?? null;
  } catch {
    if (res.headersSent) res.destroy();
    else res.writeHead(502).end();
    return null;
  }
}

export async function withMeter(endpoint, fn) {
  if (typeof endpoint !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(endpoint) ||
      Number(endpoint.split(':').at(-1)) > 65535) throw new Error('Expected a local Ollama endpoint.');
  const stop = new AbortController();
  let turn = {};
  const meter = {
    reset() { turn = {}; },
    async read() {
      const current = turn;
      const usage = await current.pending;
      return current === turn && !current.duplicate ? usage ?? null : null;
    },
  };
  const server = createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:' + server.address().port || req.headers.origin !== undefined ||
        !routes.has(req.method + ' ' + req.url)) return res.writeHead(404).end();
    if (req.url !== '/v1/responses') return void relay(req, res, endpoint, stop.signal, false);
    if (turn.pending) {
      turn.duplicate = true;
      return res.writeHead(409).end();
    }
    turn.pending = relay(req, res, endpoint, stop.signal, true);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await fn('http://127.0.0.1:' + server.address().port, meter);
  } finally {
    stop.abort();
    server.close();
    server.closeAllConnections();
  }
}
