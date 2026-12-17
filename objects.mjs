import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { session } from './profiles/session.mjs';
import { answer } from './local.mjs';
import { jsonObject } from './profiles/json-object.mjs';
import { projectGuide } from './profiles/verified.mjs';
import { readText, sha256 } from './eval/run.mjs';
import { protocol, validateUsage, verify } from './eval/agent/delivery/run.mjs';

// Only for consumers with a fixed one-object contract. Never infer that
// contract from a chat message. A failed check leaves the original delivery.
export async function objectPolicy(agent, cwd, version) {
  try {
    const frozen = await protocol();
    if (version !== frozen.plan.agents[agent] || await projectGuide(agent, cwd) !== frozen.guide) return null;
    const raw = await readText(new URL('./eval/agent/delivery/results.json', import.meta.url));
    if (sha256(raw) !== '29a00ff3532009ab7f937da9b11cfd8487a012edfb03833415a8760429c80254') return null;
    const records = JSON.parse(raw);
    const { contract } = await verify(frozen, records);
    if (!Object.values(contract).every(view => view[agent].extraction.meetsTarget &&
        !view[agent].extraction.inconclusive)) return null;
    const { toolsHash, developerParts } = records.agents[agent];
    return { agent, runtime: frozen.plan.runtime, guide: sha256(frozen.guide.trimEnd()), toolsHash, developerParts };
  } catch {
    return null;
  }
}

export function verifiedTurn(policy, result) {
  const { call, runtime } = result;
  if (!policy || !call || result.extraCost !== 0 || !isDeepStrictEqual(policy.runtime, runtime) || call.topic !== null ||
      call.guide !== policy.guide || call.tools !== policy.toolsHash ||
      (call.developerParts ?? 0) !== policy.developerParts) {
    return false;
  }
  try {
    validateUsage(policy.agent, result, false);
  } catch {
    return false;
  }
  return true;
}

export function objectDelivery(policy, result) {
  const { answer } = result;
  return verifiedTurn(policy, result) ? { text: jsonObject(answer), eligible: true } : { text: answer, eligible: false };
}

async function main() {
  const [agent, mode, ...other] = process.argv.slice(2);
  const help = `Usage: node objects.mjs codex|claude [--raw]
Only for a workflow that always expects one raw JSON object.
Run from the trusted Git project root. Type one independent request per line
or pipe one complete task. Use /exit to finish. Validate the result downstream.
--raw disables fence removal. Unverified setups always keep the original reply.`;
  if (agent === '--help' || agent === '-h') return console.log(help);
  if (!['codex', 'claude'].includes(agent) || (mode && mode !== '--raw') || other.length) throw new Error(help);
  await session(agent, 'Single JSON object workflows only.', async ({ cwd, version, endpoint, request }) => {
    const policy = mode === '--raw' ? null : await objectPolicy(agent, cwd, version);
    const result = await answer({ agent, cwd, request, endpoint });
    const { text, eligible } = objectDelivery(policy, result);
    const status = !eligible ? 'Original reply. Filter disabled or checks did not pass.' :
      text === result.answer ? 'Original reply. No single valid object fence.' : 'Removed one JSON object fence.';
    return { text, status, result };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
