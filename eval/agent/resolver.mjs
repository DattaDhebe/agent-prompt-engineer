import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { automaticJSON } from '../../profiles/raw-json.mjs';
import { readText, sha256 } from '../run.mjs';
import { local } from './collect.mjs';
import { validateUsage } from './delivery/run.mjs';
import { readCalls } from './mixed/report.mjs';
import { collect } from './mixed/run.mjs';
import { compareWorkloads } from './report.mjs';

const units = ['input', 'cacheRead', 'cacheWrite', 'output', 'extraCost'];
const usage = row => Object.fromEntries(units.map(k => [k, row[k]]));
const zero = Object.fromEntries(units.map(k => [k, 0]));
const arms = ['baseline', 'optimized'];

function fields(obj, names) {
  if (!obj || Array.isArray(obj) || !isDeepStrictEqual(Object.keys(obj).sort(), [...names].sort())) {
    throw new Error('Unexpected fields in public record.');
  }
}

// The scorer receives only a pure resolver and the locations of frozen public inputs.
// It never passes tasks, expected answers or the schedule into the resolver.
export function studyRunner({ root, resolve, prefix, panel, eligible, unrelated }) {
  const source = name => readText(new URL(name, root));
  const file = (agent, arm) => join(local, prefix + '-' + agent + '-' + arm + '.jsonl');

  async function protocol() {
    const text = await source('plan.json');
    const { sources, tasksPerWorkload } = JSON.parse(text);
    for (const [name, hash] of Object.entries(sources)) {
      if (sha256(await source(name)) !== hash) throw new Error('Changed study input ' + name);
    }
    const plan = { ...JSON.parse(await source('../plan.json')), workloads: ['extraction'],
      tasksPerWorkload, suiteSha256: sources['tasks.json'] };
    const items = JSON.parse(await source('tasks.json')).map(t => ({ ...t, workload: 'extraction' }));
    if (items.length !== tasksPerWorkload || new Set(items.map(t => t.request)).size !== items.length ||
        items.some((t, i) => t.id !== prefix + '-' + String(i + 1).padStart(2, '0') || !t.request?.trim() ||
          typeof t.expected !== 'string' || !t.expected || t.expected.trim() !== t.expected)) throw new Error('Invalid cases.');
    const schedule = [];
    for (let k = 0; k < plan.repeats; k++) {
      for (let i = 0; i < items.length; i++) {
        const { id, request } = items[(i + k) % items.length];
        schedule.push({ id, repeat: k + 1, request });
      }
    }
    return { plan, items, schedule, guide: await source('../../../AGENTS.md'), planSha256: sha256(text) };
  }

  async function audit() {
    const probes = JSON.parse(await source(panel));
    if (probes.length !== eligible + unrelated || new Set(probes.map(t => t.request)).size !== probes.length ||
        probes.filter(t => t.expected === null).length !== unrelated ||
        probes.some(t => !t.request?.trim() || (t.expected !== null && typeof t.expected !== 'string'))) {
      throw new Error('Invalid language panel.');
    }
    const intent = { answered: 0, wrong: 0, falseSelections: 0, eligible, unrelated };
    for (const { request, expected } of probes) {
      const value = resolve(request);
      if (value === null) continue;
      if (expected === null) intent.falseSelections++;
      else if (value !== expected) intent.wrong++;
      else intent.answered++;
    }
    return intent;
  }

  // The collector only sees pending tasks and never receives an answer key.
  function pending({ plan, planSha256, guide, schedule }, arm) {
    if (!arms.includes(arm)) throw new Error('Expected a comparison arm.');
    const calls = schedule.filter(t => arm === 'baseline' || resolve(t.request) === null);
    return { plan, guide, planSha256: sha256(planSha256 + '\n' + arm),
      schedule: [{ id: 'warmup', request: plan.warmup, repeat: 0 }, ...calls] };
  }

  async function record(study, agent) {
    const result = {};
    for (const arm of arms) {
      const { toolsHash, warmup, trials } = await readCalls(pending(study, arm), agent, file(agent, arm));
      result.toolsHash ??= toolsHash;
      if (toolsHash !== result.toolsHash) throw new Error('Tool definitions changed.');
      const calls = trials.map(({ id, repeat, answer, ...row }) => {
        const { request, expected } = study.items.find(t => t.id === id);
        return { id, repeat, ...usage(row), pass: automaticJSON(request, answer).trim() === expected };
      });
      result[arm] = { setup: usage(warmup), calls };
    }
    return result;
  }

  // Recompute every local answer from the frozen inputs. The public file
  // contains only model usage, pass flags and identity information.
  function replay(study, agent, arm, block) {
    fields(block, ['setup', 'calls']);
    fields(block.setup, units);
    validateUsage(agent, block.setup, true);
    if (!arms.includes(arm) || !Array.isArray(block.calls)) throw new Error('Invalid call list.');
    let next = 0;
    const trials = study.schedule.map(({ request, id, repeat }) => {
      const text = arm === 'optimized' ? resolve(request) : null;
      if (text !== null) {
        const pass = text === study.items.find(t => t.id === id).expected;
        return { id, repeat, ...zero, first: pass, success: pass, local: true };
      }
      const call = block.calls[next++];
      fields(call, ['id', 'repeat', ...units, 'pass']);
      if (call.id !== id || call.repeat !== repeat || typeof call.pass !== 'boolean') throw new Error('Unexpected inference.');
      validateUsage(agent, call, false);
      return { id, repeat, ...usage(call), first: call.pass, success: call.pass, local: false };
    });
    if (block.calls.length !== next) throw new Error('Uncharged call.');
    return { setup: block.setup, trials };
  }

  async function verify(study, data) {
    fields(data, ['planSha256', 'agents']);
    fields(data.agents, Object.keys(study.plan.agents));
    if (data.planSha256 !== study.planSha256) throw new Error('Different study.');
    const intent = await audit();
    const results = { observed: {}, cold: {} };
    for (const [agent, run] of Object.entries(data.agents)) {
      fields(run, ['toolsHash', ...arms]);
      if (typeof run.toolsHash !== 'string' || !/^[a-f0-9]{64}$/.test(run.toolsHash)) throw new Error('Invalid tools.');
      const baseline = replay(study, agent, 'baseline', run.baseline);
      const optimized = replay(study, agent, 'optimized', run.optimized);
      const original = baseline.trials;
      const resolved = optimized.trials.filter(t => t.local);
      for (const [mode, view] of Object.entries(results)) {
        const reports = compareWorkloads(study, { baseline, optimized }, mode === 'cold');
        const r = reports.extraction;
        r.resolved = resolved.length;
        r.localErrors = resolved.filter(t => !t.success).length;
        r.localGains = optimized.trials.filter((t, i) => t.local && t.first && !original[i].first).length;
        r.otherGains = optimized.trials.filter((t, i) => !t.local && t.first && !original[i].first).length;
        r.otherLosses = optimized.trials.filter((t, i) => !t.local && !t.first && original[i].first).length;
        if (r.localErrors || intent.wrong || intent.falseSelections) r.reasons.push('A local answer failed a check.');
        if (!r.resolved || !intent.answered) r.reasons.push('No verified local coverage.');
        if (r.reasons.length) r.meetsTarget = false;
        view[agent] = reports;
      }
    }
    return { intent, results };
  }

  async function published() {
    return verify(await protocol(), JSON.parse(await source('results.json')));
  }

  async function main() {
    const [action, agent, arm] = process.argv.slice(2);
    if (action === 'verify') return console.log(JSON.stringify(await published(), null, 2));
    const study = await protocol();
    if (action === 'audit') return console.log(await audit(), 'Model calls per optimized block including warmup',
      pending(study, 'optimized').schedule.length);
    if (action === 'collect') {
      const order = [['codex', 'baseline'], ['codex', 'optimized'], ['claude', 'optimized'], ['claude', 'baseline']];
      const blocks = !agent && !arm ? order : order.filter(([a, b]) => a === agent && b === arm);
      if (!blocks.length) throw new Error('Choose a client and arm.');
      for (const [client, name] of blocks) {
        console.log(client, name);
        await collect(pending(study, name), client, { destination: file(client, name) });
      }
      return;
    }
    if (action !== 'score') throw new Error('Use run.mjs audit|collect|score|verify.');
    const data = { planSha256: study.planSha256, agents: {} };
    for (const client of Object.keys(study.plan.agents)) data.agents[client] = await record(study, client);
    const { results } = await verify(study, data);
    await writeFile(join(local, prefix + '-results.local.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    for (const [client, { extraction: r }] of Object.entries(results.observed)) {
      console.log(client, r.baseline.first, r.optimized.first, r.resolved, r.localErrors, r.savings, r.meetsTarget);
    }
  }

  return { protocol, audit, pending, replay, verify, published, main };
}
