import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { rates, estimate, turnCost, trackedSession } from '../profiles/tracker.mjs';
import { runAsk } from '../ask.mjs';

const usage = { input: 100, output: 25, cacheRead: 500, cacheWrite: 40, extraCost: 0 };
const charge = 300 / 1e6;

test('meter prices fresh, cached and written tokens once at the study rates', async () => {
  const plan = JSON.parse(await readFile(new URL('../eval/agent/plan.json', import.meta.url)));
  assert.deepEqual(rates, plan.rates);
  assert.equal(estimate(usage), charge);
  assert.equal(estimate({ ...usage, extraCost: 0.75 }), charge + 0.75);
  assert.match(turnCost(usage), /\$0\.00030000/);
  for (const bad of [null, {}, { ...usage, output: 0 }, { ...usage, extraCost: Infinity },
    { ...usage, extraCost: -1 }, { ...usage, input: 0.125 }, { ...usage, cacheRead: undefined },
    { ...usage, cacheWrite: -1 }, { input: 0, cacheRead: 0, cacheWrite: 0, output: 1, extraCost: 0 }]) {
    assert.equal(estimate(bad), null);
    assert.match(turnCost(bad), /unavailable/);
  }
});

async function fixture(lines, calls = []) {
  const sent = [], messages = [], prompts = [];
  const result = await trackedSession({
    lines,
    ask: async request => { sent.push(request); return calls.length ? calls.shift() : usage; },
    log: text => messages.push(text), prompt: text => prompts.push(text),
  });
  return { sent, result, log: messages.join('\n'), prompts };
}

test('an explicit retry counts as an attempt, never another task or first pass', async () => {
  const a = '  first private value ', b = 'second private value', c = 'third private value';
  const { sent, result, log, prompts } = await fixture([a, '/pass', b, '/retry', '/retry', '/pass', c, '/fail', '/exit', a]);
  assert.deepEqual(sent, [a, b, b, b, c]);
  assert.deepEqual(result, { tasks: 3, attempts: 5, first: 1, passed: 2, unrated: 0,
    spend: charge * 5, costPerSuccess: charge * 5 / 2 });
  assert.match(log, /first pass 1\/3 · eventual pass 2\/3/);
  assert.match(log, /per success \$0\.00075000/);
  assert.doesNotMatch(JSON.stringify({ log, prompts, result }), /private value/);
});

test('rating commands never become tasks and retries require a pending answer', async () => {
  const { sent, result, log } = await fixture(['/retry', ' ', '/fail', '/pass', 'Question', 'mistyped', '/fail', '/retry']);
  assert.deepEqual(sent, ['Question']);
  assert.equal(result.passed, 0);
  assert.equal(result.spend, charge);
  assert.equal(result.costPerSuccess, null);
  assert.match(log, /No new request sent/);
  assert.match(log, /per success unavailable/);
});

test('an unrated last turn or missing charge prevents an incomplete price per success', async () => {
  for (const last of [[], ['/exit']]) {
    const { result, log } = await fixture(['A', '/pass', 'B', ...last]);
    assert.equal(result.unrated, 1);
    assert.equal(result.spend, charge * 2);
    assert.equal(result.costPerSuccess, null);
    assert.match(log, /1 unrated/);
    assert.match(log, /first pass 1\/1 · eventual pass 1\/1 · 1 unrated/);
  }
  const retry = await fixture(['A', '/retry', '/exit']);
  assert.match(retry.log, /first pass 0\/1 · eventual pass unrated · 1 unrated/);
  const { result } = await fixture(['A', '/pass', 'B', '/retry', '/pass'], [usage, null, usage]);
  assert.equal(result.spend, null);
  assert.equal(result.costPerSuccess, null);
  assert.equal(result.first, 1);
  assert.equal(result.passed, 2);
});

test('client errors invalidate prices, include the failed attempt and propagate', async () => {
  const messages = [];
  await assert.rejects(trackedSession({
    lines: ['first', '/pass', 'second'], log: text => messages.push(text), prompt() {},
    async ask(request) {
      if (request === 'second') throw new Error('Client interrupted');
      return usage;
    },
  }), /Client interrupted/);
  assert.match(messages.at(-2), /Tasks 2 · calls 2 · first pass 1\/2/);
  assert.match(messages.at(-1), /total unavailable · per success unavailable/);
});

test('the launcher rejects duplicate flags and arbitrary model arguments before opening a session', async () => {
  for (const flags of [['--4b', '--4b'], ['--track', '--track'], ['--full', '--full'], ['--model', 'remote']]) {
    await assert.rejects(runAsk(['codex', ...flags]), /Usage: node ask.mjs codex\|claude \[--full\] \[--4b\] \[--track\]/);
  }
});
