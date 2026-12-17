import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseTurn, protocol } from '../eval/agent/collect.mjs';
import { localModel } from '../eval/agent/runtime.mjs';

async function fixture(name) {
  const path = new URL('../eval/agent/' + name + '.json', import.meta.url);
  const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  return { data: JSON.parse(text), hash: createHash('sha256').update(text).digest('hex') };
}

test('frozen plan and held-out suite agree on hashes, workload sizes and grading fields', async () => {
  const { plan, planSha256, items } = await protocol();
  const manifest = await fixture('plan');
  const suite = await fixture('heldout');
  assert.equal(planSha256, manifest.hash);
  assert.deepEqual(plan, manifest.data);
  assert.equal(plan.suiteSha256, suite.hash);
  assert.deepEqual(items, suite.data);
  assert.deepEqual(plan.workloads, ['code', 'extraction', 'classification', 'writing']);
  assert.equal(new Set(items.map(t => t.id)).size, items.length);
  assert.equal(new Set(items.map(t => t.request.trim())).size, items.length);
  for (const workload of plan.workloads) {
    assert.equal(items.filter(t => t.workload === workload).length, plan.tasksPerWorkload);
    assert.ok(plan.scoring[workload].trim());
  }
  for (const item of items) {
    assert.ok(item.id.trim() && item.id !== 'warmup' && item.request.trim());
    if (item.workload === 'code') {
      assert.ok(item.tests.length >= 5);
      for (const pair of item.tests) assert.deepEqual(Object.keys(pair).sort(), ['expected', 'input']);
    } else if (item.workload === 'classification') {
      assert.ok(item.expected.trim());
    } else if (item.workload === 'extraction') {
      assert.equal(Object.getPrototypeOf(item.expected), Object.prototype);
    } else {
      assert.equal(item.rubric.length, 4);
      assert.ok(item.rubric.every(criterion => criterion.trim()));
    }
  }
});

test('one warmup precedes all repeat rotations and only requests go on the schedule', async () => {
  const { plan, schedule, items } = await protocol();
  const { repeats, workloads, tasksPerWorkload } = plan;
  assert.ok(repeats > 1 && plan.uses > 0);
  assert.equal(schedule.length, 1 + repeats * items.length);
  assert.deepEqual(schedule[0], { id: 'warmup', repeat: 0, request: plan.warmup });
  for (let index = 0; index < repeats; index++) {
    const start = 1 + index * items.length;
    const round = schedule.slice(start, start + items.length);
    assert.deepEqual(round.map(row => row.id).sort(), items.map(item => item.id).sort());
    for (const [i, row] of round.entries()) {
      const workload = workloads[(i + index) % workloads.length];
      const taskIndex = (Math.floor(i / workloads.length) + index) % tasksPerWorkload;
      const item = items.filter(t => t.workload === workload)[taskIndex];
      assert.deepEqual(row, { id: item.id, repeat: index + 1, request: item.request });
    }
  }
});

test('fresh experiments share the controls and never reuse a held-out request', async () => {
  const base = await protocol();
  const seen = new Set(base.items.map(item => item.request.trim()));
  for (const suite of ['replication', 'json']) {
    const { items, plan, schedule, planSha256 } = await protocol(suite);
    const manifest = await fixture(suite + '-plan');
    assert.equal(planSha256, manifest.hash);
    assert.equal(manifest.data.basePlanSha256, base.planSha256);
    for (const key of ['runtime', 'agents', 'rates', 'repeats', 'uses', 'target', 'scoring', 'conditions']) {
      assert.deepEqual(plan[key], base.plan[key]);
    }
    assert.equal(schedule.length, 1 + 3 * (suite === 'json' ? 10 : 12));
    for (const item of items) {
      const request = item.request.trim();
      assert.ok(request && !seen.has(request));
      seen.add(request);
      assert.deepEqual(schedule.filter(t => t.id === item.id).map(t => t.repeat), [1, 2, 3]);
      if (item.workload === 'extraction') assert.equal(Object.getPrototypeOf(item.expected), Object.prototype);
      if (item.workload === 'classification') assert.ok(item.expected.trim());
      if (item.workload === 'code') assert.ok(item.tests.length >= 5);
      if (item.workload === 'writing') assert.equal(item.rubric.length, 4);
    }
  }
  await assert.rejects(protocol('other'), /Unknown suite/);
});

