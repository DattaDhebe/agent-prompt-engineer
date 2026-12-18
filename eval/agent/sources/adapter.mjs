import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execute as native, prepare } from '../workspace/transport.mjs';
import { project } from '../workspace/client.mjs';
import { bridge } from '../workspace/bridge.mjs';
import { validInventory } from '../../../profiles/approved-files.mjs';
import { loadSource, selectSource, withSource } from '../../../profiles/source-context.mjs';

// Mirror the synthetic starting files because the original frozen client
// deliberately hides its working directory. The optimizer sees filenames,
// the request and the one selected file. No grader key enters the adapter.
export async function snapshot({ files, request }) {
  const names = Object.keys(files);
  if (!validInventory(names)) throw new Error('Unexpected inventory.');
  const root = await mkdtemp(join(await realpath(tmpdir()), 'ape-sources-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      const file = join(root, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text, { flag: 'wx' });
    }
    const ref = await loadSource(root, request, names);
    const path = selectSource(request, names);
    if ((ref?.path ?? null) !== path || (ref && ref.text !== files[path])) {
      throw new Error('Could not validate the selected synthetic file.');
    }
    return ref;
  } finally {
    await rm(root, { force: true, recursive: true, maxRetries: 3 });
  }
}

export const example = { id: 'development', files: { 'atlas-board.md': 'Ticket number 83071.' },
  request: 'What ticket number is in atlas-board.md? Reply with the number only.' };

export async function checkAttachment(agent, plan) {
  const ref = await snapshot(example);
  if (!ref) throw new Error('Expected an attachment.');
  let seen = 0;
  await project({ item: example, agent, arm: 'baseline' }, run => bridge({
    agent, model: plan.runtime.model, limit: 1, run,
  }, ({ packet, index, reject }) => {
    const { body, hash } = prepare(agent, 'baseline', example.request, packet, index);
    const result = withSource(agent, body, example.request, ref);
    const parts = (result.input ?? result.messages).findLast(m => m.role === 'user').content;
    if (hash !== plan.toolHashes[agent] || result === body ||
        !parts.at(-2)?.text.includes(ref.text) || parts.at(-1)?.text !== example.request) {
      throw new Error('Failed to deliver approved file next to the original request.');
    }
    seen++;
    reject();
  }));
  if (seen !== 1) throw new Error('Missing source check.');
}

// Forward only a metered local study packet. Both arms start with the
// original project conventions and no added APE rule. Keep the same starting
// snapshot in every continuation even when the agent edits a file.
export async function execute({ endpoint, plan, agent, arm, item, onCharge }) {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(endpoint) || !['baseline', 'optimized'].includes(arm)) {
    throw new Error('Expected a local study arm.');
  }
  const ref = arm === 'optimized' ? await snapshot(item) : null;
  const path = agent === 'codex' ? '/v1/responses' : '/v1/messages';
  let forwarded = 0;
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== path || req.headers.origin ||
        req.headers.host !== '127.0.0.1:' + server.address().port ||
        forwarded >= plan.limit) return res.writeHead(404).end();
    try {
      let raw = '';
      for await (const chunk of req.setEncoding('utf8')) {
        raw += chunk;
        if (raw.length > 4 * 1024 * 1024) throw new Error();
      }
      const packet = JSON.parse(raw);
      if (packet.model !== plan.runtime.model) throw new Error();
      const candidate = withSource(agent, packet, item.request, ref);
      if (ref && candidate === packet) throw new Error();
      forwarded++;
      const response = await fetch(endpoint + path, { method: 'POST',
        body: ref ? JSON.stringify(candidate) : raw,
        headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(230000) });
      res.writeHead(response.status, { 'content-type': 'text/event-stream' });
      for await (const chunk of response.body) res.write(chunk);
      res.end();
    } catch {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    }
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const row = await native({ agent, arm: 'baseline', item, plan, onCharge,
      endpoint: 'http://127.0.0.1:' + server.address().port });
    if (forwarded !== row.calls.length) throw new Error('Unexpected inference count.');
    return { ...row, reference: ref ? { path: ref.path, bytes: Buffer.byteLength(ref.text) } : null };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
