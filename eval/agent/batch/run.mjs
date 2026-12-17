import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { answer, provider } from '../../../local.mjs';
import { execute, groups, topic, pack, unpack } from '../../../profiles/batch.mjs';
import { automaticJSON } from '../../../profiles/raw-json.mjs';
import { codexContext } from '../../../profiles/ollama.mjs';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { executable } from '../runtime.mjs';
import { waitForCold, withLocalServer } from '../context/cold.mjs';
import { validateUsage } from '../delivery/run.mjs';

export const source = file => readText(new URL(file, import.meta.url));
const file = (agent, arm) => join(local, 'batch-' + agent + '-' + arm + '.jsonl');
const suites = ['code.json', 'facts.json', 'writing.json'];

export async function protocol() {
  const text = await source('plan.json');
  const { sources, tasksPerWorkload } = JSON.parse(text);
  for (const [name, hash] of Object.entries(sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed input ' + name);
  }
  const plan = { ...JSON.parse(await source('../plan.json')), tasksPerWorkload,
    suiteSha256: sha256(suites.map(name => sources[name]).join('\n')) };
  const items = (await Promise.all(suites.map(async name => JSON.parse(await source(name))))).flat();
  const byType = plan.workloads.map(name => items.filter(t => t.workload === name));
  if (items.length !== tasksPerWorkload * plan.workloads.length || byType.some(g => g.length !== tasksPerWorkload) ||
      new Set(items.map(t => t.id)).size !== items.length || new Set(items.map(t => t.request)).size !== items.length ||
      items.some(t => !t.request?.trim() || /[\r\n]/.test(t.request) || !/^([a-z]+)-[1-6]$/.test(t.id) ||
        (t.workload === 'code' ? !t.tests?.length : t.workload === 'writing' ? t.rubric?.length !== 4 : !t.expected))) {
    throw new Error('Invalid batch tasks.');
  }
  const baseline = [], optimized = [];
  for (let repeat = 1; repeat <= plan.repeats; repeat++) {
    for (let i = 0; i < byType.length; i++) {
      // Each submitted file is one queue. The selector sees only the text.
      const queue = byType[(i + repeat - 1) % byType.length];
      for (const task of queue) baseline.push({ ids: [task.id], repeat, topic: null });
      for (const block of groups(queue.map(t => t.request))) {
        optimized.push({ ids: block.indices.map(i => queue[i].id), repeat, topic: block.topic });
      }
    }
  }
  return { planSha256: sha256(text), plan, items, baseline, optimized, guide: await source('../../../AGENTS.md') };
}

export async function audit(study) {
  const probes = JSON.parse(await source('../../../test/fixtures/batch-intent.json'));
  const names = study.plan.workloads;
  if (probes.length !== 72 || new Set(probes.map(t => t.request)).size !== 72 ||
      probes.some(t => !t.request?.trim() || !(t.topic === null || names.includes(t.topic))) ||
      names.some(n => probes.filter(t => t.topic === n).length !== 10)) throw new Error('Invalid recognition probes.');
  const stats = Object.fromEntries(names.map(name => [name, { eligible: 10, selected: 0, falseSelections: 0 }]));
  for (const probe of probes) {
    const route = topic(probe.request);
    if (route) stats[route][route === probe.topic ? 'selected' : 'falseSelections']++;
  }
  return stats;
}

function check(study, agent, result, tools, setup = false) {
  const { runtime, call } = result;
  validateUsage(agent, result, setup);
  if (!isDeepStrictEqual(study.plan.runtime, runtime) || typeof result.answer !== 'string' || result.extraCost !== 0 ||
      call.topic !== null || call.tools !== tools || !/^[a-f0-9]{64}$/.test(tools) ||
      call.guide !== sha256(study.guide.trimEnd()) || (call.developerParts ?? 0) !== (agent === 'codex' ? 3 : 0)) {
    throw new Error('Unmatched client configuration.');
  }
}

const settings = (study, agent, arm) => ({ planSha256: study.planSha256, agent, version: study.plan.agents[agent], arm });
const texts = (study, group) => group.ids.map(id => study.items.find(item => item.id === id).request);

async function collect(study, agent, arm) {
  const header = settings(study, agent, arm);
  if (execFileSync(executable(agent), ['--version'], { windowsHide: true, encoding: 'utf8' }).trim() !== header.version) {
    throw new Error('Different client version.');
  }
  const destination = file(agent, arm);
  await mkdir(local, { recursive: true });
  await writeFile(destination, JSON.stringify(header) + '\n', { flag: 'wx', mode: 0o600 });
  const save = obj => appendFile(destination, JSON.stringify(obj) + '\n');
  const cwd = await mkdtemp(join(tmpdir(), 'ape-queue-'));
  try {
    const keys = ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'ComSpec', 'TEMP', 'TMP', 'LANG'];
    const env = Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]]));
    Object.assign(env, { HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') });
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', '--template='], { cwd, env, windowsHide: true });
    await writeFile(join(cwd, 'AGENTS.md'), study.guide);
    await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
    await withLocalServer(async endpoint => {
      if (!isDeepStrictEqual(await provider(endpoint), study.plan.runtime)) throw new Error('Model changed.');
      await waitForCold(endpoint);
      let tools, index = -1;
      async function call(request) {
        const result = await answer({ agent, cwd, request, endpoint });
        await save({ index, hash: sha256(request), result });
        tools ??= result.call.tools;
        check(study, agent, result, tools, index < 0);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) });
        const { models } = await state.json();
        if (!state.ok || models?.length !== 1 || models[0].context_length !== codexContext ||
            models[0].digest !== study.plan.runtime.digest) throw new Error('Model residency changed.');
        return result;
      }
      await call(study.plan.warmup);
      for (const group of study[arm]) {
        index++;
        const { calls } = await execute(texts(study, group), call);
        console.log(agent, arm, index + 1, '/', study[arm].length, 'calls', calls.length);
      }
      await save({ complete: study.planSha256 });
    }, { context: codexContext, warm: true });
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

