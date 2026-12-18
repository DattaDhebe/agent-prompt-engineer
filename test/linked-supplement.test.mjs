import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol } from '../eval/agent/linked/run.mjs';
import { attempt, interruptedPrefix } from '../eval/agent/linked/supplement.mjs';

const first = { input: 2044, output: 58, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
const second = { input: 53, output: 74, cacheRead: 2080, cacheWrite: 0, extraCost: 0 };

test('the supplement accepts only the observed boundary and excludes the started task', async () => {
  const study = await protocol();
  const head = { planSha256: study.planSha256, agent: 'claude', arm: 'baseline', repeat: 1 };
  const raw = [head, { start: 'linked-code-01' }, { charge: first }, { charge: second }]
    .map(t => JSON.stringify(t) + '\n').join('');
  const prefix = interruptedPrefix(study, raw);
  assert.ok(prefix.startsWith(raw));
  assert.deepEqual(JSON.parse(prefix.slice(raw.length)), {
    id: 'linked-code-01', status: 'unmetered', problem: 'no-final',
  });
  assert.equal(study.blocks.slice(5).flatMap(b => b.schedule).length - 1, 207);
  for (const changed of [prefix, raw.trimEnd(), raw.replace('2044', '2045'),
    raw.replace('code-01', 'code-02'), raw.replace('claude', 'codex')]) {
    assert.throws(() => interruptedPrefix(study, changed));
  }
});

test('only an inference timeout ends a segment with unknown usage and no automatic retry', async () => {
  const seen = [];
  const params = { item: { id: 'probe' }, plan: { limit: 8 }, onCharge: c => seen.push(c) };
  const trial = await attempt(params, async p => {
    await p.onCharge(first);
    throw new DOMException('timeout', 'TimeoutError');
  });
  assert.deepEqual(seen, [first]);
  assert.deepEqual(trial, { id: 'probe', status: 'unmetered', problem: 'no-final', calls: [first] });
  const other = async () => { throw new Error('infrastructure failure'); };
  await assert.rejects(attempt(params, other), /infrastructure failure/);
  const complete = { id: 'probe', status: 'complete' };
  assert.equal(await attempt(params, async () => complete), complete);
});