const message = text => ({ type: 'item.completed', item: { type: 'agent_message', text } });
const completed = counts => ({ type: 'turn.completed', usage: {
  input_tokens: 30, cached_input_tokens: 10, output_tokens: 8, ...counts,
} });
const codex = (...events) => parseTurn('codex', events.map(e => JSON.stringify(e)).join('\r\n') + '\r\n');
const claude = (counts, fields = {}) => parseTurn('claude', JSON.stringify({
  type: 'result', subtype: 'success', is_error: false, result: 'answer', num_turns: 1,
  usage: { input_tokens: 20, cache_read_input_tokens: 10, cache_creation_input_tokens: 4,
    output_tokens: 8, ...counts },
  ...fields,
}));

test('Codex subtracts cache hits once and ignores non-answer events', () => {
  const row = codex({ type: 'turn.started' }, message('part one'),
    { type: 'item.completed', item: { type: 'reasoning', text: 'omit' } },
    message('part two'), completed());
  assert.deepEqual(row, {
    answer: 'part one\npart two', input: 20, output: 8, cacheRead: 10, cacheWrite: 0, extraCost: 0,
  });
  assert.equal(codex(message('ok'), completed({ cached_input_tokens: 30 })).input, 0);
  // A completed turn without a message is a chargeable failed answer.
  assert.deepEqual(codex(completed()), {
    answer: '', input: 20, output: 8, cacheRead: 10, cacheWrite: 0, extraCost: 0,
  });
});

test('Claude Code reports reads and creations separately from fresh input', () => {
  assert.deepEqual(claude(), {
    answer: 'answer', input: 20, output: 8, cacheRead: 10, cacheWrite: 4, extraCost: 0,
  });
  assert.equal(claude({ cache_creation_input_tokens: undefined, cache_write_input_tokens: 6 }).cacheWrite, 6);
  assert.equal(claude({ input_tokens: 0 }).input, 0);
});

test('malformed, failed and incomplete turns never count as successful completions', () => {
  for (const name of ['codex', 'claude']) assert.throws(() => parseTurn(name, 'invalid JSON'));
  assert.throws(() => parseTurn('other', '{}'), /Unknown/);
  assert.throws(() => codex(message('incomplete')));
  assert.throws(() => codex(completed(), completed()));
  assert.throws(() => codex({ type: 'turn.failed' }, completed()));
  for (const text of [undefined, 3, {}, []]) assert.throws(() => codex(message(text), completed()));
  for (const fields of [
    { is_error: undefined }, { is_error: 0 }, { subtype: 'error_max_turns' }, { subtype: undefined },
    { is_error: true }, { type: 'error' }, { num_turns: 0 }, { num_turns: 2 },
    { result: undefined }, { result: {} }, { usage: null },
  ]) assert.throws(() => claude({}, fields));
});

test('invalid token counts and missing usage are rejected for each CLI', () => {
  for (const counts of [
    { input_tokens: '30' }, { cached_input_tokens: '10' }, { output_tokens: '8' },
    { cached_input_tokens: undefined }, { cached_input_tokens: 31 }, { cached_input_tokens: -1 },
    { output_tokens: 0 }, { output_tokens: 1.5 }, { input_tokens: 0, cached_input_tokens: 0 },
  ]) assert.throws(() => codex(message('answer'), completed(counts)));
  for (const counts of [
    { cache_read_input_tokens: undefined }, { cache_creation_input_tokens: -1 }, { input_tokens: '20' },
    { output_tokens: 0 }, { output_tokens: Number.MAX_SAFE_INTEGER + 1 },
    { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  ]) assert.throws(() => claude(counts));
});

test('local model verification checks the exact tag and digest before querying the version', async t => {
  const model = 'fixture:7b';
  const digest = 'example-digest';
  const models = [
    { name: model, digest }, { name: 'incomplete' }, { name: 'other:cloud', digest },
    { name: 'backend', digest, remote_host: 'external' }, { name: 'alias', digest, remote_model: 'other' },
  ];
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    const prefix = 'http://127.0.0.1:11434/api/';
    assert.ok(url === prefix + 'tags' || url === prefix + 'version');
    requests.push(url.slice(prefix.length));
    return Response.json(url.endsWith('/tags') ? { models } : { version: 'fixture-version' });
  });
  for (const tag of ['fixture', 'missing', 'incomplete', 'other:cloud', 'backend', 'alias']) {
    await assert.rejects(localModel(tag), /locally installed/);
  }
  assert.ok(requests.every(path => path === 'tags'));
  assert.deepEqual(await localModel(model), { model, digest, ollama: 'fixture-version' });
  assert.deepEqual(requests.slice(-2), ['tags', 'version']);
});

test('local model verification fails if the local service is unavailable', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  await assert.rejects(localModel('fixture:7b'), /unavailable/);
});
