import { isDeepStrictEqual as same } from 'node:util';
import { policy, serve, version } from '../route/client.mjs';
import { send } from '../route/native.mjs';
import { withProject } from '../prefix/probe.mjs';
import { adaptCodex, codexContext } from '../../../profiles/ollama.mjs';
import { withoutInference } from '../../../scripts/mock-turn.mjs';
import { withMeter } from '../revision/meter.mjs';

// The second and third attempts share a role. Start every call
// with an independent fresh client home in both setups.
export function role(arm, attempt) {
  if (!['baseline', 'optimized'].includes(arm) || ![0, 1, 2, 3].includes(attempt)) {
    throw new Error('Unknown arm or attempt.');
  }
  return arm === 'optimized' && attempt > 1 ? 'compact' : 'small';
}

const meterFor = (agent, endpoint, fn) => agent === 'codex' ? withMeter(endpoint, fn) : fn(endpoint, null);
const usage = ({ input, cacheRead, cacheWrite, output, extraCost }) => ({ input, cacheRead, cacheWrite, output, extraCost });

export async function runBlock(study, b, cwd, work, mock = false) {
  const { agent, arm } = b;
  const runtime = study.models.small;
  version(study, agent);
  const server = mock ? fn => withoutInference(runtime, fn) : fn => serve(study, { ...b, arm: 'small' }, fn);
  return server(endpoint => meterFor(agent, endpoint, (url, meter) => work(async (request, attempt) => {
    const which = role(arm, attempt);
    const compact = which === 'compact';
    meter?.reset();
    let inspected;
    const inspect = event => {
      const packet = policy(study, { agent, arm: which }, event);
      if (inspected || event.request !== request || (event.original !== packet) !== compact) {
        throw new Error('Unexpected activation.');
      }
      const { toolsHash, developerParts } = study.tools[agent];
      if (agent === 'codex' && adaptCodex(packet).parts !== developerParts) throw new Error('Unknown role layout.');
      inspected = { tools: toolsHash, developerParts, topic: null, guide: study.guide, compact };
      return packet;
    };
    let row, status = 'client';
    try {
      row = await send({ agent, request, cwd, endpoint: url, model: runtime.model, inspect });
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
    return { ...row, status };
  })));
}

export async function mock(study) {
  await withProject(async cwd => {
    for (const agent of Object.keys(study.plan.agents)) for (const arm of ['baseline', 'optimized']) {
      await runBlock(study, { agent, arm }, cwd, async ask => {
        for (const step of [1, 2, 3]) await ask('Name a summer month in England. One word.', step);
        console.log(agent, arm, 'matched all three packets');
      }, true);
    }
  });
}
