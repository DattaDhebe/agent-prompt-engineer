import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol, source } from '../eval/agent/steady/run.mjs';
import { decision } from '../eval/agent/steady/audit.mjs';
import { published } from '../eval/agent/steady/evidence.mjs';
import { selectSteady } from '../profiles/steady.mjs';
import { typedFields } from '../profiles/answer-object.mjs';

const digest = 'ff4abe6a0f47ba41dca7e7c261fe776b2fbc39443e98bcc1b28a38f0dc683fdc';
const agents = ['codex', 'claude'];
const topics = ['code', 'extraction', 'classification', 'writing'];
const repeats = [1, 2, 3, 4];
const arms = ['baseline', 'optimized'];
const tokenKeys = ['input', 'output', 'cacheRead', 'cacheWrite'];
const study = await protocol();
const items = new Map(study.items.map(item => [item.id, item]));
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
const fields = (row, keys) => assert.deepEqual(Object.keys(row).sort(), [...keys].sort());
const close = (actual, expected) => {
  if (expected === null) assert.equal(actual, null);
  else assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10);
};

test('steady protocol balances four cold starts, paired project order and client order', () => {
  const { plan, blocks } = study;
  assert.equal(study.planSha256, digest);
  assert.equal(plan.repeats, 4);
  assert.equal(plan.uses, 200);
  assert.equal(plan.temperature, 0);
  assert.equal(plan.output, 2048);
  assert.equal(plan.limit, 8);
  assert.deepEqual(plan.workloads, topics);
  assert.equal(items.size, 24);
  assert.equal(blocks.length, 16);
  for (const item of items.values()) assert.equal(item.selected, selectSteady(item.request));
  for (const repeat of repeats) {
    const group = blocks.filter(b => b.repeat === repeat);
    const [first, second] = repeat % 2 ? agents : [...agents].reverse();
    assert.deepEqual(group.map(b => b.agent), [first, first, second, second]);
    const { schedule } = group[0];
    assert.deepEqual(schedule.map(t => t.id).sort(), [...items.keys()].sort());
    for (const { id, request } of schedule) assert.equal(request, items.get(id).request);
    for (const block of group) assert.deepEqual(block.schedule, schedule);
    for (const agent of agents) {
      const pair = group.filter(b => b.agent === agent);
      assert.deepEqual(pair.map(b => b.arm), agent === first ? arms : [...arms].reverse());
    }
  }
  for (const agent of agents) {
    for (const arm of arms) {
      const blocksForArm = blocks.filter(b => b.agent === agent && b.arm === arm);
      assert.deepEqual(blocksForArm.map(b => items.get(b.schedule[0].id).workload), topics);
    }
  }
});

test('steady protocol recomputes the independent 96-request intent audit and deployment veto', async () => {
  const rows = JSON.parse(await source('../../../test/fixtures/steady-intent.json'));
  const requests = [...rows, ...study.items].map(t => t.request);
  assert.equal(rows.length, 96);
  assert.equal(new Set(requests).size, 120);
  const tally = {};
  let eligible = true;
  for (const topic of [...topics, null]) {
    const choices = rows.filter(r => r.topic === topic).map(r => selectSteady(r.request));
    assert.equal(choices.length, topic ? 12 : 48);
    const unchanged = choices.filter(t => t === null).length;
    const correctGuide = topic ? choices.filter(t => t === topic).length : 0;
    const wrong = choices.length - unchanged - correctGuide;
    tally[topic ?? 'controls'] = { requests: choices.length, unchanged, correctGuide, wrong };
    if (wrong || (topic && !correctGuide)) eligible = false;
  }
  assert.deepEqual(study.selection, { tally, eligible });
  const result = { results: {}, qualifies: { codex: true, claude: false } };
  const rejected = decision({ selection: { tally, eligible: false } }, result);
  assert.deepEqual(rejected.qualifies, { codex: false, claude: false });
  assert.equal(rejected.results, result.results);
});

const inline = t => !!items.get(t.id).inline;
const read = t => t.tools.some(a => a.ok && a.bytes > 0 && ['read_file', 'search'].includes(a.tool));
const edit = t => t.tools.some(a => a.ok && a.bytes > 0 && a.tool === 'write_file');

