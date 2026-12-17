import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { assess, blind } from '../report.mjs';
import { compare } from '../brief/report.mjs';
import { expectedHeader } from '../prefix/run.mjs';
import { reviewPanel, majority, price } from '../prefix/report.mjs';
import { rejectionMonitor } from '../../../profiles/rejection.mjs';
import { role } from './client.mjs';
import { checkUsage, units, usage, source, protocol, readBlock } from './run.mjs';

const json = value => JSON.stringify(value, null, 2) + '\n';
const forms = [1, 2, 3].map(i => join(local, 'retry-review-' + i + '.local.json'));
const arms = ['baseline', 'optimized'];
const header = (study, b) => ({
  ...expectedHeader(study, b), toolsHash: study.tools[b.agent].toolsHash,
  developerParts: study.tools[b.agent].developerParts, modelDigest: study.models.small.digest,
});

export async function record(study, runs, panel) {
  const blocks = [];
  const sample = row => ({ ...usage(row), status: row.status, compact: row.call.compact });
  for (const [i, b] of study.blocks.entries()) {
    const { warmup, trials } = runs[i];
    const tasks = [];
    for (const { id, request } of b.schedule) {
      const item = study.items.find(t => t.id === id);
      const calls = [];
      let previous;
      for (const row of trials.filter(t => t.id === id)) {
        const { answer } = row;
        const { success } = await assess(item, answer, panel);
        const writing = item.workload === 'writing';
        const empty = !answer.trim();
        calls.push({ ...sample(row), pass: success, empty, same: !empty && answer === previous,
          ...(writing ? { review: panel.findIndex(p => p.request === request && p.answer === answer) } : {}) });
        previous = answer;
      }
      // Cross-check the production signal against exact string equality.
      const observe = rejectionMonitor();
      const responses = trials.filter(t => t.id === id);
      let warned = false;
      for (const [n, call] of calls.entries()) {
        if (observe(responses[n].answer) !== (call.same && !warned)) throw new Error('Warning mismatch.');
        warned ||= call.same;
        if (call.pass) break;
      }
      tasks.push({ id, calls });
    }
    blocks.push({ ...header(study, b), setup: sample(warmup), tasks });
  }
  return { blocks, reviews: panel.map(t => t.votes) };
}

function fields(row, keys) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !same(Object.keys(row).sort(), [...keys].sort())) throw new Error('Unexpected public fields.');
}

export function validate(study, data) {
  fields(data, ['blocks', 'reviews']);
  if (!Array.isArray(data.reviews) || !Array.isArray(data.blocks) ||
      data.blocks.length !== study.blocks.length) throw new Error('Missing blocks or reviews.');
  const votes = data.reviews.map(majority);
  const seen = new Map();
  const metered = [...units, 'compact', 'status'];
  for (const [i, b] of study.blocks.entries()) {
    const { setup, tasks, ...ids } = data.blocks[i];
    if (!same(header(study, b), ids) || !Array.isArray(tasks) || tasks.length !== b.schedule.length) {
      throw new Error('Mismatched trial header.');
    }
    fields(setup, metered);
    if (setup.compact !== false) throw new Error('Expected standard warmup.');
    checkUsage(b.agent, setup, 0, false);
    for (const [j, task] of tasks.entries()) {
      fields(task, ['id', 'calls']);
      const { id, calls } = task;
      if (b.schedule[j].id !== id || !Array.isArray(calls) || calls.length < 1 || calls.length > 3) {
        throw new Error('Unexpected task or attempt count.');
      }
      const writing = study.items.find(t => t.id === id).workload === 'writing';
      if (writing ? calls.length !== 3 : (calls.length < 3 && !calls.at(-1).pass) ||
          calls.slice(0, -1).some(t => t.pass)) throw new Error('Incorrect stopping point.');
      for (const [k, call] of calls.entries()) {
        fields(call, [...metered, 'pass', 'same', 'empty', ...(writing ? ['review'] : [])]);
        const prev = calls[k - 1];
        if (call.compact !== (role(b.arm, k + 1) === 'compact') ||
            [call.pass, call.same, call.empty].some(v => typeof v !== 'boolean') ||
            (call.empty && call.pass) || (call.status.endsWith('exit') && !call.empty) ||
            (call.same && (!prev || call.empty || prev.empty || prev.pass !== call.pass))) {
          throw new Error('Inconsistent role, grade or equality.');
        }
        checkUsage(b.agent, call, k + 1, call.compact);
        if (writing) {
          const key = call.review;
          if (!Number.isSafeInteger(key) || key < 0 || key >= votes.length ||
              (seen.has(key) && seen.get(key) !== id) || (votes[key] === '1111') !== call.pass ||
              call.same !== (!call.empty && key === prev?.review)) throw new Error('Invalid writing vote.');
          seen.set(key, id);
        }
      }
    }
  }
  if (seen.size !== votes.length) throw new Error('Unused votes.');
}

