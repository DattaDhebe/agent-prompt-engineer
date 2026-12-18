import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { localModel } from '../route/native.mjs';
import { withLocalServer, waitForCold } from '../context/cold.mjs';
import { protocol } from '../workspace/run.mjs';
import { execute } from '../workspace/transport.mjs';
import { withLocator, locate } from './locator.mjs';

export const read = file => readText(new URL(file, import.meta.url));
export const log = join(local, 'locator-development.jsonl');

export async function development() {
  const { plan, planSha256, items: previous } = await protocol();
  const items = JSON.parse(await read('development.json'));
  const blocks = [];
  for (const agent of ['codex', 'claude']) {
    for (const arm of agent === 'codex' ? ['baseline', 'optimized'] : ['optimized', 'baseline']) {
      blocks.push({ agent, arm, repeat: 1, schedule: items.map(({ id, request }) => ({ id, request })) });
    }
  }
  if (items.length !== 4 || items.some((t, i) => t.workload !== plan.workloads[i] ||
      previous.some(u => u.request === t.request) || locate(t.request, Object.keys(t.files)) !== t.source)) {
    throw new Error('Expected four independent, unambiguous development fixtures.');
  }
  const inputs = await Promise.all(['development.json', 'probe.mjs', 'locator.mjs'].map(async path => sha256(await read(path))));
  return { items, blocks, plan: { ...plan, repeats: 1 }, planSha256: sha256(JSON.stringify([planSha256, ...inputs])) };
}

// The historical client and meter remain byte-for-byte unchanged. Both sides
// run actual setup. This local adapter receives only the prepared fixture
// packet, never raw authentication headers, personal files or review data.
async function probe(endpoint, plan, agent, arm, item, onCharge) {
  const path = agent === 'codex' ? '/v1/responses' : '/v1/messages';
  const files = Object.keys(item.files);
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
      const candidate = withLocator(agent, packet, item.request, files);
      if (candidate === packet) throw new Error();
      forwarded++;
      const response = await fetch(endpoint + path, { method: 'POST',
        body: arm === 'optimized' ? JSON.stringify(candidate) : raw,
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
    const row = await execute({ agent, arm: 'optimized', item, plan, onCharge,
      endpoint: 'http://127.0.0.1:' + server.address().port });
    if (forwarded !== row.calls.length) throw new Error('Unexpected inference count.');
    return row;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function collect(study) {
  const { plan, planSha256, blocks, items } = study;
  await mkdir(local, { recursive: true });
  const line = row => JSON.stringify(row) + '\n';
  await writeFile(log, line({ planSha256 }), { mode: 0o600, flag: 'wx' });
  const append = row => appendFile(log, line(row));
  for (const { agent, arm } of blocks) {
    const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
    if (plan.agents[agent] !== actual) throw new Error('Unexpected client version.');
    await withLocalServer(async endpoint => {
      if (!same(await localModel(plan.runtime.model, endpoint), plan.runtime)) throw new Error('Unexpected runtime.');
      await waitForCold(endpoint);
      await append({ agent, arm });
      for (const item of items) {
        await append({ start: item.id });
        const { calls, ...row } = await probe(endpoint, plan, agent, arm, item, charge => append({ charge }));
        await append(row);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(10000) });
        const models = (await state.json()).models;
        if (!state.ok || models?.length !== 1 || models[0].digest !== plan.runtime.digest ||
            models[0].context_length !== plan.context) throw new Error('Model or context changed.');
        console.log(agent, arm, item.id, row.status, 'actions', row.tools.length, 'calls', calls.length);
      }
    }, { context: plan.context, warm: true });
  }
  await append({ complete: planSha256 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await development();
  if (process.argv[2] === 'collect') await collect(study);
  else if (process.argv[2] === 'audit') console.log(study.planSha256, study.items.length, 'development examples only.');
  else throw new Error('Choose audit or collect.');
}