function checkPublicData(data) {
  fields(data, ['blocks', 'reviews']);
  assert.equal(data.blocks.length, study.blocks.length);
  const owners = new Map();
  for (const [i, { trials, ...header }] of data.blocks.entries()) {
    const { agent, arm, repeat, schedule } = study.blocks[i];
    assert.deepEqual(header, {
      agent, arm, repeat, planSha256: digest, version: study.plan.agents[agent],
      modelDigest: study.plan.runtime.digest, toolsHash: study.plan.toolHashes[agent],
    });
    assert.deepEqual(trials.map(t => t.id), schedule.map(t => t.id));
    for (const t of trials) {
      for (const call of t.calls) {
        fields(call, [...tokenKeys, 'extraCost']);
        assert.equal(call.extraCost, 0);
        for (const key of tokenKeys) assert.ok(Number.isSafeInteger(call[key]) && call[key] >= 0);
      }
      if (t.status === 'unmetered') {
        fields(t, ['id', 'status', 'calls', 'problem']);
        assert.ok(['tool-json', 'provider-error', 'invalid-stream', 'no-final', 'invalid-usage'].includes(t.problem));
        continue;
      }
      const item = items.get(t.id);
      const keys = ['id', 'status', 'calls', 'tools', 'grade', 'empty', 'pass'];
      if (item.workload === 'writing') {
        keys.push('review');
        const votes = data.reviews[t.review];
        assert.equal(votes.length, 3);
        for (const vote of votes) assert.match(vote, /^[01]{4}$/);
        assert.equal(t.grade, [0, 1, 2, 3].every(j => votes.filter(v => v[j] === '1').length >= 2));
        if (owners.has(t.review)) assert.equal(owners.get(t.review), t.id);
        owners.set(t.review, t.id);
      }
      if (Object.hasOwn(t, 'delivered')) {
        keys.push('delivered');
        assert.equal(t.delivered, true);
        assert.equal(arm, 'optimized');
        assert.equal(t.status, 'complete');
        assert.equal(t.empty, false);
        assert.equal(item.workload, 'extraction');
        assert.equal(item.selected, 'extraction');
        assert.ok(typedFields(item.request));
      }
      fields(t, keys);
      for (const action of t.tools) fields(action, ['tool', 'ok', 'bytes']);
      const consulted = item.workload === 'code' ? edit(t) : inline(t) || read(t);
      assert.equal(t.pass, t.status === 'complete' && t.grade && consulted);
    }
  }
  assert.equal(owners.size, data.reviews.length);
  assert.equal(data.blocks.flatMap(b => b.trials).length, 384);
}

function cost(calls, rates) {
  return sum(calls, 'extraCost') + tokenKeys.reduce((n, k) => n + sum(calls, k) * rates[k], 0) / 1e6;
}

