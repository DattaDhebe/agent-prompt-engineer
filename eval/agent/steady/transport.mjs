import { prepare as original } from '../workspace/transport.mjs';
import { codexEvents, reconcile } from '../workspace/transport.mjs';
import { bridge } from '../workspace/bridge.mjs';
import { meter } from '../workspace/meter.mjs';
import { project } from './client.mjs';
import { classifyFailure } from '../checked/diagnose.mjs';
import { steadyRole } from '../../../profiles/steady.mjs';

export const outputLimit = 2048;
export function prepare(agent, arm, request, packet, index) {
  if (!['baseline', 'optimized'].includes(arm)) throw new Error('Unexpected setup.');
  const choice = arm === 'optimized' ? steadyRole(request) : null;
  const result = original(agent, 'baseline', request, packet, index);
  const { body } = result;
  const system = agent === 'codex' ? body.instructions : body.system;
  const count = (field, value) => JSON.stringify(field ?? '').split(JSON.stringify(value).slice(1, -1)).length - 1;
  const marker = 'You are a local coding assistant. Respect project rules, permissions and user constraints.';
  if (count(body, marker) !== Number(!!choice) ||
      (choice && (count(system, choice.role) !== 1 || count(body, choice.role) !== 1))) {
    throw new Error('Unexpected guide in a native request.');
  }
  // Keep the same ceiling for all arms and both clients. A partial tool
  // argument stream can terminate without an authoritative usage event.
  result.body[agent === 'codex' ? 'max_output_tokens' : 'max_tokens'] = outputLimit;
  if (body.temperature !== undefined && body.temperature !== 0) throw new Error('Unexpected temperature.');
  body.temperature = 0;
  return result;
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
  let refused = false, problem;
  const { tools, final, result } = await project({ item, arm, agent }, run => bridge({
    agent, model: plan.runtime.model, limit: plan.limit, run,
  }, async ({ packet, index, path, res, reject }) => {
    if (refused) return reject();
    const { body, hash } = prepare(agent, arm, item.request, packet, index);
    if (hash !== plan.toolHashes[agent]) throw new Error('Client tools or reasoning settings changed.');
    const counter = meter(agent, { ollama: true });
    const parts = [];
    const signal = AbortSignal.timeout(240000);
    try {
      const response = await fetch(endpoint + path, { method: 'POST', body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' }, redirect: 'error', signal });
      if (!response.ok) throw new Error('Local model returned HTTP ' + response.status + '. Charge unknown.');
      for await (const part of response.body) {
        counter.push(part);
        parts.push(part);
      }
    } catch (error) {
      if (!signal.aborted || signal.reason?.name !== 'TimeoutError') throw error;
      problem = 'no-final';
      refused = true;
      return reject();
    }
    let usage;
    try {
      usage = counter.finish();
    } catch {
      // Never send malformed provider output to the client or allow a retry
      // on a call whose price is unknown. Keep prior measured charges.
      problem = classifyFailure(Buffer.concat(parts));
      refused = true;
      return reject();
    }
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
  if (problem) return { id: item.id, status: 'unmetered', calls, problem };
  if (!calls.length) throw new Error('Missing inference charge.');
  const outcome = parse(agent, result, calls);
  const answer = item.file ? (tools.some(t => t.tool === 'write_file' && t.ok) ? final : '') : outcome.answer;
  return { id: item.id, answer, status: refused ? 'exit' : outcome.status, tools, calls };
}
