import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { withLocalServer } from '../eval/agent/context/cold.mjs';
import { executable } from '../eval/agent/runtime.mjs';
import { codexContext } from './ollama.mjs';

// Reuse the local model across independent turns without keeping CLI homes,
// stdin history, requests or replies. Only the answer goes to stdout.
export async function session(agent, introduction, handle) {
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
    }
    if (!process.stdin.isTTY) {
      let text = '';
      for await (const chunk of process.stdin.setEncoding('utf8')) text += chunk;
      return ask(text.replace(/\r?\n$/, ''));
    }
    const terminal = createInterface({ input: process.stdin, output: process.stderr, historySize: 0 });
    console.error(introduction + ' Use /exit to finish.');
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
