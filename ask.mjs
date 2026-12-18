import { pathToFileURL } from 'node:url';
import { answer } from './local.mjs';
import { verifiedTurn } from './objects.mjs';
import { protocol, verify } from './eval/agent/automatic/run.mjs';
import { readText, sha256 } from './eval/run.mjs';
import { enabledFor, projectGuide } from './profiles/verified.mjs';
import { codexContext } from './profiles/ollama.mjs';
import { automaticJSON, rawJSON } from './profiles/raw-json.mjs';
import { session } from './profiles/session.mjs';
import { send } from './eval/agent/route/native.mjs';

const planHash = '44ffcdb78670e001ced6b9e002ce31c0b75b3f66dab738d172c5fe4b92a8c747';
const measurements = 'd0040d7dd82be34a9864c749fc8da44d39f2b70eed7f306807dd041ab7f5ddce';

// Only evaluate the project rule on requests for a raw object. Recheck the
// project and qualification for each turn, including after interactive edits.
export async function automaticPolicy({ agent, cwd, version, request }) {
  try {
    if (!['codex', 'claude'].includes(agent) || !rawJSON(request)) return null;
    const frozen = await protocol();
    if (frozen.planSha256 !== planHash || frozen.plan.agents[agent] !== version ||
        await projectGuide(agent, cwd) !== frozen.guide) return null;
    const raw = await readText(new URL('./eval/agent/automatic/results.json', import.meta.url));
    if (sha256(raw) !== measurements) return null;
    const data = JSON.parse(raw);
    const { results } = await verify(frozen, data);
    for (const view of [results.observed, results.cold]) {
      const report = view[agent].extraction;
      if (!report.meetsTarget || report.inconclusive) return null;
    }
    const { toolsHash, developerParts } = data.agents[agent];
    return { agent, runtime: frozen.plan.runtime, guide: sha256(frozen.guide.trimEnd()),
      toolsHash, developerParts, requestHash: sha256(request) };
  } catch {
    return null;
  }
}

export function deliver(policy, request, result, models) {
  if (!policy || typeof request !== 'string' || sha256(request) !== policy.requestHash ||
      !verifiedTurn(policy, result) || !Array.isArray(models) || models.length !== 1 ||
      models[0]?.digest !== policy.runtime.digest || models[0].context_length !== codexContext) {
    return { text: result.answer, eligible: false };
  }
  return { text: automaticJSON(request, result.answer), eligible: true };
}

async function resident(endpoint) {
  try {
    if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(endpoint)) return null;
    const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    return state.ok ? (await state.json()).models : null;
  } catch {
    return null;
  }
}

export async function respond(turn, full = false) {
  const { agent, cwd, endpoint, request } = turn;
  const enabled = full ? [] : await enabledFor(agent, cwd, endpoint);
  const result = await answer({ agent, cwd, request, enabled, endpoint });
  const policy = full || result.call.topic ? null : await automaticPolicy(turn);
  const { text, eligible } = deliver(policy, request, result, policy && await resident(endpoint));
  const status = text !== result.answer ? 'Removed one JSON fence. Check the values.' :
    eligible ? 'JSON request recognized. Kept the original reply.' :
    result.call.topic ? 'Selected ' + result.call.topic + ' references. Kept the original reply.' :
      'Kept the original context and reply.';
  return { text, status, result };
}

// The 4B study uses the stock client role as its baseline. No automatic
// model switching, role replacement or 7B-specific delivery on this path.
export async function standard4B({ agent, request, cwd, endpoint }) {
  const result = await send({ agent, request, cwd, endpoint, model: 'qwen3:4b-instruct',
    inspect: ({ original }) => original });
  return { text: result.answer, status: 'Qwen3 4B Instruct · kept the standard role and original reply.', result };
}

export async function runAsk(args, command = 'node ask.mjs') {
  const [agent, ...flags] = args;
  const help = 'Usage: ' + command + ' codex|claude [--full] [--4b] [--track]\n' +
    'From a trusted Git project root, enter independent read-only tasks or pipe one multiline request.\n' +
    'Requires local Ollama and the chosen native CLI. The default model is qwen2.5-coder:7b.\n' +
    'Paste the relevant code or data. This read-only session cannot inspect source files or make edits.\n' +
    'Verified project rules apply automatically. --full keeps all references and the original reply.\n' +
    '--4b uses local qwen3:4b-instruct with the standard role and original reply.\n' +
    '--track estimates token cost. In a terminal, use /pass, /fail or /retry to measure your own results.\n' +
    'The tracker flags an exact repeat of a rejected reply once per task. --full disables that notice.';
  if (agent === '--help' || agent === '-h') return console.log(help);
  if (!['codex', 'claude'].includes(agent) || new Set(flags).size !== flags.length ||
      flags.some(flag => !['--full', '--4b', '--track'].includes(flag))) {
    throw new Error(help);
  }
  const handle = flags.includes('--4b') ? standard4B : turn => respond(turn, flags.includes('--full'));
  await session(agent, 'Independent read-only local requests, one per line.', handle,
    { track: flags.includes('--track'), advise: !flags.includes('--full') });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runAsk(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
