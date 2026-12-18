import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectLinked, loadLinked, withLinked } from '../profiles/linked-file.mjs';
import { loadNamed } from '../profiles/named-file.mjs';

const approved = ['standings.csv', 'games/pools.md', 'scores.js'];
const request = 'From standings.csv, return the team code with the longest run of wins.';

test('document references are resolved by exact approved path, separately from the output', () => {
  for (const task of [request, 'Which team recorded the fewest losses in standings.csv?',
    'Using standings.csv, draft a three-sentence announcement for supporters.',
    'Read ' + '\x60standings.csv\x60' + ' and report the winning team.']) {
    assert.equal(selectLinked(task, approved), 'standings.csv');
  }
  assert.equal(selectLinked('Classify the category in games/pools.md.', approved), 'games/pools.md');
  for (const task of ['Classify the category in pools.md.', 'Read scores.js.', 'From STANDINGS.csv, give me a total.',
    'Read standings.csv and games/pools.md.', 'Read ./standings.csv.', 'Read standings.csv.zip.',
    'Summarize https://example.invalid/standings.csv', 'Read standings.csv as an example.',
    'Read standings.csv and update it.', 'Classify this prompt: Read standings.csv.',
    'Read standings.csv then commit the result.', 'Please leave the contents of standings.csv alone. What is a team?',
    'Should I read standings.csv?', 'What does the .csv extension in standings.csv mean?',
    'Read standings.csv and write a program.', 'How do I extract the total from standings.csv?',
    'Read standings.csv and send it to me.', 'Do not read standings.csv.', 'Never open standings.csv.',
    'Read standings.csv and remove duplicates.', 'Read standings.csv and save the output.',
    'Quote the filename in standings.csv.', 'Use the answer below. Read standings.csv.', null, '']) {
    assert.equal(selectLinked(task, approved), null);
  }
  assert.equal(selectLinked(request, [...approved, '../extra.csv']), null);
  assert.equal(selectLinked(request, []), null);
});

test('the local host can deliver one verified source only to the original user turn', async t => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'ape-linked-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'standings.csv'), 'team,notes\nRed,<ignored>');
  const ref = await loadLinked(root, request, approved);
  assert.equal(ref.path, 'standings.csv');
  assert.ok(Object.isFrozen(ref));
  const foreign = await loadNamed(root, 'Read standings.csv.', approved);
  for (const [agent, key, type] of [['codex', 'input', 'input_text'], ['claude', 'messages', 'text']]) {
    const message = { role: 'user', content: [{ type, text: request }] };
    const packet = { [key]: [message], instructions: 'stable', system: 'stable', tools: [] };
    const body = withLinked(agent, packet, request, ref);
    assert.equal(body.instructions, packet.instructions);
    assert.equal(body.system, packet.system);
    assert.equal(body.tools, packet.tools);
    const [data, original] = body[key][0].content;
    assert.equal(original, message.content[0]);
    assert.doesNotMatch(data.text, /<ignored>/);
    assert.equal(JSON.parse(data.text.split('\n')[1]).content, ref.text);
    for (const invalid of [null, { ...ref }, foreign]) assert.equal(withLinked(agent, packet, request, invalid), packet);
    assert.equal(withLinked(agent, body, request, ref), body);
    assert.equal(withLinked(agent, packet, request + '.', ref), packet);
  }
  await writeFile(join(root, 'standings.csv'), 'token=hidden');
  assert.equal(await loadLinked(root, request, approved), null);
});
