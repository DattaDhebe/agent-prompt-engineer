import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol } from '../eval/agent/route/run.mjs';
import { stable } from '../eval/agent/route/client.mjs';
import { localModel } from '../eval/agent/route/native.mjs';
import { verify } from '../eval/agent/route/report.mjs';
import { expectedHeader } from '../eval/agent/prefix/run.mjs';

const study = await protocol();

test('each model and role sees the identical rotated suite with balanced setup positions', () => {
  const { models, items, blocks, plan } = study;
  assert.equal(items.length, 24);
  assert.equal(items.flatMap(t => t.tests ?? []).length, 65);
  assert.equal(blocks.length, 18);
  assert.equal(plan.uses, 200);
  assert.equal(models.small.model, 'qwen3:4b-instruct');
  assert.deepEqual(models.small, models.compact);
  assert.notEqual(models.small.digest, models.original.digest);
  for (const agent of ['codex', 'claude']) {
    const rows = blocks.filter(b => b.agent === agent);
    for (const position of [0, 1, 2]) {
      const group = rows.filter((_, i) => i % 3 === position);
      assert.deepEqual(group.map(b => b.arm).sort(), ['compact', 'original', 'small']);
      assert.equal(new Set(group.map(b => b.schedule[1].id)).size, 3);
    }
    for (const b of rows) {
      assert.equal(stable(b), agent === 'codex' && b.arm === 'compact');
      assert.deepEqual(b.schedule, blocks.find(t => t.repeat === b.repeat).schedule);
      assert.deepEqual(b.schedule.slice(1).map(t => t.id).sort(), items.map(t => t.id).sort());
    }
  }
});

test('the model probe rejects other hosts and unknown model tags before networking', async () => {
  await assert.rejects(localModel(study.models.small.model, 'https://example.org:5432'), /Local study/);
  await assert.rejects(localModel('unapproved', 'http://127.0.0.1:11434'), /Local study/);
});

function synthetic() {
  const votes = [];
  const blocks = study.blocks.map(b => {
    const { toolsHash, developerParts } = study.tools[b.agent];
    const compact = b.arm === 'compact';
    const units = { input: compact ? 3000 : b.arm === 'small' ? 5000 : 8000,
      output: 10, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
    const trials = b.schedule.slice(1).map(({ id }) => {
      const grade = id.includes('writing') ? { checks: '1111', review: votes.push(Array(3).fill('1111')) - 1 } : {};
      return { id, repeat: b.repeat, ...units, ...grade, first: true, success: true, changed: false, delivered: true };
    });
    return { ...expectedHeader(study, b), modelDigest: study.models[b.arm].digest, toolsHash,
      developerParts, stable: stable(b), compact, setup: units, trials };
  });
  return { blocks, reviews: votes };
}

test('only the matched 4B arm can qualify and one lost pass blocks the affected client', () => {
  const data = synthetic();
  const { results, switchModel, qualifies } = verify(study, data);
  assert.equal(results.observed.codex.code.baseline.input, 18 * 5000);
  assert.equal(results.observed.codex.code.optimized.input, 18 * 3000);
  assert.equal(switchModel.observed.codex.code.baseline.input, 18 * 8000);
  assert.equal(switchModel.observed.codex.code.limit.status, 'bounded');
  assert.deepEqual(qualifies, { codex: true, claude: true });
  Object.assign(data.blocks[2].trials[0], { first: false, success: false, delivered: false });
  const lost = verify(study, data);
  assert.equal(lost.switchModel.observed.codex.code.meetsTarget, true);
  assert.deepEqual(lost.qualifies, { codex: false, claude: true });
});

test('reject altered runtime, missing prices, invalid usage, private data or an incomplete block', () => {
  for (const change of [
    b => { b.modelDigest = study.models.small.digest; },
    b => { b.setup.extraCost = null; },
    b => { b.stable = true; },
    b => { b.setup.cacheRead = 10; },
    b => { b.trials[0].answer = 'private'; },
    b => { b.trials.pop(); },
  ]) {
    const data = synthetic();
    change(data.blocks[0]);
    assert.throws(() => verify(study, data));
  }
});
