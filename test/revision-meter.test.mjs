import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { withMeter } from '../eval/agent/revision/meter.mjs';

const usage = { input_tokens: 15, output_tokens: 3, total_tokens: 18, input_tokens_details: { cached_tokens: 5 } };
const expected = { input: 10, output: 3, cacheRead: 5, cacheWrite: 0, extraCost: 0 };
const event = (type, response) => 'event: ' + type + '\r\ndata: ' + JSON.stringify({ type, response }) + '\r\n\r\n';
const completed = event('response.completed', { id: 'a', status: 'completed', usage });
const post = url => fetch(url + '/v1/responses', { method: 'POST', body: '{"stream":true}',
  headers: { authorization: 'private', cookie: 'private' } });

async function mock(reply, fn) {
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    reply(req, res);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await withMeter('http://127.0.0.1:' + server.address().port, fn);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

test('meter passes bytes unchanged across chunk boundaries and excludes cached tokens once', async () => {
  const bytes = Buffer.from(': hello\n\ndata: {"type":"response.output_text.delta","delta":"☃"}\n\n' +
    completed + 'data: [DONE]\n\n');
  let body = '', headers;
  await mock((req, res) => {
    headers = req.headers;
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      res.write(bytes.subarray(0, bytes.indexOf('☃') + 1));
      setImmediate(() => {
        res.write(bytes.subarray(bytes.indexOf('☃') + 1, -16));
        setImmediate(() => res.end(bytes.subarray(-16)));
      });
    });
  }, async (url, meter) => {
    meter.reset();
    assert.equal(await meter.read(), null);
    assert.deepEqual(Buffer.from(await (await post(url)).arrayBuffer()), bytes);
    assert.equal(body, '{"stream":true}');
    assert.equal(headers.authorization, undefined);
    assert.equal(headers.cookie, undefined);
    assert.deepEqual(await meter.read(), expected);
    assert.equal((await post(url)).status, 409);
    assert.equal(await meter.read(), null);
    meter.reset();
    assert.equal(await meter.read(), null);
  });
});

test('meter awaits upstream completion after a client disconnects', async () => {
  let finish;
  await mock((req, res) => {
    res.write(event('response.created', { id: 'a', status: 'in_progress' }));
    finish = () => res.end(completed);
  }, async (url, meter) => {
    meter.reset();
    const response = await post(url);
    await response.body.cancel();
    const measured = meter.read();
    setImmediate(finish);
    assert.deepEqual(await measured, expected);
  });
});

test('meter declines malformed, conflicting, incomplete and ambiguous usage without changing delivery', async () => {
  let text;
  await mock((req, res) => res.end(text), async (url, meter) => {
    for (text of [
      'data: broken\n\n' + completed, completed + completed, completed.trimEnd(), completed + 'data: {',
      event('response.failed') + completed, completed + event('response.incomplete'),
      event('response.created', { status: 'failed' }) + completed,
      event('response.created', { id: 'b' }) + completed, event('response.completed', { status: 'failed', usage }),
      ...[{ input_tokens_details: undefined }, { input_tokens_details: { cached_tokens: 16 } },
        { output_tokens: 0 }, { total_tokens: 0 }, { cached_input_tokens: 3 }, { cache_write_input_tokens: -1 }]
        .map(fields => event('response.completed', { usage: { ...usage, ...fields } })),
    ]) {
      meter.reset();
      assert.equal(await (await post(url)).text(), text);
      assert.equal(await meter.read(), null);
    }
    meter.reset();
    text = completed;
    await (await post(url)).text();
    assert.deepEqual(await meter.read(), expected);
  });
});

test('meter passes oversized frames through but never counts them', async () => {
  const body = event('response.output_text.delta', { text: 'x'.repeat(2 ** 20) }) + completed;
  await mock((req, res) => res.end(body), async (url, meter) => {
    meter.reset();
    assert.equal((await (await post(url)).text()).length, body.length);
    assert.equal(await meter.read(), null);
  });
});

test('meter rejects off-host targets, browser origins, unexpected routes and redirects', async () => {
  for (const endpoint of ['http://localhost:11434', 'https://127.0.0.1:123', 'http://127.0.0.1:123@host',
    'http://127.0.0.1:65536', 'http://127.0.0.1:123/path']) {
    await assert.rejects(withMeter(endpoint, assert.fail), /local Ollama/);
  }
  const seen = [];
  await mock((req, res) => {
    seen.push(req.url);
    if (req.url === '/api/tags') return res.writeHead(302, { location: '/api/version' }).end();
    res.end('{}');
  }, async (url, meter) => {
    assert.equal((await fetch(url + '/api/tags')).status, 502);
    assert.equal((await fetch(url + '/api/version')).status, 200);
    assert.equal((await fetch(url + '/v1/responses')).status, 404);
    assert.equal((await fetch(url + '/api/ps')).status, 404);
    assert.equal((await fetch(url + '/api/show', { method: 'POST', headers: { origin: 'null' } })).status, 404);
    assert.deepEqual(seen, ['/api/tags', '/api/version']);
    assert.equal(await meter.read(), null);
  });
});
