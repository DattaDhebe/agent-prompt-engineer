import { prepare as original, outputLimit } from '../checked/transport.mjs';
import { withLinked } from '../../../profiles/linked-file.mjs';
import { codexEvents, reconcile } from '../workspace/transport.mjs';
import { bridge } from '../workspace/bridge.mjs';
import { meter } from '../workspace/meter.mjs';
import { project } from './client.mjs';
import { classifyFailure } from '../checked/diagnose.mjs';

export { outputLimit };
export function prepare(agent, arm, request, packet, index, ref) {
  const { body, hash } = original(agent, arm, request, packet, index);
  const next = withLinked(agent, body, request, ref);
  if (ref && (arm !== 'optimized' || body === next)) throw new Error('Source delivery mismatch.');
  return { body: next, hash };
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
  const { tools, final, result, reference } = await project({ item, arm, agent }, (run, ref) => bridge({
    agent, model: plan.runtime.model, limit: plan.limit, run,
  }, async ({ packet, index, path, res, reject }) => {
    if (refused) return reject();
    const { body, hash } = prepare(agent, arm, item.request, packet, index, ref);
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
  return { id: item.id, answer, reference, status: refused ? 'exit' : outcome.status, tools, calls };
}
