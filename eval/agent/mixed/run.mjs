import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { answer, provider } from '../../../local.mjs';
import { contract, deliver } from '../../../profiles/format.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold, withLocalServer } from '../context/cold.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { sameSource } from '../versions.mjs';

export const source = path => readText(new URL(path, import.meta.url));
export const file = agent => join(local, 'mixed-' + agent + '.jsonl');

export async function protocol() {
  const raw = await source('plan.json');
  const spec = JSON.parse(raw);
  for (const [name, hash] of Object.entries(spec.sources)) {
    if (!sameSource(hash, sha256(await source(name)))) throw new Error('Changed input ' + name);
  }
  const base = JSON.parse(await source('../plan.json'));
  const plan = { ...base, tasksPerWorkload: spec.tasksPerWorkload, suiteSha256: spec.sources['tasks.json'] };
  const items = JSON.parse(await source('tasks.json'));
  const groups = plan.workloads.map(w => items.filter(item => item.workload === w));
  if (items.length !== groups.flat().length || groups.some(g => g.length !== plan.tasksPerWorkload) ||
      new Set(items.map(t => t.id)).size !== items.length || items.some(t => !t.request?.trim())) {
    throw new Error('Invalid schedule.');
  }
  const schedule = [{ id: 'warmup', request: plan.warmup, repeat: 0 }];
  for (let k = 0; k < plan.repeats; k++) {
    for (let i = 0; i < plan.tasksPerWorkload; i++) {
      for (let w = 0; w < groups.length; w++) {
        const { id, request } = groups[(w + k) % groups.length][(i + k) % plan.tasksPerWorkload];
        schedule.push({ id, request, repeat: k + 1 });
      }
    }
  }
  return { plan, items, schedule, planSha256: sha256(raw), guide: await source('../../../AGENTS.md') };
}

export async function audit() {
  const probes = JSON.parse(await source('../../../test/fixtures/mixed-intent.json'));
  const stats = Object.fromEntries(['code', 'extraction', 'classification'].map(key =>
    [key, { eligible: 0, correct: 0, falseSelections: 0 }]));
  let unrelated = 0, rejected = 0;
  if (probes.length !== 72 || new Set(probes.map(p => p.request)).size !== probes.length) {
    throw new Error('Invalid language probes.');
  }
  for (const { request, target } of probes) {
    const topic = contract(request)?.topic ?? null;
    if (target === null) {
      unrelated++;
      if (!topic) rejected++;
    } else {
      stats[target].eligible++;
      if (topic === target) stats[target].correct++;
    }
    if (topic && topic !== target) stats[topic].falseSelections++;
  }
  return { unrelated, rejected, stats };
}

export function check(frozen, agent, index, row, tools) {
  const task = frozen.schedule[index];
  if (!task || task.id !== row.id || task.repeat !== row.repeat || typeof row.answer !== 'string' ||
      !isDeepStrictEqual(frozen.plan.runtime, row.runtime) || row.call.guide !== sha256(frozen.guide.trimEnd()) ||
      row.call.topic !== null || (row.call.developerParts ?? 0) !== (agent === 'codex' ? 3 : 0) ||
      row.call.tools !== tools || !/^[a-f0-9]{64}$/.test(tools) ||
      !isDeepStrictEqual(row.delivery, deliver(task.request, row.answer))) throw new Error('Unmatched trial ' + index);
  validateUsage(agent, row, !task.repeat);
}

export async function collect(frozen, agent, { slot, destination = file(agent) } = {}) {
  const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (version !== frozen.plan.agents[agent]) throw new Error('Different client version.');
  const header = { agent, version, planSha256: frozen.planSha256 };
  await mkdir(local, { recursive: true });
  await writeFile(destination, JSON.stringify(header) + '\n', { flag: 'wx', mode: 0o600 });
  const cwd = await mkdtemp(join(tmpdir(), 'ape-mixed-'));
  try {
    const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'LANG'];
    const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
    Object.assign(env, { HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') });
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', '--template='], { cwd, env });
    await writeFile(join(cwd, 'AGENTS.md'), frozen.guide);
    await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
    await withLocalServer(async endpoint => {
      if (!isDeepStrictEqual(await provider(endpoint), frozen.plan.runtime)) throw new Error('Different local model.');
      await waitForCold(endpoint);
      let tools;
      for (const [index, { id, repeat, request }] of frozen.schedule.entries()) {
        const result = await answer({ agent, cwd, request, endpoint, slot });
        const row = { id, repeat, ...result, delivery: deliver(request, result.answer) };
        await appendFile(destination, JSON.stringify(row) + '\n');
        tools ??= row.call.tools;
        check(frozen, agent, index, row, tools);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
        const { models } = await state.json();
        if (!state.ok || models?.length !== 1 || models[0].context_length !== codexContext ||
            models[0].digest !== frozen.plan.runtime.digest) throw new Error('Unexpected server state.');
        console.log(agent, index + 1, '/', frozen.schedule.length, result.input, result.cacheRead, result.output);
      }
      await appendFile(destination, JSON.stringify({ complete: frozen.planSha256 }) + '\n');
    }, { context: codexContext, warm: true });
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

async function main() {
  const frozen = await protocol();
  const agent = process.argv[2];
  if (agent === 'audit') return console.log(await audit());
  if (!['both', 'codex', 'claude'].includes(agent)) throw new Error('Use run.mjs audit|both|codex|claude');
  for (const client of agent === 'both' ? Object.keys(frozen.plan.agents) : [agent]) await collect(frozen, client);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
