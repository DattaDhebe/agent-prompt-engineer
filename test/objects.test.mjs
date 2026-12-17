import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { objectDelivery, objectPolicy } from '../objects.mjs';
import { protocol } from '../eval/agent/delivery/run.mjs';

async function setup(t) {
  const { guide, plan } = await protocol();
  const cwd = await mkdtemp(join(tmpdir(), 'ape-object-test-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, 'AGENTS.md'), guide);
  await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
  return { guide, cwd, plan };
}

test('only the qualifying client, version and original project instructions enable the object pipeline', async t => {
  const { cwd, guide, plan } = await setup(t);
  const policy = () => objectPolicy('codex', cwd, plan.agents.codex);
  assert.ok(await policy());
  assert.equal(await objectPolicy('claude', cwd, plan.agents.claude), null);
  assert.equal(await objectPolicy('codex', cwd, 'different build'), null);
  await writeFile(join(cwd, 'AGENTS.md'), guide + '\nRequire Markdown.\n');
  assert.equal(await policy(), null);
  await writeFile(join(cwd, 'AGENTS.md'), guide);
  await writeFile(join(cwd, 'AGENTS.override.md'), 'Existing rules');
  assert.equal(await policy(), null);
});

test('return original text on drift, unexpected charges, malformed usage or unsupported output', async t => {
  const { cwd, plan } = await setup(t);
  const policy = await objectPolicy('codex', cwd, plan.agents.codex);
  const call = { tools: policy.toolsHash, guide: policy.guide, developerParts: 3, topic: null };
  const text = '{"id":9007199254740993}';
  const answer = '```json\n' + text + '\n```';
  const result = { answer, call, runtime: plan.runtime, input: 1630, cacheRead: 3665, cacheWrite: 0,
    extraCost: 0, output: 30 };
  assert.deepEqual(objectDelivery(policy, result), { text, eligible: true });
  assert.deepEqual(objectDelivery(null, result), { text: answer, eligible: false });
  for (const patch of [{ tools: '' }, { topic: 'writing' }, { guide: 'unknown' }, { developerParts: 0 }]) {
    assert.deepEqual(objectDelivery(policy, { ...result, call: { ...call, ...patch } }), { text: answer, eligible: false });
  }
  for (const patch of [{ runtime: { ...plan.runtime, digest: 'different' } }, { call: null }, { extraCost: 2 },
    { output: null }, { input: 10000 }, { cacheRead: -1 }, { input: 100 }]) {
    assert.deepEqual(objectDelivery(policy, { ...result, ...patch }), { text: answer, eligible: false });
  }
  for (const original of [text, 'Intro\n' + answer, '```json\n[1]\n```', answer + '\n' + answer]) {
    assert.equal(objectDelivery(policy, { ...result, answer: original }).text, original);
  }
});
