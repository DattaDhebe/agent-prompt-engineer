import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { answer, provider } from '../../../local.mjs';
import { briefAnswer } from '../../../profiles/brief-client.mjs';
import { briefRole } from '../../../profiles/brief.mjs';
import { standaloneTopic as briefTopic } from '../../../profiles/standalone.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { sha256 } from '../../run.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold } from '../context/cold.mjs';
import { withLocalServer } from '../records/recover.mjs';
import { validateUsage } from '../delivery/run.mjs';

export function usage(agent, row, setup, topic) {
  if (topic === null) return validateUsage(agent, row, setup);
  const keys = ['input', 'cacheRead', 'cacheWrite', 'output'];
  if (!briefRole(topic) || setup || keys.some(key => !Number.isSafeInteger(row[key]) || row[key] < 0) ||
      !row.input || !row.output || row.extraCost !== 0 || row.cacheWrite ||
      row.input + row.cacheRead < (agent === 'codex' ? 1000 : 300) ||
      row.input + row.cacheRead + row.output >= codexContext) throw new Error('Unexpected compact usage.');
}

export function checkPacket(agent, packet, topic, toolsHash) {
  const codex = agent === 'codex';
  const part = codex ? packet.input?.[0]?.content?.[0] : packet.system?.at(-1);
  if (!part?.text || sha256(JSON.stringify(packet.tools ?? [])) !== toolsHash ||
      (codex ? packet.input?.[0]?.role !== 'developer' :
        !packet.system?.[0]?.text?.startsWith('x-anthropic-billing-header:'))) {
    throw new Error('Unexpected role, header or tools.');
  }
  if (topic === null ? part.text.length < (codex ? 12000 : 3000) :
      !briefRole(topic) || !part.text.includes(briefRole(topic))) throw new Error('Role mismatch.');
}

export async function blockRun(study, { agent, arm }, cwd, work) {
  const { plan, guide } = study;
  const { toolsHash, developerParts } = study.tools[agent];
  const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (version !== plan.agents[agent]) throw new Error('Different CLI.');
  return withLocalServer(async endpoint => {
    if (!isDeepStrictEqual(await provider(endpoint), plan.runtime)) throw new Error('Different local runtime.');
    await waitForCold(endpoint);
    return work(async request => {
      const topic = arm === 'optimized' ? briefTopic(request) : null;
      const send = topic ? briefAnswer : answer;
      let seen = false;
      const enabled = ({ packet }) => {
        checkPacket(agent, packet, topic, toolsHash);
        seen = true;
        return [];
      };
      const row = await send({ agent, endpoint, cwd, request, enabled });
      if (!seen || row.call.topic !== null || row.call.guide !== guide ||
          !isDeepStrictEqual(plan.runtime, row.runtime) || row.call.tools !== toolsHash ||
          (row.call.developerParts ?? 0) !== developerParts) throw new Error('Changed runtime or instructions.');
      usage(agent, row, request === plan.warmup, topic);
      const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
      const { models } = await state.json();
      if (!state.ok || models?.length !== 1 || models[0].digest !== plan.runtime.digest ||
          models[0].context_length !== codexContext) throw new Error('Unexpected model state.');
      return { ...row, topic };
    });
  }, { context: codexContext, warm: true });
}
