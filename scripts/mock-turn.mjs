// Inspect request assembly in an isolated synthetic project only.
// No prompt, header or path is logged, forwarded or persisted by the observer.
import { createServer } from 'node:http';
import { once } from 'node:events';

export async function withoutInference({ model, digest, ollama }, work) {
  const server = createServer((req, res) => {
    req.resume();
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: model, digest }] }));
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: ollama }));
    if (req.url === '/api/show') return res.end('{}');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: model }] }));
    res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"No inference in setup check"}}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await work('http://127.0.0.1:' + server.address().port);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

export async function capture(send, turn) {
  let observed;
  const enabled = ({ packet, source }) => {
    if (observed) throw new Error('Unexpected turn.');
    observed = { packet, source };
    return [];
  };
  try {
    await send({ ...turn, enabled });
    throw new Error('Expected the mock provider to reject inference.');
  } catch (error) {
    if (!observed || !error.message.startsWith(turn.agent + ' failed (')) throw error;
  }
  return observed;
}
