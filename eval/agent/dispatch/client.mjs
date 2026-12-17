import { isDeepStrictEqual } from 'node:util';
import { withHomeSlot } from '../../../profiles/home.mjs';
import { adaptCodex, codexContext } from '../../../profiles/ollama.mjs';
import { dispatchHint } from '../../../profiles/dispatch-role.mjs';
import { rolePart } from '../common/role.mjs';
import { policy, serve, version } from '../route/client.mjs';
import { send } from '../route/native.mjs';
import { withoutInference } from '../../../scripts/mock-turn.mjs';
import { withProject } from '../prefix/probe.mjs';

// Restrict the change to the verified read-only role and a static hint
// at the end of its trusted context. Keep the request and guide untouched.
export function selection(study, block, request) {
  return block.arm === 'compact' ? study.choose(request) : null;
}

export function prepare(study, block, event) {
  const topic = selection(study, block, event.request);
  const arm = topic ? 'compact' : 'small';
  const packet = policy(study, { ...block, arm }, event);
  if (!topic) return packet;
  const hint = dispatchHint(topic);
  if (!hint || packet === event.original) throw new Error('Unexpected task type or role.');
  const suffix = '\n\n' + hint;
  if (block.agent === 'codex') {
    const before = adaptCodex(packet);
    const last = packet.input.filter(m => m.role === 'developer').at(-1);
    last.content.at(-1).text += suffix;
    const after = adaptCodex(packet);
    if (before.parts !== after.parts || !isDeepStrictEqual(after.packet,
      { ...before.packet, instructions: before.packet.instructions + suffix })) {
      throw new Error('Changed native packet outside the hint.');
    }
  } else {
    const before = structuredClone(packet);
    rolePart('claude', packet).text += suffix;
    const restored = structuredClone(packet);
    const part = rolePart('claude', restored);
    part.text = part.text.slice(0, -suffix.length);
    if (!isDeepStrictEqual(restored, before)) throw new Error('Unexpected message change.');
  }
  return packet;
}

export async function runBlock(study, block, cwd, work, mock = false) {
  const { agent, arm } = block;
  const runtime = study.models[arm];
  version(study, agent);
  const useServer = mock ? fn => withoutInference(runtime, fn) : fn => serve(study, block, fn);
  const useSlot = agent === 'codex' && arm === 'compact' ? withHomeSlot : fn => fn();
  return useServer(endpoint => useSlot(slot => work(async request => {
    const topic = selection(study, block, request);
    let checked = false;
    const inspect = event => {
      const packet = prepare(study, block, event);
      if (request !== event.request || (event.original !== packet) !== !!topic) {
        throw new Error('Unexpected request or activation.');
      }
      checked = true;
      return packet;
    };
    let row;
    try {
      row = await send({ agent, request, cwd, endpoint, model: runtime.model, inspect, slot: topic ? slot : undefined });
    } catch (error) {
      if (mock && checked && error.message.startsWith(agent + ' failed (')) return topic;
      throw error;
    }
    if (!checked || mock) throw new Error('Unverified provider response.');
    const res = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const { models } = await res.json();
    if (!res.ok || models?.length !== 1 || models[0].digest !== runtime.digest ||
        models[0].context_length !== codexContext) throw new Error('Unverified model or context.');
    return { ...row, topic, stable: !!(topic && slot) };
  })));
}

export async function mock(study) {
  const requests = [
    'Fix this JS function so it adds the two numbers. Return only the corrected function.\nfunction total(a,b) { return a - b; }',
    'Return only a JSON object with keys city and country. Source: Lima is in Peru.',
    'Classify this as billing, technical or sales. Choose only one label. Message: I was billed twice.',
    'Write a short message in 35 to 50 words thanking our team for planting an oak tree by the river last Monday.',
    'Use our previous conversation to fix the function and write a deployment note.',
  ];
  await withProject(async cwd => {
    for (const agent of Object.keys(study.plan.agents)) {
      for (const arm of ['small', 'compact']) {
        await runBlock(study, { agent, arm }, cwd, async ask => {
          const observed = [];
          for (const request of requests) observed.push(await ask(request));
          const expected = [...study.plan.workloads, null].map(t => arm === 'compact' && study.audit.enabled.includes(t) ? t : null);
          if (!isDeepStrictEqual(observed, expected)) throw new Error('Unexpected activation on probe.');
          console.log(agent, arm, observed);
        }, true);
      }
    }
  });
}
