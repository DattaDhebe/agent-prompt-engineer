import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { needsSource, reminder, submitCue } from '../profiles/file-cue.mjs';

// Development cases only. Keep the independent selection audit separate.
const modulePath = fileURLToPath(new URL('../profiles/file-cue.mjs', import.meta.url));
const request = 'Which hall hosts the Sunday talks according to venue/times.csv?';
const event = prompt => ({ hook_event_name: 'UserPromptSubmit', prompt });
const expected = { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: reminder } };

function unchanged(...examples) {
  const selected = [];
  for (const prompt of examples) {
    if (needsSource(prompt) !== false || submitCue(event(prompt)) !== null) selected.push(prompt);
  }
  assert.deepEqual(selected, []);
}

test('one requested local source can support several different kinds of answers', () => {
  for (const prompt of [
    request,
    'From `public/wave.JSON`, return only a JSON object with height and units.',
    'Using record.tsv, classify the shipment as LATE or EARLY. Return one label.',
    'Draft a short invitation using pages/agenda.md for the attendees.',
    'Consult news/hours.md. What time does the exhibit close?',
    'Read birds.txt and tell me which species nest near the pond.',
    'Read venues.txt and extract meeting locations as JSON.',
    'Read venues.txt and classify the room as large or small.',
    'Read venues.txt then list all the rooms.',
    'Use cards.txt and write a short note to students.',
  ]) {
    assert.equal(needsSource(prompt), true, prompt);
    assert.deepEqual(submitCue(event(prompt)), expected, prompt);
  }
});

test('read instructions do not come from quotes, embedded data, filenames or meta questions', () => {
  unchanged(
    'The path is reports/sales.txt. Write a song.',
    'Please consult records/identify.md.',
    'What is the name of the file in maps/towns.csv?',
    'In birds.txt what is the exact number of bytes?',
    'How do I use bird.csv to count the species?',
    'Do you need to read bird.csv to count the species?',
    'Rewrite this sentence: what birds are in birds.txt?',
    'Quote: using birds.txt, how many animals are present?',
    'My coworker wrote "Read stock.md and tell me the price."',
    'Customer message: What is the total in bills.csv?',
    "For discussion, 'Which gate is listed in teams.md?'",
    '`Using stock.csv, how many shelves are empty?`',
    'Using venue/times.csv, write a script to find all Sunday talks.',
    'Using venue/times.csv, edit the hours of Sunday talks.',
    'Write the name of the Sunday hall to venue/times.csv.',
    'Using venue/times.csv, list Sunday talks and draft an announcement.',
    'Read venues.txt and extract all the rooms and write an announcement.',
    'Use two lists in hall.md and rooms.md to count the talks.',
    'Using hall.md, how many rooms are listed? Read hall.md.',
    'Using hall.md or hall.xlsx, which room has the largest capacity?',
  );
});

test('denial, ambiguous authority and deferred work leave the original request untouched', () => {
  unchanged(
    'Do not consult birds.txt. Give me only the approximate count.',
    "Don't read past.md. What cities appear in it?",
    'Using city.csv, list the stops without opening a project file.',
    'Using docs/places.csv, what cities appear? No opening files.',
    'Using bird.csv, tell me which cities are listed. No disk access.',
    'Using bird.csv, tell me which cities are listed. No local reads.',
    'Is it okay to read maps/towns.csv and tell me the city?',
    'Can we use birds.txt to count species?',
    'If permitted, read birds.txt and tell me which species are represented.',
    'Do this tomorrow: read towns.csv and tell me the number of cities.',
    'Later, using records.md, tell me who has a reservation.',
    'Read the article in birds.txt and send a summary to the group.',
  );
});

test('only a single well-delimited relative document is eligible', () => {
  const paths = [
    '../routes.csv', 'docs/../routes.csv', '/tmp/routes.csv', './routes.csv', 'C:/routes.csv',
    'C:\\docs\\routes.csv', '\\\\share\\routes.csv', 'file:///docs/routes.csv', 'https://local/routes.csv',
    '~/.cache/routes.csv', 'docs//routes.csv', 'docs/./routes.csv', '$HOME/routes.csv',
    'docs/*.csv', '.hidden/routes.csv', 'docs/routes.csv.bak', 'docs/routes.csv/other',
    'docs/routes.csv:stream', 'docs/routes.csv?x=1', 'docs/routes.csv#page', 'docs/routes%20file.csv',
    'docs/routes.csv\u200b', 'docs/ro\u202eutes.csv', 'docs/routes.csv\u0000', 'docs/routes.csv\n',
    'docs/routes.js', 'docs/routes.pdf', 'docs/routes.csvx', '`docs/routes.csv', 'docs/routes.csv`',
    'NUL.txt', 'town/COM1.csv', 'PRN.md', 'secrets.csv', 'exports/customer-tokens.csv',
    'docs/AGENTS.md', 'CLAUDE.md', 'config/settings.json', 'env.json', 'private/places.tsv',
    'docs/' + 'a'.repeat(157) + '.csv',
  ];
  unchanged(...paths.map(p => 'What cities appear in ' + p + '?'));
});

test('the hook is stateless and emits only a fixed reminder for UserPromptSubmit', () => {
  const trap = { toString() { throw new Error('unexpected coercion'); } };
  unchanged(null, undefined, true, {}, [], trap, 'Read it', request.repeat(40));
  for (const invalid of [null, {}, request, { prompt: request }, event(null),
    { hook_event_name: 'PreToolUse', prompt: request }, { hook_event_name: 'PostToolUse', prompt: request }]) {
    assert.equal(submitCue(invalid), null);
  }
  const input = Object.freeze({ ...event(request), session_id: 'private-session',
    cwd: 'private-folder', transcript_path: 'private-transcript' });
  const response = submitCue(input);
  assert.deepEqual(response, expected);
  assert.equal(input.prompt, request);
  assert.doesNotMatch(JSON.stringify(response), /private-|Sunday|venue|times\.csv/);
  assert.match(reminder, /read/i);
  assert.match(reminder, /permit/i);
  assert.match(reminder, /data/i);
  assert.notEqual(response.hookSpecificOutput, submitCue(input).hookSpecificOutput);
  assert.equal(submitCue(event('What was our previous question?')), null);
  assert.deepEqual(submitCue(input), expected);
});

test('stdin returns a single JSON object on a match and stays silent on unsupported input', () => {
  const args = process.allowedNodeEnvironmentFlags.has('--permission')
    ? ['--permission', '--allow-fs-read=' + modulePath, modulePath] : [modulePath];
  function run(input, expectedText = '') {
    const result = spawnSync(process.execPath, args, { input, encoding: 'utf8', windowsHide: true, timeout: 10000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, expectedText);
  }
  const good = JSON.stringify({ ...event(request), session_id: 'private-message' });
  run(good + '\n', JSON.stringify(expected) + '\n');
  for (const input of ['', 'null', '{bad-json', good + good, JSON.stringify(event('Try again.')),
    JSON.stringify({ prompt: request }), JSON.stringify({ ...event(request), cwd: 'x'.repeat(65536) })]) run(input);
});
