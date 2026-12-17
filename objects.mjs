import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createInterface } from 'node:readline';
import { answer } from './local.mjs';
import { jsonObject } from './profiles/json-object.mjs';
import { codexContext } from './profiles/ollama.mjs';
import { projectGuide } from './profiles/verified.mjs';
import { readText, sha256 } from './eval/run.mjs';
import { executable } from './eval/agent/runtime.mjs';
import { withLocalServer } from './eval/agent/context/cold.mjs';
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

export function objectDelivery(policy, result) {
  const { call, runtime, answer } = result;
  if (!policy || !call || !isDeepStrictEqual(policy.runtime, runtime) || call.topic !== null ||
      call.guide !== policy.guide || call.tools !== policy.toolsHash ||
      (call.developerParts ?? 0) !== policy.developerParts) {
    return { text: answer, eligible: false };
  }
  try {
    validateUsage(policy.agent, result, false);
  } catch {
    return { text: answer, eligible: false };
  }
  return { text: jsonObject(answer), eligible: true };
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
  const cwd = process.cwd();
  const options = { encoding: 'utf8', windowsHide: true };
  if (execFileSync('git', ['rev-parse', '--show-prefix'], options).trim()) throw new Error('Run at the Git project root.');
  const version = execFileSync(executable(agent), ['--version'], options).trim();
  await withLocalServer(async endpoint => {
    async function ask(request) {
      const policy = mode === '--raw' ? null : await objectPolicy(agent, cwd, version);
      const result = await answer({ agent, cwd, request, endpoint });
      if (agent === 'codex' && !result.call.developerParts) console.error('Unverified local developer role support.');
      const { text, eligible } = objectDelivery(policy, result);
      console.error(!eligible ? 'Original reply. Filter disabled or checks did not pass.' :
        text === result.answer ? 'Original reply. No single valid object fence.' : 'Removed one JSON object fence.');
      console.error('Tokens · fresh', result.input, '· cached', result.cacheRead,
        '· cache writes', result.cacheWrite, '· output', result.output);
      process.stdout.write(text + '\n');
    }
    if (!process.stdin.isTTY) {
      let text = '';
      for await (const chunk of process.stdin.setEncoding('utf8')) text += chunk;
      return ask(text.replace(/\r?\n$/, ''));
    }
    const terminal = createInterface({ input: process.stdin, output: process.stderr, historySize: 0 });
    console.error('Single JSON object workflows only. Use /exit to finish.');
    try {
      terminal.setPrompt('Task > ');
      terminal.prompt();
      for await (const line of terminal) {
        if (line.trim() === '/exit') break;
        if (line.trim()) await ask(line);
        terminal.prompt();
      }
    } finally {
      terminal.close();
    }
  }, { context: codexContext, warm: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