function outcomes(rows, arm, rates) {
  const group = rows.filter(t => t.arm === arm);
  const count = fn => group.filter(fn).length;
  const pair = group.filter(t => !t.first && !t.calls[1].pass);
  function subset(equal) {
    const selected = pair.filter(t => t.calls[1].same === equal);
    const thirds = selected.map(t => t.calls[2]);
    return { sequences: thirds.length, distinct: new Set(selected.map(t => t.id)).size,
      recovered: thirds.filter(t => t.pass).length, repeated: thirds.filter(t => t.same).length,
      cost: thirds.some(t => t.status === 'unknown-exit') ? null : thirds.reduce((n, t) => n + price(t, rates), 0) };
  }
  return {
    tasks: group.length, calls: group.reduce((n, t) => n + t.calls.length, 0),
    first: count(t => t.first), second: count(t => !t.first && t.calls[1].pass),
    third: count(t => !t.first && !t.calls[1].pass && t.calls[2].pass),
    failed: count(t => !t.success), identical: subset(true), other: subset(false),
    exits: group.flatMap(t => t.calls).filter(t => t.status.endsWith('exit')).length,
  };
}

function comparison(plan, ids, rows, costs) {
  const detail = Object.fromEntries(arms.map(a => [a, outcomes(rows, a, plan.rates)]));
  if (rows.some(t => t.calls.some(c => c.status === 'unknown-exit'))) {
    const summary = group => Object.fromEntries(arms.map(arm => {
      const list = group.filter(t => t.arm === arm);
      return [arm, { attempts: list.length, first: list.filter(t => t.first).length,
        success: list.filter(t => t.success).length, costPerSuccess: null }];
    }));
    return { ...summary(rows), detail, savings: null, inconclusive: true, meetsTarget: false,
      reasons: ['Unknown usage.'], byRepeat: costs.map((_, i) => ({ ...summary(rows.filter(t => t.repeat === i + 1)),
        repeat: i + 1, savings: null, meetsTarget: false })) };
  }
  const result = compare({ ...plan, ids }, rows, costs);
  for (const r of [result, ...result.byRepeat]) {
    if (r.optimized.success < r.baseline.success) {
      r.meetsTarget = false;
      r.reasons.push('Eventual success declined.');
    }
  }
  if (result.byRepeat.some(r => r.optimized.success < r.baseline.success)) {
    result.reasons.push('Eventual success declined in a repeat.');
  }
  result.meetsTarget &&= result.byRepeat.every(r => r.meetsTarget);
  const pooled = result.savings !== null && result.savings >= 0.3 &&
    result.optimized.first >= result.baseline.first && result.optimized.success >= result.baseline.success;
  result.inconclusive ||= result.byRepeat.some(r => r.meetsTarget !== pooled);
  return { ...result, detail };
}

function summarize(study, data, rates, stop) {
  const { plan, items } = study;
  return Object.fromEntries(Object.keys(plan.agents).map(agent => {
    const rows = [];
    const costs = Array.from({ length: plan.repeats }, () => ({}));
    for (const { repeat, setup, tasks, arm } of data.blocks.filter(t => t.agent === agent)) {
      costs[repeat - 1][arm] = price(setup, rates);
      for (const { id, calls: all } of tasks) {
        const pass = all.findIndex(t => t.pass);
        const calls = stop && pass >= 0 ? all.slice(0, pass + 1) : all;
        const charges = Object.fromEntries(units.map(key => [key, calls.reduce((n, t) => n + t[key], 0)]));
        rows.push({ ...charges, id, arm, repeat, calls, topic: calls.some(t => t.compact) ? 'retry' : null,
          first: all[0].pass, success: pass >= 0 });
      }
    }
    return [agent, Object.fromEntries(plan.workloads.map(topic => {
      const ids = items.filter(t => t.workload === topic).map(t => t.id);
      return [topic, comparison({ repeats: plan.repeats, uses: plan.uses, rates }, ids,
        rows.filter(t => ids.includes(t.id)), costs)];
    }))];
  }));
}

export function verify(study, data) {
  validate(study, data);
  const rates = study.plan.rates;
  const cold = { ...rates, cacheRead: rates.input, cacheWrite: rates.input };
  const results = { observed: summarize(study, data, rates, false), cold: summarize(study, data, cold, false) };
  const stopped = { observed: summarize(study, data, rates, true), cold: summarize(study, data, cold, true) };
  const qualifies = Object.fromEntries(Object.keys(study.plan.agents).map(agent => [agent,
    [results, stopped].every(view => Object.values(view).every(band => Object.values(band[agent])
      .every(r => r.meetsTarget && !r.inconclusive)))]));
  return { results, stopped, qualifies };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

async function main(action) {
  if (action === 'verify') return console.log(json(await published()));
  if (!['blind', 'score'].includes(action)) throw new Error('Use blind, score or verify.');
  const study = await protocol();
  const runs = await Promise.all(study.blocks.map(b => readBlock(study, b)));
  const original = blind(study.items, runs);
  const save = (path, data) => writeFile(path, json(data), { flag: 'wx', mode: 0o600 });
  if (action === 'blind') {
    for (const path of forms) await save(path, original);
    return console.log('Distinct writing answers to review', original.length);
  }
  const reviews = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await record(study, runs, reviewPanel(original, reviews));
  const { results } = verify(study, data);
  await save(join(local, 'retry-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