// Reconstruct every request and all fallback decisions. Never accept a saved
// selection or remove a charged call from a malformed group.
export async function readBlock(study, agent, arm) {
  const rows = (await readText(file(agent, arm))).trimEnd().split('\n').map(t => JSON.parse(t));
  if (!isDeepStrictEqual(rows.shift(), settings(study, agent, arm)) ||
      rows.pop()?.complete !== study.planSha256) throw new Error('Incomplete block.');
  const toolsHash = rows[0].result.call.tools;
  function take(index, request) {
    const row = rows.shift();
    if (row?.index !== index || row.hash !== sha256(request)) throw new Error('Unexpected call order.');
    check(study, agent, row.result, toolsHash, index < 0);
    return row.result;
  }
  const setup = take(-1, study.plan.warmup);
  const trials = [], batches = [];
  for (const [i, group] of study[arm].entries()) {
    const requests = texts(study, group);
    const first = take(i, pack(requests));
    const parsed = unpack(requests, first.answer);
    const calls = parsed ? [first] : [first, ...requests.map(text => take(i, text))];
    const replies = parsed ?? calls.slice(1).map(c => c.answer);
    const members = group.ids.map((id, j) => ({
      id, repeat: group.repeat, answer: automaticJSON(requests[j], replies[j]),
    }));
    trials.push(...members);
    batches.push({ ...group, calls, fallback: !parsed, members });
  }
  if (rows.length) throw new Error('Unexpected extra inference.');
  return { toolsHash, developerParts: setup.call.developerParts ?? 0, setup, trials, batches };
}

async function main() {
  const study = await protocol();
  const [agent, arm] = process.argv.slice(2);
  if (agent === 'audit') {
    console.log(await audit(study));
    for (const name of study.plan.workloads) {
      const selected = study.optimized.filter(g => g.repeat === 1 && g.topic === name);
      console.log(name, selected.map(g => g.ids.length));
    }
    return;
  }
  const order = [['codex', 'baseline'], ['codex', 'optimized'], ['claude', 'optimized'], ['claude', 'baseline']];
  const blocks = agent === 'both' && !arm ? order : order.filter(([a, b]) => a === agent && b === arm);
  if (!blocks.length) throw new Error('Use run.mjs audit|both or run.mjs codex|claude baseline|optimized');
  for (const pair of blocks) await collect(study, ...pair);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
