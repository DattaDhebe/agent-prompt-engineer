import assert from 'node:assert/strict';
import test from 'node:test';
import { audit, protocol, schedule } from '../eval/agent/table/run.mjs';
import { tableValue } from '../profiles/table.mjs';

test('the frozen lookup screen keeps every unrecognized request intact and charges both warmups', async () => {
  const study = await protocol();
  assert.deepEqual(await audit(), { answered: 4, wrong: 0, falseSelections: 0, eligible: 20, unrelated: 40 });
  const original = schedule(study, 'baseline').schedule;
  const candidate = schedule(study, 'optimized').schedule;
  assert.equal(original.length, 37);
  assert.equal(candidate.length, 34);
  assert.deepEqual(candidate[0], original[0]);
  assert.deepEqual(candidate.slice(1), original.slice(1).filter(t => tableValue(t.request) === null));
  const resolved = study.items.filter(t => tableValue(t.request) !== null);
  assert.equal(resolved.length, 1);
  for (const item of resolved) assert.equal(tableValue(item.request), item.expected);
});
