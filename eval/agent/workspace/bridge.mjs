import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

export async function bridge({ agent, model, run, limit }, handle) {
  const prefix = '/' + randomUUID();
  let issue, count = 0, capped = false;
  const pending = new Set();
  const reject = res => {
    if (res.headersSent) return res.end();
    const code = agent === 'codex' ? 400 : 403;
    const type = agent === 'codex' ? 'invalid_request_error' : 'permission_error';
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type, message: 'End of local trial.' } }));
  };
  async function receive(req, res) {
    if (req.headers.origin || !req.url.startsWith(prefix + '/')) return res.writeHead(404).end();
    const path = req.url.slice(prefix.length).split('?')[0];
    if (path === '/api/tags') return res.end(JSON.stringify({ models: [{ name: model }] }));
    if (path === '/api/version') return res.end('{"version":"0.40.22"}');
    if (path === '/api/show') return res.end('{}');
    if (path === '/v1/models') return res.end(JSON.stringify({ data: [{ id: model }] }));
    if (req.method !== 'POST' || path !== (agent === 'codex' ? '/v1/responses' : '/v1/messages')) {
      return res.writeHead(404).end();
    }
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) {
      body += chunk;
      if (body.length > 4 * 1024 * 1024) throw new Error('Oversize request.');
    }
    if (issue) return reject(res);
    if (count >= limit) {
      capped = true;
      return reject(res);
    }
    let packet;
    try { packet = JSON.parse(body); } catch { throw new Error('Unexpected client packet.'); }
    if (packet.model !== model || packet.stream !== true) throw new Error('Unexpected client settings.');
    await handle({ packet, path, index: count++, res, reject: () => reject(res) });
  }
  const server = createServer((req, res) => {
    const task = receive(req, res).catch(error => { issue ??= error; reject(res); });
    pending.add(task);
    task.finally(() => pending.delete(task));
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const cli = await run('http://127.0.0.1:' + server.address().port + prefix, model, limit);
    await Promise.all([...pending]);
    if (issue) throw issue;
    if (!count) throw new Error(agent + ' never reached the local provider.');
    return { ...cli, count, capped };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
