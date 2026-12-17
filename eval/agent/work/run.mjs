import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { provider } from '../../../local.mjs';
import { commandTopic } from '../../../profiles/work.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { withoutInference } from '../../../scripts/mock-turn.mjs';
import { sha256, readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { protocol as controls } from '../common/run.mjs';
import { send } from '../common/transport.mjs';
import { inspect, validateUsage } from '../common/client.mjs';
import { waitForCold } from '../context/cold.mjs';
import { withLocalServer } from '../records/recover.mjs';
import { audit } from './audit.mjs';
import { experiment } from './project.mjs';

export const source = name => readText(new URL(name, import.meta.url));
const path = join(local, 'project-command.local.jsonl');

export async function protocol() {
  const raw = await source('comparison.json');
  for (const [name, hash] of Object.entries(JSON.parse(raw).sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed input ' + name);
  }
  const { plan, blocks, tools } = await controls();
  const language = await audit();
  const guide = (await source('../../../AGENTS.md')).trimEnd() +
    '\n\nFor questions about a project command, reply with just the one command on a single line. Do not execute it.';
  const items = JSON.parse(await source('questions.json'));
  const old = JSON.parse(await source('../../../test/fixtures/project-command-intent.json'));
  if (items.length !== 12 || new Set([...old, ...items].map(t => t.request)).size !== 108 ||
      new Set(items.map(t => t.id)).size !== 12 || items.some(t => !/^command-\d\d$/.test(t.id) ||
      !t.request.trim() || t.request.trim() !== t.request) ||
      !['build', 'test'].every(k => items.filter(t => t.topic === k).length === 6)) throw new Error('Invalid tasks.');
  const schedule = [];
  for (const { agent, arm, repeat } of blocks) {
    const offset = repeat - 1;
    const order = [{ id: 'warmup', request: plan.warmup }, ...items.slice(offset), ...items.slice(0, offset)];
    for (const t of order) schedule.push({ agent, arm, repeat, id: t.id, request: t.request,
      selected: arm === 'optimized' ? commandTopic(t.request) : null });
  }
  return { guide, items, tools, schedule, language, plan, planSha256: sha256(raw) };
}

export const usage = ({ input, output, cacheRead, cacheWrite, extraCost }) =>
  ({ input, output, cacheRead, cacheWrite, extraCost });

export function identity(study, task) {
  const { agent, arm, repeat, id, selected } = task;
  const { toolsHash, developerParts } = study.tools[agent];
  return { agent, arm, repeat, id, selected, toolsHash, developerParts };
}

export function check(study, task, row) {
  const { answer, input, output, cacheRead, cacheWrite, extraCost, ...fields } = row;
  if (!same(fields, identity(study, task)) || typeof answer !== 'string') throw new Error('Mismatched observation.');
  validateUsage(task.agent, { input, output, cacheRead, cacheWrite, extraCost }, task.id === 'warmup', false);
}

async function run(study, mock) {
  const { plan } = study;
  for (const [agent, version] of Object.entries(plan.agents)) {
    if (execFileSync(executable(agent), ['--version'], { windowsHide: true, encoding: 'utf8' }).trim() !== version) {
      throw new Error('Unexpected client version.');
    }
  }
  if (!mock) {
    await mkdir(local, { recursive: true });
    await writeFile(path, JSON.stringify({ plan: study.planSha256 }) + '\n', { flag: 'wx', mode: 0o600 });
  }
  const counts = await experiment(async ({ cwd, memory, current }) => {
    const env = { HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') };
    for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', '--template='], { cwd, env, windowsHide: true });
    await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n', { flag: 'wx' });
    async function turn(task, endpoint) {
      const { agent, arm, request } = task;
      const fact = arm === 'optimized' ? memory.suggest(request, await current()) : null;
      if ((fact?.topic ?? null) !== task.selected) throw new Error('Project information unavailable or changed.');
      const text = study.guide + (fact ? '\n\n' + fact.text : '');
      // The project is disposable. Never edit a user's files.
      await writeFile(join(cwd, 'AGENTS.md'), text + '\n');
      const session = { ...study, guide: sha256(text) };
      let verified = false;
      const observe = event => {
        inspect(session, { agent, request, compact: false }, event);
        verified = true;
      };
      let result;
      try {
        result = await send({ agent, cwd, request, endpoint, study: session, compact: false, observe });
      } catch (error) {
        if (mock && verified && error.message.startsWith(agent + ' failed (')) return;
        throw error;
      }
      const { call, answer, runtime } = result;
      if (mock || !verified || !same(runtime, plan.runtime) || call.compact || call.topic !== null ||
          call.guide !== session.guide) throw new Error('Unexpected context or runtime.');
      const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
      const { models } = await state.json();
      if (!state.ok || models?.length !== 1 || models[0].digest !== runtime.digest ||
          models[0].context_length !== codexContext) throw new Error('Changed model.');
      const row = { ...identity(study, task), toolsHash: call.tools, developerParts: call.developerParts ?? 0,
        answer, ...usage(result) };
      await appendFile(path, JSON.stringify(row) + '\n');
      check(study, task, row);
      console.log(agent, arm, task.repeat, task.id, row.input, row.cacheRead, row.output);
    }
    if (mock) return withoutInference(plan.runtime, async endpoint => {
      for (const agent of Object.keys(plan.agents)) {
        for (const [request, selected] of [['How do I run tests?', 'test'], ['Build command?', 'build'],
          ['Can you run my checks and post a report?', null]]) {
          for (const arm of ['baseline', 'optimized']) {
            await turn({ agent, arm, request, selected: arm === 'optimized' ? selected : null }, endpoint);
          }
        }
        console.log(agent, 'six isolated activation checks');
      }
    });
    for (let i = 0; i < study.schedule.length; i += 13) {
      await withLocalServer(async endpoint => {
        if (!same(await provider(endpoint), plan.runtime)) throw new Error('Changed runtime.');
        await waitForCold(endpoint);
        for (const task of study.schedule.slice(i, i + 13)) await turn(task, endpoint);
      }, { context: codexContext, warm: true });
    }
  });
  if (!mock) await appendFile(path, JSON.stringify({ complete: study.planSha256, counts }) + '\n');
  console.log(counts);
}

export async function readRuns(study) {
  const [header, ...rows] = (await readText(path)).trimEnd().split('\n').map(s => JSON.parse(s));
  const { complete, counts } = rows.pop() ?? {};
  if (!same(header, { plan: study.planSha256 }) || complete !== study.planSha256 || rows.length !== study.schedule.length) {
    throw new Error('Interrupted. Retain the partial ledger and do not restart.');
  }
  rows.forEach((row, i) => check(study, study.schedule[i], row));
  return { rows, counts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = await protocol();
  const action = process.argv[2];
  if (action === 'mock' || action === 'collect') await run(study, action === 'mock');
  else if (action === 'audit') console.log(study.planSha256, study.schedule.length, 'calls',
    study.items.filter(t => commandTopic(t.request)).length, 'selected tasks');
  else throw new Error('Use audit, mock or collect.');
}