function checkArm(total, trials, rates, arm, raw) {
  const passes = t => t.pass && !(raw && t.delivered);
  const selected = t => items.get(t.id).selected !== null;
  const active = arm === 'optimized' ? trials.filter(selected) : [];
  const known = trials.filter(t => t.status !== 'unmetered');
  const unknown = trials.length - known.length;
  const first = trials.filter(passes).length;
  const calls = trials.flatMap(t => t.calls);
  const starts = trials.map(t => t.calls[0]);
  const actions = known.flatMap(t => t.tools);
  const spend = cost(calls, rates);
  assert.equal(total.attempts, trials.length);
  assert.equal(total.first, first);
  assert.equal(total.success, first);
  assert.equal(total.firstAccuracy, first / trials.length);
  assert.equal(total.eventualAccuracy, first / trials.length);
  assert.equal(total.inline, trials.filter(inline).length);
  assert.equal(total.fileTasks, trials.length - total.inline);
  assert.equal(total.inlinePassed, trials.filter(t => inline(t) && passes(t)).length);
  assert.equal(total.filePassed, first - total.inlinePassed);
  assert.equal(total.guided, active.length);
  assert.equal(total.guidedPassed, active.filter(passes).length);
  assert.equal(total.wrong, active.filter(t => items.get(t.id).selected !== items.get(t.id).workload).length);
  assert.equal(total.unknownCalls, unknown);
  assert.equal(total.calls, calls.length);
  assert.equal(total.initialInput, starts.every(Boolean) ?
    sum(starts, 'input') + sum(starts, 'cacheRead') + sum(starts, 'cacheWrite') : null);
  assert.equal(total.tools, actions.length);
  assert.equal(total.toolFailures, actions.filter(a => !a.ok).length);
  assert.equal(total.bytes, sum(actions, 'bytes'));
  for (const key of ['complete', 'exit', 'limit', 'unmetered']) {
    assert.equal(total.statuses[key], trials.filter(t => t.status === key).length);
  }
  for (const key of ['read_file', 'list_files', 'search', 'write_file', 'check', 'invalid']) {
    assert.equal(total.toolCounts[key], actions.filter(a => a.tool === key).length);
  }
  assert.equal(total.modelReads, known.filter(read).length);
  assert.equal(total.edited, known.filter(edit).length);
  assert.equal(total.checked, known.filter(t => t.tools.some(a => a.tool === 'check')).length);
  for (const key of [...tokenKeys, 'extraCost']) assert.equal(total[key], sum(calls, key));
  assert.equal(total.setup, 0);
  assert.equal(Boolean(total.variableCostIsMinimum), unknown > 0);
  close(total.variableCost, spend);
  close(total.projectedCost, unknown ? null : study.plan.uses * spend / trials.length);
  close(total.costPerSuccess, unknown || !first ? null : spend / first);
  if (raw) return;
  assert.equal(total.delivered, trials.filter(t => t.delivered).length);
  assert.equal(total.recovered, trials.filter(t => t.delivered && t.pass).length);
  for (const key of ['selected', 'fallback']) {
    const subset = trials.filter(t => selected(t) === (key === 'selected'));
    if (!subset.length) {
      assert.equal(total[key], undefined);
      continue;
    }
    const subsetCalls = subset.flatMap(t => t.calls);
    assert.equal(total[key].attempts, subset.length);
    assert.equal(total[key].first, subset.filter(passes).length);
    assert.equal(total[key].unknown, subset.filter(t => t.status === 'unmetered').length);
    assert.equal(total[key].tokens, tokenKeys.reduce((n, k) => n + sum(subsetCalls, k), 0));
    close(total[key].spend, cost(subsetCalls, rates));
  }
}

function checkGroup(group, blocks, topic, rates, raw) {
  assert.deepEqual(group.byRepeat.map(row => row.repeat), repeats);
  let all = true;
  for (const row of [...group.byRepeat, group]) {
    const selected = blocks.filter(b => row === group || b.repeat === row.repeat);
    for (const arm of arms) {
      const trials = selected.filter(b => b.arm === arm).flatMap(b => b.trials)
        .filter(t => items.get(t.id).workload === topic);
      assert.equal(trials.length, row === group ? 24 : 6);
      checkArm(row[arm], trials, rates, arm, raw);
    }
    const { baseline: a, optimized: b } = row;
    const savings = a.costPerSuccess && b.costPerSuccess !== null ? 1 - b.costPerSuccess / a.costPerSuccess : null;
    close(row.savings, savings);
    for (const key of ['inline', 'file']) {
      assert.equal(row.losses[key], Math.max(0, a[key + 'Passed'] - b[key + 'Passed']));
    }
    const interrupted = selected.some(block => block.trials.some(t => t.status === 'unmetered'));
    const uncertain = interrupted || !b.guided || b.wrong > 0 || savings === null;
    if (uncertain) assert.equal(row.inconclusive, true);
    const meets = !uncertain && savings >= 0.3 - 8 * Number.EPSILON &&
      b.first >= a.first && !row.losses.inline && !row.losses.file;
    assert.equal(row.meetsTarget, meets && (row !== group || all));
    all &&= meets;
  }
  if (all) assert.equal(group.inconclusive, false);
  return all;
}

test('steady public evidence reconciles all 384 sessions, both prices and original reply scores', async () => {
  const data = JSON.parse(await source('evidence.json'));
  checkPublicData(data);
  const report = await published();
  const observed = study.plan.rates;
  const cold = { ...observed, cacheRead: observed.input, cacheWrite: observed.input };
  for (const view of [report, report.raw]) {
    assert.deepEqual(view.selection, study.selection);
    for (const agent of agents) {
      let eligible = study.selection.eligible;
      const blocks = data.blocks.filter(b => b.agent === agent);
      for (const [price, rates] of Object.entries({ observed, cold })) {
        for (const topic of topics) {
          const group = view.results[price][agent][topic];
          if (!checkGroup(group, blocks, topic, rates, view === report.raw)) eligible = false;
        }
      }
      assert.equal(view.qualifies[agent], eligible);
    }
  }
});
