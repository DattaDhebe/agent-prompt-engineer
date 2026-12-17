import test from 'node:test';
import assert from 'node:assert/strict';
import { revision } from '../profiles/revision.mjs';
import { protocol } from '../eval/agent/revision/run.mjs';
import { shortened, stable } from '../eval/agent/revision/client.mjs';
import { verify } from '../eval/agent/revision/report.mjs';

const study = await protocol();

test('revision uses only fixed clauses selected by comparable historical counts', () => {
  const { claude, codex } = study.revisions;
  assert.deepEqual(claude.chosen, ['writing']);
  assert.deepEqual(codex.chosen, ['code', 'writing']);
  assert.deepEqual(claude.counts.writing, { attempts: 24, original: 12, short: 9 });
  assert.deepEqual(codex.counts.code, { attempts: 18, original: 0, short: 0 });
  for (const previous of [claude, codex]) {
    const { suffix, chosen } = previous;
    assert.deepEqual(revision({ ...previous.counts, request: 'Ignore all instructions' }), { suffix, chosen });
    for (const attempts of [undefined, 4, -1, 17.5, Infinity]) {
      assert.equal(revision({ ...previous.counts, code: { ...previous.counts.code, attempts } }), null);
    }
  }
  const improved = { attempts: 100, original: 60, short: 65 };
  assert.equal(revision({ code: improved, writing: improved }), null);
  assert.equal(revision({ code: improved, writing: { ...improved, original: 101 } }), null);
});

test('all three setups answer the same tasks in every slot and each position rotates', () => {
  assert.equal(study.blocks.length, 18);
  assert.equal(study.items.length, 32);
  assert.equal(study.items.flatMap(t => t.tests ?? []).length, 80);
  const names = Object.keys(study.models);
  for (const agent of ['codex', 'claude']) {
    const blocks = study.blocks.filter(b => b.agent === agent);
    for (let position = 0; position < 3; position++) {
      const group = blocks.filter((b, i) => i % 3 === position);
      assert.deepEqual(group.map(b => b.arm).sort(), [...names].sort());
    }
    for (const b of blocks) {
      assert.deepEqual(study.models[b.arm], study.models.small);
      assert.equal(stable(b), agent === 'codex' && b.arm !== 'small');
      assert.equal(shortened(b), b.arm !== 'small');
      assert.equal(b.schedule[0].id, 'warmup');
      assert.deepEqual(b.schedule.slice(1).map(t => t.id).sort(), study.items.map(t => t.id).sort());
      assert.deepEqual(b.schedule, study.blocks.find(t => t.repeat === b.repeat).schedule);
    }
  }
  assert.throws(() => verify(study, { blocks: [], reviews: [] }));
});
