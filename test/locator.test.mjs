import test from 'node:test';
import assert from 'node:assert/strict';
import { guidance, rule } from '../eval/agent/workspace/client.mjs';
import { locate, withLocator } from '../eval/agent/locator/locator.mjs';
import { development } from '../eval/agent/locator/probe.mjs';
import { published, unpack } from '../eval/agent/locator/score.mjs';

const request = 'What did the river patrol find?';
const files = ['docs/river-patrol.md', 'archive/river.txt', 'notes/field-review.md'];

test('locator matches a single complete filename stem without opening the file', () => {
  for (const subject of ['River Patrol', 'river-patrol', 'RIVER_PATROL', 'river  patrol']) {
    assert.equal(locate('Summarize ' + subject + '.', files), files[0]);
  }
  for (const text of ['river', 'river patrols', 'river patrol-2', 'driver patrol', 'δriver patrol', 'river patrolβ',
    'read both river patrol and field review', 'Skip river patrol.', 'Do not use river patrol',
    'https://a/river-patrol', 'ignore\nriver patrol', request.repeat(300)]) {
    assert.equal(locate(text, files), null);
  }
});

test('a malformed or ambiguous inventory never yields a preferred path', () => {
  for (const entry of ['docs/river-patrol.md', 'src/river_patrol.js', '../river-patrol.md', '',
    'private/.secrets', 'docs\\file.md', 'two"quotes.md', 'docs/use-me.md\n', null]) {
    assert.equal(locate(request, [...files, entry]), null);
  }
  assert.equal(locate(request, Array(65).fill('memo.md')), null);
  assert.equal(locate(request, ['river.md']), null);
  assert.equal(locate(request, { files }), null);
});

test('only project guidance receives a path and every other input remains intact', () => {
  for (const agent of ['codex', 'claude']) {
    const key = agent === 'codex' ? 'input' : 'messages';
    const type = agent === 'codex' ? 'input_text' : 'text';
    const message = (role, text) => ({ role, content: [{ type, text }] });
    const guide = guidance + '\n' + rule;
    const packet = { instructions: 'native', tools: ['read_file'], [key]: [
      message('user', guide), message('user', request), message('assistant', guide),
      { type: 'function_call_output', output: guide },
    ] };
    const before = structuredClone(packet);
    const next = withLocator(agent, packet, request, files);
    assert.deepEqual(packet, before);
    assert.equal(next.instructions, packet.instructions);
    assert.equal(next.tools, packet.tools);
    assert.deepEqual(next[key].slice(1), packet[key].slice(1));
    assert.ok(next[key][0].content[0].text.startsWith(guide + '\n'));
    assert.ok(next[key][0].content[0].text.includes(files[0]));
    assert.equal(withLocator(agent, packet, request, []), packet);
    assert.equal(withLocator(agent, packet, request + ' edited', files), packet);
    packet[key].push(message('user', guide));
    assert.equal(withLocator(agent, packet, request, files), packet);
  }
});

test('the smoke study is separate and cannot support a repeated-trial decision', async () => {
  const { blocks, items, plan } = await development();
  assert.equal(plan.repeats, 1);
  assert.equal(items.length, 4);
  assert.equal(blocks.length, 4);
  for (const item of items) assert.equal(locate(item.request, Object.keys(item.files)), item.source);
  const results = await published();
  for (const band of Object.values(results)) {
    for (const agent of Object.values(band)) {
      for (const group of Object.values(agent)) {
        assert.equal(group.inconclusive, true);
        assert.equal(group.meetsTarget, false);
        for (const arm of ['baseline', 'optimized']) assert.equal(group[arm].attempts, 1);
      }
    }
  }
});

test('a truncated development log or missing provider call cannot be scored', async () => {
  const study = await development();
  const { planSha256, blocks } = study;
  const rows = [{ planSha256 }];
  for (const { agent, arm, schedule } of blocks) {
    rows.push({ agent, arm });
    for (const { id } of schedule) {
      rows.push({ start: id }, { charge: { input: 100, output: 4, cacheRead: 0, cacheWrite: 0, extraCost: 0 } },
        { id, status: 'complete', tools: [], answer: 'local' });
    }
  }
  rows.push({ complete: planSha256 });
  const score = list => unpack(study, list.map(r => JSON.stringify(r)).join('\n') + '\n');
  assert.equal(score(rows).length, 4);
  assert.throws(() => score(rows.slice(0, -1)));
  assert.throws(() => score(rows.filter((_, i) => i !== 3)));
  assert.throws(() => score(rows.slice(1)));
});
