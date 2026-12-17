import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual as same } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../../run.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold } from '../context/cold.mjs';
import { withLocalServer } from '../records/recover.mjs';
import { withProject } from '../prefix/probe.mjs';
import { commonRole, rolePart } from '../common/role.mjs';
import { projectTurn } from '../../../profiles/context.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { withHomeSlot } from '../../../profiles/home.mjs';
import { withoutInference } from '../../../scripts/mock-turn.mjs';
import { send, localModel } from './native.mjs';

const stock = {
  codex: 'f6d6b8750560366f9a3e1086c7c9a539082230636baa89590d3fa8ce1c75a40b',
  claude: '5ccddb32209501b546f3c9e17501783e56b770885cba24e72978db0239cdcebd',
};

export function policy(study, block, event) {
  const { agent, original, runtime, request, source } = event;
  const role = rolePart(agent, original);
  if (block.agent !== agent || !same(runtime, study.models[block.arm]) || original.model !== runtime.model ||
      !role || typeof role.text !== 'string' || sha256(role.text) !== stock[agent] ||
      !source || sha256(source) !== study.guide ||
      sha256(JSON.stringify(original.tools ?? [])) !== study.tools[agent].toolsHash ||
      projectTurn(agent, original, request, source, [])?.guide !== source) {
    throw new Error('Unknown native packet or changed project.');
  }
  if (block.arm !== 'compact') return original;
  const copy = structuredClone(original);
  rolePart(agent, copy).text = commonRole;
  const undo = structuredClone(copy);
  rolePart(agent, undo).text = role.text;
  if (!same(undo, original)) throw new Error('Changes outside the role.');
  return copy;
}

export function version(study, agent) {
  const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (actual !== study.plan.agents[agent]) throw new Error('Unexpected agent version.');
}

// The private server inherits the chosen local model store. Restore the
// environment immediately when done. Blocks must run strictly sequentially.
export async function serve(study, block, work) {
  const expected = study.models[block.arm];
  const previous = process.env.OLLAMA_MODELS;
  try {
    if (block.arm !== 'original') {
      process.env.OLLAMA_MODELS = resolve(process.env.APE_ROUTE_MODELS ||
        fileURLToPath(new URL('../../../.agent-local/route-models-q3/', import.meta.url)));
    }
    return await withLocalServer(async endpoint => {
      if (!same(await localModel(expected.model, endpoint), expected)) throw new Error('Unexpected model digest.');
      await waitForCold(endpoint);
      return await work(endpoint);
    }, { context: codexContext, warm: true });
  } finally {
    if (previous === undefined) delete process.env.OLLAMA_MODELS;
    else process.env.OLLAMA_MODELS = previous;
  }
}

export const stable = b => b.agent === 'codex' && b.arm === 'compact';

export async function runBlock(study, block, cwd, work, mock = false) {
  const { agent, arm } = block;
  version(study, agent);
  const runtime = study.models[arm];
  const useServer = mock ? fn => withoutInference(runtime, fn) : fn => serve(study, block, fn);
  const useSlot = stable(block) ? withHomeSlot : fn => fn(undefined);
  return useServer(endpoint => useSlot(slot => work(async request => {
    let checked = false;
    const inspect = event => {
      const chosen = policy(study, block, event);
      if (event.request !== request || (chosen !== event.original) !== (arm === 'compact')) {
        throw new Error('Unexpected request or activation.');
      }
      checked = true;
      return chosen;
    };
    let row;
    try {
      row = await send({ agent, request, cwd, endpoint, model: runtime.model, inspect, slot });
    } catch (error) {
      if (mock && checked && error.message.startsWith(agent + ' failed (')) return;
      throw error;
    }
    if (!checked || mock) throw new Error('Unexpected provider response.');
    const res = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const { models } = await res.json();
    if (!res.ok || models?.length !== 1 || models[0].digest !== runtime.digest ||
        models[0].context_length !== codexContext) throw new Error('Unverified model or context.');
    return { ...row, stable: !!slot };
  })));
}

export async function probe(study, mock) {
  await withProject(async cwd => {
    for (const agent of Object.keys(study.plan.agents)) {
      for (const arm of ['original', 'small', 'compact']) {
        await runBlock(study, { agent, arm }, cwd, async ask => {
          const reply = await ask('What color is the sky on a clear day? Reply with one word.');
          if (!mock) console.log(agent, arm, reply.input, reply.cacheRead, reply.output, reply.call.compact,
            reply.call.developerParts ?? 0, reply.answer.trim().toLowerCase() === 'blue');
          else console.log(agent, arm, 'matched');
        }, mock);
      }
    }
  });
}
