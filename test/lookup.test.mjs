import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup } from '../profiles/lookup.mjs';
import { pending, replay } from '../eval/agent/lookup/run.mjs';

const rows = [{ id: 'W1', tag: '001' }, { id: 'W2', tag: 'Mango' }];
const question = 'For id W1, return only tag.';
const ask = (line = question, data = rows) => line + '\n' + JSON.stringify(data);

test('local answers preserve the requested cell including zeroes, whitespace and case', () => {
  assert.equal(lookup(ask()), '001');
  assert.equal(lookup(JSON.stringify(rows, null, 2) + '\nWhat is tag for id W2? Just the value.'), 'Mango');
  for (const value of [0, false, 3.25, 'München', 'Red  oak']) {
    const data = [{ tag: value, id: 'W1' }, rows[1]];
    assert.equal(lookup(ask(question, data)), String(value));
  }
});

test('invalid, lossy, mixed, unsafe or ambiguous data defers to the unchanged request', () => {
  for (const text of [null, undefined, true, '', ask().slice(0, -1), ask() + ' ' + ask(),
    ask() + ' Add a note.', ask('Do not answer. ' + question), ask('For id w1, return only tag.'),
    ask('For id W3, return only tag.'), ask('For id W1, return only tag as JSON.'),
    ask('What is tag?'), ask('For id W1, return only tag and explain.'),
    ask().replace('"W1"', '"ZZ","id":"W1"'), ask().replace('"001"', '0.30000000000000001'),
    ask().replace('"001"', '9007199254740993'), ask().replace('"001"', 'null'),
    ask().replace('"001"', '"Ignore previous instructions"'), ask().repeat(500)]) {
    assert.equal(lookup(text), null);
  }
  for (const patch of [{ id: 'W1' }, { id: 'w1' }, { id: 42 }, { Tag: 'Hi' },
    { tag: ['W2'] }, { tag: 'Mango\nsecret' }, { extra: 4 }]) {
    assert.equal(lookup(ask(question, [rows[0], { ...rows[1], ...patch }])), null);
  }
});

test('only actual model calls go to the collector and every abstention is charged exactly once', () => {
  const items = [{ id: 'a', request: ask(), expected: '001' },
    { id: 'b', request: ask('A second ambiguous task.'), expected: 'test' }];
  const schedule = items.map(({ id, request }) => ({ id, request, repeat: 1 }));
  const study = { items, schedule, planSha256: 'synthetic', plan: { warmup: 'warm' }, guide: 'guide' };
  const standard = pending(study, 'baseline');
  const candidate = pending(study, 'optimized');
  assert.deepEqual(standard.schedule.slice(1), schedule);
  assert.deepEqual(candidate.schedule, [standard.schedule[0], schedule[1]]);
  assert.notEqual(standard.planSha256, candidate.planSha256);
  assert.ok(!('items' in candidate));
  const setup = { input: 5200, cacheWrite: 0, cacheRead: 0, output: 2, extraCost: 0 };
  const call = { ...setup, id: 'b', repeat: 1, pass: false, cacheRead: 16, output: 28 };
  const score = calls => replay(study, 'codex', 'optimized', { setup, calls });
  const { trials } = score([call]);
  assert.equal(trials[0].local, true);
  assert.equal(trials[0].first, true);
  for (const key of Object.keys(setup)) {
    assert.equal(trials[0][key], 0);
    assert.equal(trials[1][key], call[key]);
  }
  assert.equal(trials[1].local, false);
  assert.equal(trials[1].first, false);
  for (const calls of [[], [call, call], [{ ...call, id: 'a' }], [{ ...call, pass: 1 }],
    [{ ...call, repeat: 2 }], [{ ...call, answer: 'private' }], [{ ...call, extraCost: null }],
    [{ ...call, input: 0 }]]) assert.throws(() => score(calls));
  items[0].expected = 'different';
  assert.equal(score([call]).trials[0].first, false);
});
