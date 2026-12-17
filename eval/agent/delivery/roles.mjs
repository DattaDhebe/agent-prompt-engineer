import { pathToFileURL } from 'node:url';
import { provider } from '../../../local.mjs';

const endpoint = 'http://127.0.0.1:11434';

// Only generated markers, never a real agent packet, project file or request.
// Test both the actual Responses/Messages adapter and the local model template.
export function probe(model, agent, selected) {
  const codex = agent === 'codex';
  const part = text => ({ type: codex ? 'input_text' : 'text', text });
  const marker = slot => 'X ' + (slot === selected ? ' violet valley on a river.'.repeat(32) : '');
  const content = ['first', 'second', 'last'].map(slot => part(marker(slot)));
  const user = { role: 'user', content: [...content, part(' Reply only OK.')] };
  return codex
    ? { model, instructions: marker('top'),
      input: [{ role: 'developer', content: [part(marker('developer'))] }, user], max_output_tokens: 2 }
    : { model, system: [part(marker('top'))],
      messages: [user, { role: 'system', content: [part(marker('system'))] }], max_tokens: 2 };
}

async function post(path, payload) {
  const result = await fetch(endpoint + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120000), redirect: 'error',
  });
  if (!result.ok) throw new Error('Local role check failed, HTTP ' + result.status);
  return result.json();
}

export function totalInput(agent, usage) {
  const values = [usage?.input_tokens];
  if (agent === 'claude') values.push(usage?.cache_read_input_tokens ?? 0, usage?.cache_creation_input_tokens ?? 0);
  if (values.some(n => !Number.isSafeInteger(n) || n < 0)) throw new Error('Missing local input counts.');
  return values.reduce((a, b) => a + b);
}

async function main() {
  const runtime = await provider(endpoint);
  const { model } = runtime;
  const results = {};
  for (const agent of ['codex', 'claude']) {
    const codex = agent === 'codex';
    const path = codex ? '/v1/responses' : '/v1/messages';
    const counts = results[agent] = {};
    for (const slot of ['control', 'top', 'first', 'second', 'last', codex ? 'developer' : 'system']) {
      const { usage } = await post(path, probe(model, agent, slot));
      counts[slot] = totalInput(agent, usage);
    }
  }
  const messages = ['system', 'developer', 'user', 'system'].map((role, i) => ({ role, content: 'CHECK_' + i }));
  const response = await post('/api/chat', {
    model, messages, stream: false, _debug_render_only: true, options: { num_predict: 1 },
  });
  const rendered = response._debug_info?.rendered_template;
  const present = typeof rendered === 'string' ? messages.map(m => rendered.includes(m.content)) : null;
  console.log(JSON.stringify({ runtime, results, present }, null, 2));
  if (results.codex.developer === results.codex.control || present?.[1] === false) {
    console.error('The original local developer channel appears to drop text. Check the adapter before relying on it.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
