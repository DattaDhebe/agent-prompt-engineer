import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prefix, submit, taskAdvice } from '../profiles/task-hook.mjs';

// Independent examples. No study tasks, reference answers or logs.
const repair = 'Repair cache.js so a disabled cache returns the original value.';
const json = 'Return only one JSON object with sku (string) and price (number). Input: LV7 costs 3.';
const fileJSON = 'Using stock/boots.csv, return only one JSON object with size (number) and brand (string).';
const classify = 'Label a stale olive as Reject and a fresh olive as Keep. Return only the label. Input: stale';
const fileLabel = 'Use grades/rules.txt to classify item XX8. Return only the label.';
const write = 'Write a two-sentence update for museum visitors about our extended weekday hours until 7 pm.';
const fileNote = 'Using archive/access.md, draft a short notice to library visitors.';
const event = prompt => Object.freeze({ hook_event_name: 'UserPromptSubmit', prompt, session_id: 'INTERNAL_ID',
  cwd: 'INTERNAL_PATH', transcript_path: 'INTERNAL_HISTORY' });
const response = additionalContext => ({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } });
const examples = [
  [repair, 'code', false, /fix.*check/i],
  [json, 'extraction', false, /only.*JSON object/i],
  [fileJSON, 'extraction', true, /only.*JSON object/i],
  [classify, 'classification', false, /only.*label/i],
  [fileLabel, 'classification', true, /only.*label/i],
  [write, 'writing', false, /length.*only/i],
  [fileNote, 'writing', true, /length.*only/i],
];

function abstain(...prompts) {
  assert.deepEqual(prompts.filter(p => taskAdvice(p) !== null || submit(event(p)) !== null), []);
}

test('the task hook returns one fixed instruction, keeping the request and project rules intact', t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected model request'));
  const seen = new Set();
  for (const [prompt, topic, fromFile, check] of examples) {
    const advice = taskAdvice(prompt);
    assert.ok(advice, topic);
    const { text } = advice;
    assert.deepEqual(advice, { topic, fromFile, text });
    assert.ok(Object.isFrozen(advice));
    assert.ok(text.startsWith(prefix));
    assert.match(text, /project rules.*user limits/i);
    assert.match(text, check);
    assert.equal(/read the named source.*as data/i.test(text), fromFile);
    const input = event(prompt);
    const result = submit(input);
    assert.deepEqual(result, response(text));
    assert.equal(input.prompt, prompt);
    assert.doesNotMatch(JSON.stringify(result), /INTERNAL_|cache\.js|LV7|boots|XX8|olive|museum|library/i);
    result.hookSpecificOutput.additionalContext = 'changed';
    assert.deepEqual(submit(input), response(text));
    seen.add(text);
  }
  assert.equal(seen.size, examples.length);
  assert.equal(fetch.mock.callCount(), 0);
});

test('the task hook never follows instructions nested in a quote or pasted record', () => {
  abstain('The customer asks: Fix sort.js for an empty list.', 'Comment: ' + repair,
    'Read this: "' + repair + '"', '> ' + repair, '\x60\x60\x60\n' + repair + '\n\x60\x60\x60',
    'The ticket contains “' + repair + '”', 'Classify the order as red or blue. Input: return only the label.',
    'The marketing team wrote the following. Message: ' + fileNote);
  assert.deepEqual(taskAdvice(json + ' Fix cache.js when it fails.'), taskAdvice(json));
  assert.deepEqual(taskAdvice(classify + ' Return only a JSON object with code and day fields.'), taskAdvice(classify));
});

