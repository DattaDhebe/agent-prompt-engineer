import { sha256 } from '../../run.mjs';
import { adaptCodex } from '../../../profiles/ollama.mjs';
import { guidance, names, rule, project } from './client.mjs';
import { bridge } from './bridge.mjs';
import { meter } from './meter.mjs';

const prefix = 'mcp__repo__';
const namespace = 'mcp__repo';
const allowed = name => names.some(n => name === prefix + n);
function flat(item) {
  if (item.type === 'function_call') {
    if (item.namespace !== namespace || !names.includes(item.name)) throw new Error('Unexpected tool selection.');
    const { namespace: server, ...rest } = item;
    return { ...rest, name: prefix + item.name };
  }
  if (item.type === 'function_call_output' && Array.isArray(item.output)) {
    if (item.output.some(v => v.type !== 'input_text' || typeof v.text !== 'string')) throw new Error('Non-text tool result.');
    return { ...item, output: item.output.map(v => v.text).join('\n') };
  }
  if (item.role === 'developer' || item.role === 'system') throw new Error('Unexpected late developer content.');
  return item;
}

// Ollama's Responses adapter expects flat function names and string tool
// results. Only trusted initial developer messages enter the system field.
// Do not pass unrelated tools from the native client to the model.
export function prepare(agent, arm, request, packet, index) {
  const codex = agent === 'codex';
  const messages = codex ? packet.input : packet.messages;
  const source = JSON.stringify([packet.instructions, packet.system, messages]);
  const count = value => source.split(JSON.stringify(value).slice(1, -1)).length - 1;
  if (!messages?.length || count(guidance) !== 1 || count(rule) !== Number(arm === 'optimized') ||
      !count(request) || (!index && count(request) !== 1) || packet.previous_response_id) {
    throw new Error('Unexpected project guidance or user request.');
  }
  if (!index && (messages.some(m => m.role === 'assistant') ||
      messages.findLast(m => m.role === 'user')?.content.at(-1)?.text !== request)) {
    throw new Error('Expected a fresh session with unchanged user text.');
  }
  let tools, body;
  if (codex) {
    const repo = packet.tools.filter(t => t.type === 'namespace' && t.name === namespace);
    if (repo.length !== 1) throw new Error('Missing workspace tool namespace.');
    tools = repo[0].tools.map(t => ({ ...t, name: prefix + t.name }));
    const boundary = messages.findIndex(m => !['developer', 'user'].includes(m.role));
    const start = boundary < 0 ? messages.length : boundary;
    if ((start === messages.length) !== (index === 0)) throw new Error('Unexpected Codex continuation.');
    const adapted = adaptCodex({ ...packet, input: messages.slice(0, start) }).packet;
    body = { ...adapted, tools, input: [...adapted.input, ...messages.slice(start).map(flat)], max_output_tokens: 768 };
  } else {
    tools = packet.tools;
    body = { ...packet, max_tokens: 768 };
  }
  if (tools.length !== names.length || new Set(tools.map(t => t.name)).size !== names.length ||
      !tools.every(t => allowed(t.name))) throw new Error('Unexpected tool inventory.');
  const hash = sha256(JSON.stringify([tools, body.reasoning, body.thinking, body.output_config, body.parallel_tool_calls]));
  return { body, hash };
}

// Only adapt structural tool-call fields. Never rewrite generated text,
// argument strings or token counters. Reject undeclared native calls.
export function codexEvents(text) {
  const restore = item => {
    if (item?.type !== 'function_call') return;
    if (!allowed(item.name)) throw new Error('Model selected an unavailable tool.');
    item.name = item.name.slice(prefix.length);
    item.namespace = namespace;
  };
  return text.replace(/^data:[ \t]*(\{[^\r\n]*\})/gm, (_, raw) => {
    let event;
    try { event = JSON.parse(raw); } catch { throw new Error('Invalid event JSON.'); }
    restore(event.item);
    for (const item of event.response?.output ?? []) restore(item);
    return 'data: ' + JSON.stringify(event);
  });
}

export function reconcile(agent, usage, calls) {
  const reads = agent === 'codex' ? usage?.cached_input_tokens : usage?.cache_read_input_tokens;
  const input = usage?.input_tokens - (agent === 'codex' ? reads : 0);
  const values = { input, cacheRead: reads, cacheWrite: usage?.cache_creation_input_tokens ?? 0, output: usage?.output_tokens };
  for (const [key, n] of Object.entries(values)) {
    if (n !== calls.reduce((sum, call) => sum + call[key], 0)) throw new Error('Inconsistent client ' + key + ' total.');
  }
}

function parse(agent, cli, calls) {
  const failed = status => ({ status, answer: '' });
  if (cli.capped) return failed('limit');
  let r, events;
  try {
    if (agent === 'claude') r = JSON.parse(cli.stdout);
    else events = cli.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
  } catch { return failed('exit'); }
  if (agent === 'claude') {
    if (r.usage) reconcile(agent, r.usage, calls);
    if (r.subtype === 'error_max_turns') return failed('limit');
    if (cli.ok && r.usage && r.type === 'result' && r.subtype === 'success' &&
        !r.is_error && typeof r.result === 'string') return { status: 'complete', answer: r.result };
  } else if (cli.ok) {
    const last = events.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message').at(-1);
    if (events.at(-1)?.type === 'turn.completed' && typeof last?.item.text === 'string') {
      reconcile(agent, events.at(-1).usage, calls);
      return { status: 'complete', answer: last.item.text };
    }
  }
  return failed('exit');
}

export async function execute({ endpoint, agent, arm, item, plan, onCharge }) {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(endpoint)) throw new Error('Only local inference is supported.');
  const calls = [];
  let refused = false;
  const { tools, final, result } = await project({ item, arm, agent }, run => bridge({
    agent, model: plan.runtime.model, limit: plan.limit, run,
  }, async ({ packet, index, path, res, reject }) => {
    if (refused) return reject();
    const { body, hash } = prepare(agent, arm, item.request, packet, index);
    if (hash !== plan.toolHashes[agent]) throw new Error('Client tools or reasoning settings changed.');
    const response = await fetch(endpoint + path, { method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(240000) });
    if (!response.ok) throw new Error('Local model returned HTTP ' + response.status + '. Charge unknown.');
    const counter = meter(agent, { ollama: true });
    const parts = [];
    for await (const part of response.body) {
      counter.push(part);
      parts.push(part);
    }
    const usage = counter.finish();
    calls.push(usage);
    await onCharge(usage);
    if (usage.input + usage.cacheRead + usage.cacheWrite + usage.output >= plan.context) {
      throw new Error('Reached context ceiling.');
    }
    const bytes = Buffer.concat(parts);
    let output;
    try { output = agent === 'codex' ? codexEvents(bytes.toString('utf8')) : bytes; }
    catch {
      refused = true;
      return reject();
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(output);
  }));
  if (!calls.length) throw new Error('Missing inference charge.');
  const outcome = parse(agent, result, calls);
  const answer = item.file ? (tools.some(t => t.tool === 'write_file' && t.ok) ? final : '') : outcome.answer;
  return { id: item.id, answer, status: refused ? 'exit' : outcome.status, tools, calls };
}
