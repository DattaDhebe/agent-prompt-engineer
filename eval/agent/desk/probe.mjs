import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual as same } from 'node:util';
import { pathToFileURL } from 'node:url';
import { protocol } from './run.mjs';
import { project } from './client.mjs';
import { prepare } from './transport.mjs';
import { codexEvents } from '../workspace/transport.mjs';
import { bridge } from '../workspace/bridge.mjs';
import { meter } from '../workspace/meter.mjs';
import { executable } from '../runtime.mjs';
import { localModel } from '../route/native.mjs';
import { withLocalServer, waitForCold } from '../context/cold.mjs';
import { classifyFailure } from '../checked/diagnose.mjs';
import { published } from './evidence.mjs';
import { limits } from './bounds.mjs';

// Development reproduction only. Never substitute a replay for a missing
// charge. No file contents, response text, identifiers or error detail leave
// the local bridge. The 128-token stress test applies only on call three.
export function allowance(mode, index) {
  if (mode === 'original') return 768;
  if (mode === 'higher') return 2048;
  if (mode === 'stress') return index < 2 ? 768 : index === 2 ? 128 : null;
  throw new Error('Choose original, stress or higher.');
}

async function probe(agent, mode, plan, item) {
  const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (version !== plan.agents[agent]) throw new Error('Unexpected client.');
  await withLocalServer(async endpoint => {
    if (!same(await localModel(plan.runtime.model, endpoint), plan.runtime)) throw new Error('Wrong runtime.');
    await waitForCold(endpoint);
    let stopped = false;
    const arm = 'optimized';
    const { tools } = await project({ agent, item, arm }, run => bridge({
      agent, model: plan.runtime.model, limit: plan.limit, run,
    }, async ({ packet, index, path, res, reject }) => {
      const cap = allowance(mode, index);
      if (stopped || cap === null) return reject();
      const { body, hash } = prepare(agent, arm, item.request, packet, index);
      if (hash !== plan.toolHashes[agent]) throw new Error('Unexpected tool or reasoning settings.');
      body[agent === 'codex' ? 'max_output_tokens' : 'max_tokens'] = cap;
      const response = await fetch(endpoint + path, { method: 'POST', body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(240000) });
      if (!response.ok) throw new Error('Local inference failed. Usage unknown.');
      const parts = [];
      const counter = meter(agent, { ollama: true });
      for await (const part of response.body) {
        counter.push(part);
        parts.push(part);
      }
      const bytes = Buffer.concat(parts);
      let usage;
      try { usage = counter.finish(); }
      catch {
        stopped = true;
        console.log(agent, index + 1, 'unknown charge', response.status, classifyFailure(bytes));
        return reject();
      }
      console.log(agent, index + 1, 'cap', cap, usage);
      let output;
      try { output = agent === 'codex' ? codexEvents(bytes.toString('utf8')) : bytes; }
      catch {
        stopped = true;
        return reject();
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(output);
    }));
    console.log(agent, tools.length, 'tool actions');
  }, { context: plan.context, warm: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  if (mode === 'bounds') {
    const ceilings = limits(await published());
    for (const [price, agents] of Object.entries(ceilings)) {
      for (const [agent, results] of Object.entries(agents)) console.log(price, agent, results.code);
    }
  } else {
    allowance(mode, 0);
    const { items, plan } = await protocol();
    const item = items.find(t => t.id === 'desk-code-06');
    for (const agent of ['codex', 'claude']) await probe(agent, mode, plan, item);
  }
}
