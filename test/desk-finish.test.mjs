import test from 'node:test';
import assert from 'node:assert/strict';
import { recovery, readSeries } from '../eval/agent/desk/finish.mjs';

test('only unstarted tasks can enter new segments after the second interruption', async () => {
  const study = await recovery();
  assert.equal(study.finish, '1512cf51e2ef9812e153f4e7033c8cb0c2a68d2c46ed6b69603482912b6c1e2e');
  assert.equal(study.blocks[5].schedule[15].id, 'desk-code-06');
  assert.equal(study.blocks.slice(6).flatMap(b => b.schedule).length + 8, 152);
});

test('the segment reader never retries a stopped task or invents a charge', () => {
  const schedule = Array.from({ length: 19 }, (_, i) => ({ id: 'test-' + i }));
  const study = { finish: 'plan', blocks: Array(7).fill({ schedule }), plan: { limit: 8 } };
  const call = { charge: { input: 1, output: 1, extraCost: 0, cacheRead: 0, cacheWrite: 0 } };
  const rows = [{ finish: 'plan', index: 5, offset: 16 },
    { start: 'test-16' }, call, { unmetered: 'test-16' },
    { start: 'test-17' }, { unmetered: 'test-17' },
    { start: 'test-18' }, call, { id: 'test-18', answer: 'ok', status: 'complete', tools: [] },
    { complete: 'plan' }];
  const parse = items => readSeries(study, 5, items.map(x => JSON.stringify(x)).join('\n') + '\n');
  const trials = parse(rows);
  assert.deepEqual(trials.slice(0, 2), [
    { id: 'test-16', status: 'unmetered', calls: [call.charge] },
    { id: 'test-17', status: 'unmetered', calls: [] },
  ]);
  assert.equal(trials[2].answer, 'ok');
  assert.throws(() => parse(rows.slice(0, -1)));
  assert.throws(() => parse(rows.with(0, { ...rows[0], offset: 15 })));
  assert.throws(() => parse(rows.with(4, rows[1])));
  assert.throws(() => parse(rows.with(3, { ...rows[3], answer: 'fabricated' })));
  assert.throws(() => parse(rows.toSpliced(1, 3)));
});
