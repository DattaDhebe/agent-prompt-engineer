import { isDeepStrictEqual as same } from 'node:util';
import { commonRole, rolePart } from '../common/role.mjs';
import { policy, serve, version } from '../route/client.mjs';
import { send } from '../route/native.mjs';
import { withProject } from '../prefix/probe.mjs';
import { withHomeSlot } from '../../../profiles/home.mjs';
import { adaptCodex, codexContext } from '../../../profiles/ollama.mjs';
import { withoutInference } from '../../../scripts/mock-turn.mjs';
import { withMeter } from './meter.mjs';

export const shortened = b => b.arm === 'compact' || b.arm === 'revised';
export const stable = b => b.agent === 'codex' && shortened(b);

export function prepare(study, block, event) {
  const { agent, arm } = block;
  if (!['small', 'compact', 'revised'].includes(arm)) throw new Error('Unknown setup.');
  const packet = policy(study, { ...block, arm: shortened(block) ? 'compact' : 'small' }, event);
  if (arm !== 'revised') return packet;
  const part = rolePart(agent, packet);
  const suffix = study.revisions[agent]?.suffix;
  if (!suffix || part.text !== commonRole || packet === event.original) throw new Error('No validated role.');
  part.text = commonRole + ' ' + suffix;
  const restored = structuredClone(packet);
  rolePart(agent, restored).text = rolePart(agent, event.original).text;
  if (!same(restored, event.original)) throw new Error('Changed content outside the application role.');
  return packet;
}

const meterFor = (agent, endpoint, fn) => agent === 'codex' ? withMeter(endpoint, fn) : fn(endpoint, null);
const usage = ({ input, cacheRead, cacheWrite, output, extraCost }) => ({ input, cacheRead, cacheWrite, output, extraCost });

export async function runBlock(study, b, cwd, work, mock = false) {
  const { agent, arm } = b;
  const runtime = study.models[arm];
  version(study, agent);
  const server = mock ? fn => withoutInference(runtime, fn) : fn => serve(study, b, fn);
  const home = stable(b) ? withHomeSlot : fn => fn(undefined);
  return server(endpoint => meterFor(agent, endpoint, (url, meter) => home(slot => work(async request => {
    meter?.reset();
    let inspected;
    const inspect = event => {
      const packet = prepare(study, b, event);
      if (inspected || event.request !== request || (event.original !== packet) !== shortened(b)) {
        throw new Error('Unexpected activation.');
      }
      const { toolsHash, developerParts } = study.tools[agent];
      if (agent === 'codex' && adaptCodex(packet).parts !== developerParts) throw new Error('Unknown role layout.');
      inspected = { tools: toolsHash, developerParts, topic: null, guide: study.guide, compact: shortened(b) };
      return packet;
    };
    let row, status = 'client';
    try {
      row = await send({ agent, request, cwd, endpoint: url, model: runtime.model, inspect, slot });
    } catch (error) {
      if (mock && inspected && error.message.startsWith(agent + ' failed (')) return;
      if (!inspected || error.message !== agent + ' failed (1).') throw error;
      // A failed CLI turn is always a failure, even if the model generated
      // a complete answer. The independent meter observes only usage.
      const cost = await meter?.read();
      status = cost ? 'metered-exit' : 'unknown-exit';
      row = { runtime, call: inspected, answer: '', ...cost };
    }
    if (!inspected || mock) throw new Error('Unexpected model response.');
    if (meter && status === 'client') {
      const observed = await meter.read();
      if (observed && !same(observed, usage(row))) throw new Error('Conflicting usage.');
      if (observed) status = 'verified';
    }
    const res = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const { models } = await res.json();
    if (!res.ok || models?.length !== 1 || models[0].digest !== runtime.digest ||
        models[0].context_length !== codexContext) throw new Error('Unverified model or context.');
    return { ...row, stable: !!slot, status };
  }))));
}

export async function probe(study, mock) {
  await withProject(async cwd => {
    for (const agent of Object.keys(study.plan.agents)) for (const arm of Object.keys(study.models)) {
      await runBlock(study, { agent, arm }, cwd, async ask => {
        const reply = await ask('What color is the sky on a clear day? Reply with one word.');
        if (mock) return console.log(agent, arm, 'matched');
        console.log(agent, arm, reply.status, reply.input, reply.cacheRead, reply.output, reply.call.compact);
        if (reply.status.endsWith('exit')) throw new Error('Probe failed.');
      }, mock);
    }
  });
}
