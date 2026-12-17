import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { answer as original, provider } from '../../../local.mjs';
import { answer as withoutFingerprint } from './client.mjs';
import { withHomeSlot } from '../../../profiles/home.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { withLocalServer } from '../records/recover.mjs';
import { waitForCold } from '../context/cold.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { readText, sha256 } from '../../run.mjs';

export const source = path => readText(new URL(path, import.meta.url));
export const controls = async () => JSON.parse(await source('../plan.json'));
export const defaultGuide = () => source('../../../AGENTS.md');

export async function withProject(work) {
  const cwd = await mkdtemp(join(tmpdir(), 'ape-prefix-'));
  try {
    const env = { HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') };
    for (const k of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'LANG']) {
      if (process.env[k]) env[k] = process.env[k];
    }
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', '--template='], { cwd, env });
    await writeFile(join(cwd, 'AGENTS.md'), await defaultGuide());
    await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
    return await work(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

export async function withBlock(agent, arm, cwd, work) {
  const plan = await controls();
  if (!Object.hasOwn(plan.agents, agent) || !['baseline', 'optimized'].includes(arm)) throw new Error('Unknown client or setup.');
  const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (version !== plan.agents[agent]) throw new Error('Different client version.');
  const guide = sha256((await defaultGuide()).trimEnd());
  const optimize = arm === 'optimized';
  const omit = optimize && agent === 'claude';
  const send = omit ? withoutFingerprint : original;
  return withLocalServer(async endpoint => {
    if (!isDeepStrictEqual(await provider(endpoint), plan.runtime)) throw new Error('Different local runtime.');
    await waitForCold(endpoint);
    const run = async slot => {
      let tools;
      return work(async request => {
        let attribution;
        const enabled = ({ packet }) => {
          if (agent === 'claude') attribution = packet.system?.[0]?.text?.startsWith('x-anthropic-billing-header:') ?? false;
          return [];
        };
        const result = await send({ agent, endpoint, cwd, request, slot, enabled });
        tools ??= result.call.tools;
        if (result.call.topic !== null || result.call.guide !== guide || !isDeepStrictEqual(plan.runtime, result.runtime) ||
            result.call.tools !== tools || (result.call.developerParts ?? 0) !== (agent === 'codex' ? 3 : 0) ||
            (agent === 'claude' && attribution !== !omit)) throw new Error('Changed project, tools, client header or runtime.');
        validateUsage(agent, result, request === plan.warmup);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
        const { models } = await state.json();
        if (!state.ok || models?.length !== 1 || models[0].digest !== plan.runtime.digest ||
            models[0].context_length !== codexContext) throw new Error('Unexpected model state.');
        return { ...result, attribution: attribution ?? null };
      });
    };
    return optimize && agent === 'codex' ? withHomeSlot(run) : run();
  }, { context: codexContext, warm: true });
}

async function probe(agent) {
  const plan = await controls();
  const examples = [plan.warmup, 'What color is grass in summer? Give one word.',
    'Write the first three months of the year as a comma-separated list.',
    'What is 17 plus 19? Return just the number.'];
  const rows = [];
  await mkdir(local, { recursive: true });
  await withProject(async cwd => {
    for (const arm of ['baseline', 'optimized']) {
      await withBlock(agent, arm, cwd, async ask => {
        for (const [index, request] of examples.entries()) {
          const { input, cacheRead, output, call, attribution } = await ask(request);
          const row = { arm, index, input, cacheRead, output, tools: call.tools, attribution };
          if (rows.length && rows[0].tools !== row.tools) throw new Error('Different tool definitions.');
          console.log(agent, arm, index, input, cacheRead, output, attribution);
          rows.push(row);
        }
      });
    }
  });
  await writeFile(join(local, 'prefix-probe-' + agent + '.local.json'), JSON.stringify(rows, null, 2) + '\n',
    { flag: 'wx', mode: 0o600 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  probe(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
}
