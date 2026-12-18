import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { withLocalServer } from '../eval/agent/context/cold.mjs';
import { executable } from '../eval/agent/runtime.mjs';
import { codexContext } from './ollama.mjs';
import { prices, trackedSession, turnCost } from './tracker.mjs';

// Reuse the local model across independent turns without keeping CLI homes,
// stdin history, requests or replies. Only the answer goes to stdout.
export async function session(agent, introduction, handle, { track = false, advise = true } = {}) {
  const cwd = process.cwd();
  const options = { encoding: 'utf8', windowsHide: true };
  if (execFileSync('git', ['rev-parse', '--show-prefix'], options).trim()) throw new Error('Run at the Git project root.');
  const version = execFileSync(executable(agent), ['--version'], options).trim();
  await withLocalServer(async endpoint => {
    async function ask(request) {
      const { text, status, result } = await handle({ agent, cwd, version, endpoint, request });
      if (agent === 'codex' && !result.call.developerParts) console.error('Unverified local developer role support.');
      console.error(status);
      console.error('Tokens · fresh', result.input, '· cached', result.cacheRead,
        '· cache writes', result.cacheWrite, '· output', result.output);
      process.stdout.write(text + '\n');
      // The tracker must see the exact visible reply, including verified
      // delivery changes. Keep the original model response out of it.
      const { input, output, cacheRead, cacheWrite, extraCost } = result;
      return { input, output, cacheRead, cacheWrite, extraCost, delivered: text };
    }
    if (!process.stdin.isTTY) {
      let text = '';
      for await (const chunk of process.stdin.setEncoding('utf8')) text += chunk;
      const usage = await ask(text.replace(/\r?\n$/, ''));
      if (track) console.error(prices + '\n' + turnCost(usage) + ' · unrated');
      return;
    }
    const terminal = createInterface({ input: process.stdin, output: process.stderr, historySize: 0 });
    const prompt = terminalPrompt(terminal);
    console.error(introduction + ' Use /exit to finish.');
    try {
      if (track) {
        await trackedSession({ lines: terminal, ask, advise, log: line => console.error(line), prompt });
        return;
      }
      prompt('Task > ');
      for await (const line of terminal) {
        if (line.trim() === '/exit') break;
        if (line.trim()) await ask(line);
        prompt('Task > ');
      }
    } finally {
      terminal.close();
    }
  }, { context: codexContext, warm: true });
}

// EOF can arrive during inference, with ratings still buffered in readline.
// Finish processing those lines without trying to resume a closed stream.
export function terminalPrompt(terminal) {
  let closed = false;
  terminal.once('close', () => { closed = true; });
  return text => {
    if (closed) return;
    terminal.setPrompt(text);
    terminal.prompt();
  };
}
