import assert from 'node:assert/strict';
import test from 'node:test';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { terminalPrompt } from '../profiles/session.mjs';
import { rejectionMonitor, repeatNote } from '../profiles/rejection.mjs';
import { trackedSession } from '../profiles/tracker.mjs';

test('closing input during inference still applies a queued rating without prompting again', async () => {
  const lines = createInterface({ input: Readable.from(['one\n/retry\n/pass\n/exit\n']) });
  const eof = new Promise(resolve => lines.once('close', resolve));
  const log = [];
  const result = await trackedSession({ lines, prompt: terminalPrompt(lines), log: line => log.push(line),
    ask: async () => {
      await eof;
      return { delivered: 'same', input: 4, cacheRead: 0, cacheWrite: 0, output: 1, extraCost: 0 };
    } });
  assert.equal(result.attempts, 2);
  assert.equal(result.first, 0);
  assert.equal(result.passed, 1);
  assert.equal(result.unrated, 0);
  assert.equal(log.filter(line => line === repeatNote).length, 1);
});

test('only exact adjacent nonblank text matches, with one notice per monitor', () => {
  const detect = rejectionMonitor();
  for (const a of ['Yes', 'yes', 'yes ', ' Yes', 'Yes', 'no', 'Yes', '', '', null, 'Yes', ' ', 'Yes',
    'YES\r\n', 'YES\n', 'á', 'a\u0301', '\ud801', '\ud802', 'Ω']) assert.equal(detect(a), false);
  assert.equal(detect('Ω'), true);
  for (const a of ['Ω', 'X', 'X', '', 'X', 'X']) assert.equal(detect(a), false);
});

async function replay(lines, replies, advise = true) {
  const calls = [], messages = [];
  const totals = await trackedSession({ lines, advise, prompt() {}, log: text => messages.push(text),
    ask: async request => {
      calls.push(request);
      const delivered = replies[calls.length - 1];
      return { input: 70, cacheRead: 50, output: 6, cacheWrite: 0, extraCost: 0, delivered,
        answer: 'raw text with a different wrapper ' + calls.length };
    } });
  return { calls, messages, totals };
}

test('rejected delivered answers trigger advice without changing retries or prices', async () => {
  const lines = ['original', '/retry', '/retry', '/pass', 'original', '/fail', '/exit'];
  const answers = Array(4).fill('unpublished answer');
  const a = await replay(lines, answers);
  const b = await replay(lines, answers, false);
  assert.deepEqual(a.calls, Array(4).fill('original'));
  assert.deepEqual(a.calls, b.calls);
  assert.deepEqual(a.totals, b.totals);
  assert.equal(a.totals.first, 0);
  assert.equal(a.totals.passed, 1);
  assert.equal(a.totals.tasks, 2);
  assert.equal(a.totals.attempts, 4);
  assert.equal(a.messages.filter(t => t === repeatNote).length, 1);
  assert.deepEqual(a.messages.filter(t => t !== repeatNote), b.messages);
  const before = a.messages.slice(0, a.messages.indexOf(repeatNote));
  assert.equal(before.filter(t => t.startsWith('Estimated turn cost')).length, 2);
  assert.doesNotMatch(JSON.stringify([a.messages, a.totals]), /unpublished answer|raw text|original/);
});

test('changing answers and broken runs of identical text never warn across completed tasks', async () => {
  const { messages } = await replay(['X', '/retry', '/retry', '/retry', '/fail', 'X', '/pass',
    'X', '/retry', '/retry', '/exit'], ['red', 'blue', 'red', 'blue', 'blue', 'blue', ' ', 'blue']);
  assert.equal(messages.includes(repeatNote), false);
});

test('a new task resets the notice after both failed and accepted answers', async () => {
  const { messages, totals } = await replay(['X', '/retry', '/fail', 'X', '/retry', '/pass',
    'Y', '/retry', '/retry', '/pass'], ['a', 'a', 'a', 'a', 'b', 'c', 'c']);
  assert.equal(messages.filter(t => t === repeatNote).length, 3);
  assert.equal(totals.attempts, 7);
  assert.equal(totals.tasks, 3);
});
