import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { withoutInference } from '../../../scripts/mock-turn.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { provider } from '../../../local.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold } from '../context/cold.mjs';
import { withLocalServer } from '../records/recover.mjs';
import { withProject } from '../prefix/probe.mjs';
import { protocol as previous } from '../brief/run.mjs';
import { usage } from '../brief/client.mjs';
import { send } from './transport.mjs';
import { choosePacket, commonRole, rolePart } from './role.mjs';

export function validateUsage(agent, row, setup, compact) {
  if (!compact) return usage(agent, row, setup, null);
  if (setup && row.cacheRead !== 0) throw new Error('Expected a cold start.');
  if (['input', 'output', 'cacheRead', 'cacheWrite'].some(k => !Number.isSafeInteger(row[k]) || row[k] < 0) ||
      !row.input || !row.output || row.extraCost !== 0 || row.cacheWrite ||
      row.input + row.cacheRead < (agent === 'codex' ? 1000 : 300) ||
      row.input + row.cacheRead + row.output >= codexContext) throw new Error('Invalid compact usage.');
}

function clientVersion(study, agent) {
  const actual = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (actual !== study.plan.agents[agent]) throw new Error('Different client version.');
}

export function inspect(study, { agent, request, compact }, { original, packet, source, runtime }) {
  const expected = choosePacket({ agent, packet: original, source, runtime, request }, study, true);
  if (expected === original || !isDeepStrictEqual(runtime, study.plan.runtime)) throw new Error('Unverified client layout.');
  if (compact && rolePart(agent, packet)?.text !== commonRole) throw new Error('Missing compact role.');
  const restored = structuredClone(packet);
  if (compact) rolePart(agent, restored).text = rolePart(agent, original).text;
  if (!isDeepStrictEqual(restored, original) || (compact ? packet === original : packet !== original)) {
    throw new Error('Changed fields outside the designated role.');
  }
}

export async function runBlock(study, { agent, arm }, cwd, work) {
  const compact = arm === 'optimized';
  clientVersion(study, agent);
  return withLocalServer(async endpoint => {
    if (!isDeepStrictEqual(await provider(endpoint), study.plan.runtime)) throw new Error('Different model.');
    await waitForCold(endpoint);
    return work(async request => {
      let checked = false;
      const observe = event => {
        inspect(study, { agent, request, compact }, event);
        checked = true;
      };
      const row = await send({ agent, cwd, request, endpoint, study, compact, observe });
      if (!checked) throw new Error('Unchecked request.');
      const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
      const { models } = await state.json();
      if (!state.ok || models?.length !== 1 || models[0].digest !== study.plan.runtime.digest ||
          models[0].context_length !== codexContext) throw new Error('Unexpected model state.');
      return row;
    });
  }, { context: codexContext, warm: true });
}

async function mock() {
  const study = await previous();
  const examples = [
    'Fix this JS to return the smaller value. function min(a,b) {return a>b?a:b;}',
    'Give the city as a JSON object with one key city. It happened in Bern.',
    'Class this as a fruit or a grain. Give only the word. Barley.',
    'Draft an invitation to a Saturday baking class at noon. Answer in one sentence.',
    'Fix both functions from the build log I will send tomorrow.',
  ];
  await withoutInference(study.plan.runtime, endpoint => withProject(async cwd => {
    for (const agent of Object.keys(study.plan.agents)) {
      clientVersion(study, agent);
      for (const compact of [false, true]) {
        for (const request of examples) {
          let checked = false, problem;
          const observe = event => {
            try {
              inspect(study, { agent, request, compact }, event);
              const { original: packet, source, runtime } = event;
              const turn = { agent, packet, source, request, runtime };
              const changed = structuredClone(packet);
              rolePart(agent, changed).text += ' Custom rule.';
              for (const drift of [{ request: request + '?' }, { source: source + ' more' }, { runtime: {} },
                { packet: changed }, { packet: { ...packet, tools: ['unexpected'] } }]) {
                const input = { ...turn, ...drift };
                if (choosePacket(input, study, true) !== input.packet) throw new Error('Failed fallback.');
              }
              checked = true;
            } catch (e) { problem = e; }
          };
          try {
            await send({ agent, cwd, request, endpoint, study, compact, observe });
            throw new Error('Mock accepted inference.');
          } catch (error) {
            if (problem) throw problem;
            if (!checked || !error.message.startsWith(agent + ' failed (')) throw error;
          }
        }
        console.log(agent, compact ? 'common' : 'stock', examples.length, 'exact packet checks passed');
      }
    }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await mock();
