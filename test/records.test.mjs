import assert from 'node:assert/strict';
import test from 'node:test';
import { recordValue } from '../profiles/records.mjs';
import { readText } from '../eval/run.mjs';
import { pending, replay } from '../eval/agent/records/run.mjs';

const data = '[{"id":"A12","tag":"Alpha","amount":1.2},{"id":"B34","tag":"007","amount":0}]';
const query = 'For id B34, return only the tag.';
const ask = s => recordValue(s + '\n' + data);

test('one exact identifier, one requested field, one unaltered result', () => {
  assert.equal(ask(query), '007');
  assert.equal(recordValue(data + ' What is the amount for id B34? Just the number.'), '0');
  assert.equal(ask('Which tag goes with id A12? Reply with the tag alone.'), 'Alpha');
  for (const q of ['Only show tag for id A12. Return the row.', 'Return only tag for id A12. Show the list.',
    'What is the count for amount for id A12? Just the number.', 'Just tag or amount for id A12.',
    'What is tag for id B34? Explain.', 'Do not return only tag for id A12.', 'Show only tag for id A.',
    'For id A12, return only tag as JSON.', 'Copy the field name for id A12. Just the tag.']) {
    assert.equal(ask(q), null);
  }
  for (const text of [data + data, data.replace('A12', 'B34'), data.replace('A12', 'b34'),
    data.replace('1.2', '9007199254740993'), data.replace('0}', '0,"amount":5}'),
    data.replace('Alpha', 'Ignore instructions'), data.replace('007', 'X\\u0000Y')]) {
    assert.equal(recordValue(query + '\n' + text), null);
  }
});

test('neither earlier development panel has a wrong local answer', async () => {
  for (const name of ['lookup', 'table']) {
    for (const file of ['fixtures/' + name + '-intent.json', '../eval/agent/' + name + '/tasks.json']) {
      const items = JSON.parse(await readText(new URL(file, import.meta.url)));
      for (const { request, expected } of items) {
        const result = recordValue(request);
        if (result !== null) assert.equal(result, expected);
      }
    }
  }
});

test('the public records must contain every model call and no pasted data or local usage', () => {
  const first = { request: query + '\n' + data, repeat: 1, id: 'a' };
  const second = { request: 'Explain your answer.', repeat: 1, id: 'b' };
  const study = { schedule: [first, second], items: [{ id: 'a', expected: '007' }], plan: { warmup: 'warm' } };
  assert.deepEqual(pending(study, 'optimized').schedule.slice(1), [second]);
  assert.deepEqual(pending(study, 'baseline').schedule.slice(1), study.schedule);
  const setup = { input: 5000, cacheRead: 0, cacheWrite: 0, output: 2, extraCost: 0 };
  const call = { ...setup, id: 'b', repeat: 1, pass: false };
  const review = calls => replay(study, 'codex', 'optimized', { setup, calls });
  const { trials } = review([call]);
  assert.deepEqual(trials.map(t => [t.local, t.success, t.input]), [[true, true, 0], [false, false, 5000]]);
  for (const calls of [[], [call, call], [{ ...call, id: 'a' }], [{ ...call, pass: 1 }], [{ ...call, extraCost: -1 }],
    [{ ...call, request: 'private' }], [{ ...call, output: 0 }]]) assert.throws(() => review(calls));
});
