import { prepare as standard, outputLimit } from '../steady/transport.mjs';
export { outputLimit };
import { codexEvents, reconcile } from '../workspace/transport.mjs';
import { bridge } from '../workspace/bridge.mjs';
import { meter } from '../workspace/meter.mjs';
import { project } from './client.mjs';
import { classifyFailure } from '../checked/diagnose.mjs';
import { prefix, taskAdvice } from '../../../profiles/task-hook.mjs';

// Local Qwen needs Codex developer instructions in the trusted prefix.
// Move only the fixed, byte-matched hook message emitted after the user.
// Never move user or project bytes, fabricate a cue or permit a second one.
function ordered(packet, advice) {
  if (!advice) return packet;
  const first = packet.input.findIndex(t => t.role === 'user');
  const index = packet.input.findIndex((t, i) => i > first && t.role === 'developer');
  const item = packet.input[index];
  const part = item?.content?.[0];
  if (first < 1 || index < 0 || item?.type !== 'message' || item.content?.length !== 1 ||
      packet.input[index - 1].role !== 'user' || part?.type !== 'input_text' || part.text !== advice.text ||
      Object.keys(part).some(k => !['type', 'text'].includes(k)) ||
      Object.keys(item).some(k => !['role', 'type', 'content', 'id'].includes(k))) {
    throw new Error('Unexpected late Codex message.');
  }
  const input = packet.input.slice();
  input.splice(index, 1);
  input.splice(first, 0, item);
  return { ...packet, input };
}

// Validate what the client sent. Never insert a missing reminder on its behalf.
export function prepare(agent, arm, request, packet, index) {
  if (!['baseline', 'optimized'].includes(arm)) throw new Error('Unexpected setup.');
  const advice = arm === 'optimized' ? taskAdvice(request) : null;
  const adapted = agent === 'codex' ? ordered(packet, advice) : packet;
  const result = standard(agent, 'baseline', request, adapted, index);
  for (const body of [packet, result.body]) {
    const context = JSON.stringify([body.instructions, body.system, body.input, body.messages]);
    const count = s => context.split(s).length - 1;
    if (count(prefix) !== Number(!!advice) || (advice && count(advice.text) !== 1)) {
      throw new Error('Unexpected native hook activation on call ' + (index + 1) + '.');
    }
  }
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

export async function execute({ open, endpoint, agent, arm, item, plan, onCharge }) {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(endpoint)) throw new Error('Only local inference is supported.');
  const calls = [];
  let refused = false, problem;
  const { tools, final, result } = await project(open, { item, arm, agent }, run => bridge({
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
