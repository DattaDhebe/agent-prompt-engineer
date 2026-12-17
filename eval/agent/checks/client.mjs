import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { provider } from '../../../local.mjs';
import { checkFor } from '../../../profiles/verify-task.mjs';
import { withHomeSlot } from '../../../profiles/home.mjs';
import { adaptCodex, codexContext } from '../../../profiles/ollama.mjs';
import { withoutInference } from '../../../scripts/mock-turn.mjs';
import { waitForCold } from '../context/cold.mjs';
import { executable } from '../runtime.mjs';
import { withLocalServer } from '../records/recover.mjs';
import { withProject } from '../prefix/probe.mjs';
import { protocol as previous } from '../common/run.mjs';
import { inspect } from '../common/client.mjs';
import { send } from '../common/transport.mjs';
import { rolePart } from '../common/role.mjs';
import { select } from './select.mjs';

// Use the same role as the prior experiment. Keep the variable check after
// the entire shared prefix. No part of the request becomes an instruction.
export function appendCheck(agent, packet, topic) {
  if (topic === null) return;
  const hint = checkFor(topic);
  if (!hint) throw new Error('Unknown check.');
  const suffix = '\n\n' + hint;
  if (agent === 'codex') {
    const before = adaptCodex(packet);
    const last = packet.input.filter(m => m.role === 'developer').at(-1);
    last.content.at(-1).text += suffix;
    const after = adaptCodex(packet);
    const expected = { ...before.packet, instructions: before.packet.instructions + suffix };
    if (before.parts !== after.parts || !isDeepStrictEqual(after.packet, expected)) {
      throw new Error('Unexpected Codex context change.');
    }
  } else if (agent === 'claude') {
    const before = structuredClone(packet);
    rolePart(agent, packet).text += suffix;
    const restored = structuredClone(packet);
    rolePart(agent, restored).text = rolePart(agent, restored).text.slice(0, -suffix.length);
    if (!isDeepStrictEqual(before, restored)) throw new Error('Unexpected Claude context change.');
  } else throw new Error('Unknown client.');
}

function version(study, agent) {
  if (execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim() !==
      study.plan.agents[agent]) throw new Error('Different client version.');
}

async function ask(study, block, cwd, endpoint, slot, request, mock = false) {
  const { agent, arm } = block;
  const compact = arm === 'optimized';
  const topic = compact ? study.choose(request) : null;
  let checked = false;
  const observe = event => {
    inspect(study, { agent, request, compact }, event);
    appendCheck(agent, event.packet, topic);
    checked = true;
  };
  let result;
  try {
    result = await send({ agent, cwd, request, endpoint, study, compact, observe, slot });
  } catch (error) {
    if (mock && checked && error.message.startsWith(agent + ' failed (')) return topic;
    throw error;
  }
  if (!checked || mock) throw new Error('Unexpected transport or missing observation.');
  const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
  const { models } = await state.json();
  if (!state.ok || models?.length !== 1 || models[0].digest !== study.plan.runtime.digest ||
      models[0].context_length !== codexContext) throw new Error('Unexpected model state.');
  return { ...result, check: topic, fixedPath: !!slot };
}

const withPath = (block, work) => block.agent === 'codex' && block.arm === 'optimized' ? withHomeSlot(work) : work();

export async function runBlock(study, block, cwd, work) {
  version(study, block.agent);
  return withLocalServer(async endpoint => {
    if (!isDeepStrictEqual(await provider(endpoint), study.plan.runtime)) throw new Error('Different model.');
    await waitForCold(endpoint);
    return withPath(block, slot => work(request => ask(study, block, cwd, endpoint, slot, request)));
  }, { context: codexContext, warm: true });
}

async function mock() {
  const study = { ...await previous(), ...await select() };
  const examples = [
    'Please fix the bug in this JavaScript function. It should return zero for an empty array of numbers and otherwise return the largest number. Return only the corrected function.\n\nfunction maxValue(nums) { return Math.max(...nums); }',
    'Choose one label for this support ticket from payments, bugs or other. Return just the label. I was charged twice.',
    'Write a short email to our volunteers thanking them for painting the benches. Use two sentences and mention the sunny weather.',
    'Extract the name and city as a JSON object with keys name and city. Alex lives in Rome.',
    'Can you fix the two functions using the log from the previous conversation?',
  ];
  await withoutInference(study.plan.runtime, endpoint => withProject(async cwd => {
    for (const agent of Object.keys(study.plan.agents)) {
      version(study, agent);
      for (const arm of ['baseline', 'optimized']) {
        const block = { agent, arm };
        const topics = [];
        await withPath(block, async slot => {
          for (const request of examples) topics.push(await ask(study, block, cwd, endpoint, slot, request, true));
        });
        console.log(agent, arm, topics);
        const expected = arm === 'baseline' ? examples.map(() => null) : ['code', 'classification', 'writing', null, null];
        if (!isDeepStrictEqual(topics, expected) || topics.at(-1)) throw new Error('Unexpected hints.');
      }
    }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await mock();