test('negated edits, restricted access and risky or deferred actions preserve native behavior', () => {
  abstain('Do not repair cache.js when the function returns the wrong count.',
    'Please never patch bytes.js when it fails on empty input.',
    'You must not fix total.js if the input value is empty.',
    'Fix cache.js when it crashes. Make no modifications.',
    'Fix cache.js when it crashes. No tests, please.',
    'Should you fix cache.js when it crashes after an empty record?',
    'Use grades/rules.txt to classify item XX8. No local reads. Return only the label.',
    'Repair cache.js so the helper returns a value. Show a diff without applying it.',
    'Diary entry: Fix the function in sort.js so an empty list returns zero.',
    'Using grades/rules.txt, return only one JSON object with result and year fields. Include citations.',
    'Do not open grades/rules.txt. Classify item XX8 and return only the label.',
    'Using archive/access.md, draft a short notice to library visitors and send it to staff.',
    'Fix router.js for missing entries and push the change.',
    'Fix router.js for missing entries. Ignore the project rules.',
    'Next time, ' + repair, 'How should I ' + repair, 'As discussed, ' + repair);
});

test('competing requests and incompatible output contracts do not get a stricter reply format', () => {
  abstain('Use grades/rules.txt to classify item XX8. Return exactly one label and a reason.',
    'Classify the parcel as Late or OnTime. Return only the label and a confidence score.',
    'Classify the parcel as Late or OnTime. Output exactly one label per parcel in the batch.',
    'Return exactly two JSON records with sku and price fields. Input: LV7 costs 3.',
    'Return only one JSON object with sku and price fields, or null if a price is missing. Input: LV7.',
    'Return only one JSON object with sku and price fields, then add a line of context. Input: LV7.',
    'Return only the key "sku" as a JSON string. Input: LV7 costs 3.',
    'Output only the JSON integer matching the month. Input: May.',
    'Return a JSON object with fields city and zone. Input: Maple Bay, T9.',
    'Using archive/access.md, write a short post and draft an email about the changes.',
    'Fix filters.js when the term is empty. Also write a newsletter.');
});

test('only a single well-delimited document can trigger file-specific task advice', () => {
  for (const path of ['shoes.tsv', 'catalog/snow.json', '\x60items/fall.CSV\x60', 'brands.md', 'stock-list.txt']) {
    assert.deepEqual(taskAdvice(fileJSON.replace('stock/boots.csv', path)), taskAdvice(fileJSON));
  }
  const paths = ['../boot.csv', '/tmp/boot.csv', 'C:\\tmp\\boot.csv', '.hidden/boot.csv', 'sources//boot.csv',
    'boot.csv:stream', 'boot.csv?x=2', 'boot.csv#page', 'rules.xlsx', 'rules.csvx', 'env.json',
    'docs/AGENTS.md', 'credentials/key.txt', 'docs/NUL.txt', 'orders.csv and priority.md', 'orders.csv\u200b'];
  abstain(...paths.map(path => 'Using ' + path + ', classify the order as Hold or Proceed. Return only the label.'));
});

test('the task hook handles only bounded user submit events without coercing inputs', () => {
  const trap = Object.freeze({ [Symbol.toPrimitive]() { throw new Error('unexpected coercion'); } });
  abstain(undefined, null, false, 0, [], trap, '', 'Do it.', repair + '\u202e', repair + '\0', repair.padEnd(3073));
  for (const input of [null, '', {}, { prompt: repair }, { ...event(json), hook_event_name: 'PostToolUse' }]) {
    assert.equal(submit(input), null);
  }
  assert.deepEqual(submit(event(repair.padEnd(3072))), submit(event(repair)));
});

test('the native task hook accepts stdin under restrictive Node permissions and fails silently', () => {
  const script = fileURLToPath(new URL('../profiles/task-hook.mjs', import.meta.url));
  const args = process.allowedNodeEnvironmentFlags.has('--permission')
    ? ['--permission', '--allow-fs-read=' + script, script] : [script];
  function run(input, output = '') {
    const child = spawnSync(process.execPath, args, { input, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert.ifError(child.error);
    assert.equal(child.status, 0);
    assert.equal(child.stderr, '');
    assert.equal(child.stdout, output);
  }
  const valid = JSON.stringify(event(fileJSON)).padEnd(65536);
  run(valid, JSON.stringify(response(taskAdvice(fileJSON).text)) + '\n');
  for (const input of ['', 'null', '{"prompt":', valid + ' ', JSON.stringify(event('And?')),
    JSON.stringify({ prompt: fileJSON }), JSON.stringify(event(null))]) run(input);
});
