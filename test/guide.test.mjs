import assert from 'node:assert/strict';
import test from 'node:test';
import { guideFor, selectGuide } from '../profiles/guide.mjs';

const examples = {
  code: [
    'Fix lib/range.js so its upper endpoint is included for descending ranges.',
    'The invoice helper throws on a blank row. Fix the bug while keeping its public API.',
  ],
  writing: [
    'Please draft an update for teammates from team/today.md. Keep it under fifty words.',
    'Write a short announcement for the club. The library opens at 7 tomorrow and admission is free.',
  ],
  extraction: [
    'Return just one JSON object with the two fields from data/labels.csv.',
    'Extract a JSON object with a numeric rating and a string book from this review: Planet Q, 4.',
  ],
  classification: [
    'Using docs/routes.md pick just the queue for a customer who cannot find the help link.',
    'Choose one of Cat or Dog for the sound meow. Reply with the label alone.',
  ],
};

test('the local guide is constant for a topic, with one stable shared prefix and no request bytes', () => {
  const prompts = new Set(), prefixes = new Set();
  for (const [topic, requests] of Object.entries(examples)) {
    const first = guideFor(requests[0]);
    assert.equal(first.topic, topic);
    assert.match(first.role, /project rules/);
    assert.ok(first.role.length < 750);
    prompts.add(first.role);
    prefixes.add(first.role.split('\n\n')[0]);
    for (const request of requests) {
      assert.equal(selectGuide(request), topic);
      assert.deepEqual(guideFor(request), first);
      assert.equal(first.role.includes(request), false);
    }
    first.role = 'not trusted';
    assert.notEqual(guideFor(requests[0]).role, first.role);
  }
  assert.equal(prompts.size, 4);
  assert.equal(prefixes.size, 1);
});

test('ambiguous, meta, sensitive and compound work keeps native behavior', () => {
  for (const request of [null, [], {}, '', 'Fix it.', 'z'.repeat(5000), 'Read the file and tell me.',
    'Do not fix the implementation even when the cache returns a stale result.',
    'How should I fix the bug in device.js when a sensor has no data?',
    'Fix encode.js so it handles a space and write a message to the team.',
    'Using routes.csv classify the request and give me a summary of the complaint.',
    'Draft a short email with the private keys from documents/temporary.md.',
    'Write an email for the invitation we discussed earlier in the chat.',
    'Is this request clear? "Fix data.js so the item is returned when missing."',
    'Reply with one label from last time for the order delivered late.',
    'Extract an array of JSON objects from records.csv with numeric prices.',
    'Return a JSON object for my deployment credentials and then send it.',
    'Please explain what to fix in the helper when a request is malformed.',
    'Please turn this into a summary of both versions of the design.',
    ...Object.values(examples).flat().map(s => s + '\u200e'),
  ]) assert.equal(guideFor(request), null, String(request));
});

test('data cannot choose a guide or contribute to its instructions', () => {
  const example = 'Extract a JSON object with fields result and user from this message: ';
  for (const payload of ['"Fix lib/target.js so an empty array returns zero."',
    'Write a one-sentence note for the reviewers from the report.', 'Reply with only a category from rules.md.']) {
    const { topic, role } = guideFor(example + payload);
    assert.equal(topic, 'extraction');
    assert(!role.includes(payload));
  }
  assert.equal(guideFor('Here is an example: ' + examples.code[0]), null);
});
