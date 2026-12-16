import assert from 'node:assert/strict';
import test from 'node:test';
import { benchmark, createClient, formatReport, matches, parseCases, readText } from '../eval/run.mjs';

const cases = [
  { id: 'status', request: 'Give the status.', expected: 'open' },
  { id: 'count', request: 'Count as JSON.', expected: { n: 3 } },
];
const installed = { name: 'demo:latest', digest: 'test-digest' };
const reply = (content, input, output) => ({
  message: { content }, prompt_eval_count: input, eval_count: output, done: true, done_reason: 'stop',
});

function stubOllama(t, replies, models = [installed]) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error');
    const api = 'http://127.0.0.1:11434/api/';
    if (url === api + 'tags') return Response.json({ models });
    if (url === api + 'version') return Response.json({ version: 'test' });
    assert.equal(url, api + 'chat');
    assert.equal(options.method, 'POST');
    calls.push(JSON.parse(options.body));
    return Response.json(replies.shift());
  });
  return calls;
}

test('scores trimmed text or a full JSON object, preserving types and array order', () => {
  assert.ok(matches(' open\n', 'open'));
  assert.ok(!matches('Open', 'open'));
  assert.ok(!matches('Status: open', 'open'));
  assert.ok(matches('{"b": [2,1], "a": null}', { a: null, b: [2, 1] }));
  assert.ok(!matches('{"b":[1,2]}', { b: [2, 1] }));
  for (const answer of ['{"n":"3"}', '{"n":3,"extra":1}', 'Result: {"n":3}', 'null']) {
    assert.ok(!matches(answer, { n: 3 }));
  }
});

test('rejects empty, malformed or duplicate cases before inference', () => {
  const [valid] = cases;
  for (const invalid of [[], {}, [null], [valid, valid], [{ ...valid, request: ' ' }],
    [{ ...valid, id: '' }], [{ ...valid, expected: null }], [{ ...valid, expected: [] }]]) {
    assert.throws(() => parseCases(JSON.stringify(invalid)));
  }
});

test('bundled cases and instructions are valid and readable outside the repo root', async () => {
  const fixture = await readText(new URL('../eval/cases.json', import.meta.url));
  const instructions = await readText(new URL('../AGENTS.md', import.meta.url));
  assert.ok(parseCases(fixture).length);
  assert.ok(instructions.trim());
  assert.ok(!instructions.includes('\r\n'));
});

test('isolates the system instruction and totals all reported tokens, including failed answers', async t => {
  const calls = stubOllama(t, [
    reply('open', 10, 2), reply('open', 20, 2),
    reply('Answer: 3', 20, 40), reply('{"n":3}', 30, 5),
  ]);
  const report = await benchmark('demo', JSON.stringify(cases), 'Be brief.');
  assert.equal(calls.length, 4);
  for (const [index, item] of cases.entries()) {
    const user = { role: 'user', content: item.request };
    const options = { model: installed.name, ...report.settings };
    assert.deepEqual(calls[index * 2], { ...options, messages: [user] });
    assert.deepEqual(calls[index * 2 + 1], {
      ...options, messages: [{ role: 'system', content: 'Be brief.' }, user],
    });
  }
  assert.equal(report.settings.options.temperature, 0);
  assert.equal(report.settings.options.seed, 42);
  assert.equal(report.settings.think, false);
  assert.equal(report.settings.truncate, false);
  assert.equal(report.digest, installed.digest);
  assert.equal(report.ollamaVersion, 'test');
  assert.match(report.casesSha256, /^[a-f0-9]{64}$/);
  assert.match(report.instructionsSha256, /^[a-f0-9]{64}$/);
  assert.equal(report.cases[0].savedTokens, -10);
  assert.equal(report.cases[1].savedTokens, 25);
  assert.equal(report.cases[1].baseline.response, 'Answer: 3');
  assert.deepEqual(report.totals, {
    baseline: { correct: 1, input: 30, output: 42, total: 72 },
    guided: { correct: 2, input: 50, output: 7, total: 57 },
    savedTokens: 15, savedPercent: 20.83,
  });
  assert.match(formatReport(report), /Total for 2 .*15 \(20\.83%\)/);
});

test('never sends prompts to missing or remote models', async t => {
  const calls = stubOllama(t, [], [
    { name: 'demo:cloud' }, { name: 'demo:7b-cloud' }, { name: 'demo-cloud:latest' },
    { name: 'alias', remote_model: 'other' }, { name: 'remote', remote_host: 'other' },
  ]);
  await assert.rejects(createClient(''), /--model/);
  for (const name of ['missing', 'demo:cloud', 'demo:7b-cloud', 'demo-cloud', 'alias', 'remote']) {
    await assert.rejects(createClient(name), /installed local/);
  }
  assert.equal(calls.length, 0);
});

test('aborts instead of publishing partial results or guessing counts', async t => {
  const answer = reply('open', 20, 2);
  stubOllama(t, [
    answer, { ...answer, done_reason: 'length' }, { ...answer, prompt_eval_count: undefined },
    { ...answer, eval_count: -1 }, { ...answer, prompt_eval_count: 4096 }, { error: 'out of memory' },
  ]);
  const run = () => benchmark('demo', JSON.stringify(cases), 'Be brief.');
  await assert.rejects(run(), /Case status: Incomplete generation/);
  await assert.rejects(run(), /token counts/);
  await assert.rejects(run(), /token counts/);
  await assert.rejects(run(), /Context length/);
  await assert.rejects(run(), /out of memory/);
});
