import test from 'node:test';
import assert from 'node:assert/strict';
import { blind } from '../eval/agent/report.mjs';
import { reviewPanel } from '../eval/agent/prefix/report.mjs';
import { record } from '../eval/agent/desk/report.mjs';
import { checkPartial, parsePartial, subset } from '../eval/agent/desk/partial.mjs';

// Synthetic tasks and usage distribution with the observed interruption boundary.
const workloads = ['code', 'extraction', 'classification', 'writing'];
const items = Array.from({ length: 24 }, (_, i) => ({
  id: i === 20 ? 'desk-code-06' : 'example-' + i, request: 'private request ' + i,
  workload: workloads[i % 4], inline: i % 4 !== 0, expected: 'yes', rubric: ['a', 'b', 'c', 'd'],
}));
const header = { planSha256: 'example', agent: 'claude', arm: 'baseline', repeat: 1 };
const block = { agent: 'claude', arm: 'baseline', repeat: 1, schedule: items.map(({ id, request }) => ({ id, request })) };
const plan = {
  workloads, agents: { claude: 'two' }, runtime: { digest: 'abc' }, toolHashes: { claude: 'def' },
  context: 16384, limit: 8, rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
};
const study = { plan, items, blocks: [null, null, null, block], planSha256: header.planSha256 };
const charge = (input, output, cacheRead) => ({ charge: { input, output, cacheRead, cacheWrite: 0, extraCost: 0 } });
const rows = [header];
for (const [i, { id, workload }] of items.slice(0, 20).entries()) {
  rows.push({ start: id }, i === 0 ? charge(988, 487, 855) : charge(1200, 100, 970));
  if (i < 15) rows.push(charge(1200, 100, 970));
  rows.push({ id, status: 'complete', tools: [], answer: workload === 'writing' ? 'private response' : 'yes' });
}
rows.push({ start: items[20].id }, charge(1998, 51, 21), charge(52, 59, 2048));
const encode = data => data.map(r => JSON.stringify(r)).join('\n') + '\n';
const raw = encode(rows);
const partial = parsePartial(study, raw);
const original = blind(items, [partial]);
const panel = reviewPanel(original, ['1010', '1111', '1111'].map(checks => original.map(r => ({ ...r, checks }))));
const evidence = { ...await record(subset(study), [partial], panel), pending: partial.pending };

test('only finished trials receive grades, but all 37 known calls contribute to the partial spend', () => {
  assert.equal(block.schedule.length, 24);
  assert.equal(partial.trials.length, 20);
  assert.equal(partial.pending.calls.length, 2);
  const report = checkPartial(study, evidence);
  assert.deepEqual(report.workloads, {
    code: { attempts: 5, first: 0 }, extraction: { attempts: 5, first: 5 },
    classification: { attempts: 5, first: 5 }, writing: { attempts: 5, first: 5 },
  });
  assert.deepEqual([report.first, report.attempts, report.incomplete, report.calls, report.unknownCalls],
    [15, 20, 1, 37, 1]);
  assert.deepEqual([report.input, report.output, report.cacheRead, report.cacheWrite], [43838, 3997, 35904, 0]);
  assert.ok(Math.abs(report.knownCost - 0.0634164) < 1e-12);
  assert.ok(Math.abs(report.knownFullCost - 0.09573) < 1e-12);
  assert.doesNotMatch(JSON.stringify(report), /private|answer|desk-code|savings|costPerSuccess|meetsTarget/);
  assert.doesNotMatch(JSON.stringify(evidence), /private|answer|request/);
});

test('the partial parser rejects changed order, counts, block identity, completion or malformed data', () => {
  for (const change of [
    r => { r[0].repeat = 2; }, r => { r[1].start = 'wrong'; },
    r => { r[2].secret = 'private'; }, r => { r[2].charge.input++; },
    r => r.splice(3, 1), r => r.pop(), r => r.push({ complete: 'example' }),
    r => { r.at(-3).start = 'wrong'; }, r => r.push(charge(1, 2, 3)),
  ]) {
    const copy = structuredClone(rows);
    change(copy);
    assert.throws(() => parsePartial(study, encode(copy)));
  }
  assert.throws(() => parsePartial(study, raw.trimEnd()));
  assert.throws(() => parsePartial(study, 'private\n'), /Malformed interrupted ledger/);
  assert.throws(() => subset({ ...study, blocks: [block] }));
});

test('public partial evidence rejects invented outcomes, leaked fields and reordered or altered charges', () => {
  for (const change of [
    e => { e.pending.pass = true; }, e => { e.pending.id = 'wrong'; },
    e => { e.pending.calls.reverse(); }, e => { e.pending.calls[0].output++; },
    e => { e.blocks[0].trials.pop(); }, e => { e.blocks[0].trials[0].pass = true; },
    e => { e.blocks[0].trials[0].calls[0].cacheRead--; }, e => { e.reviews.pop(); },
    e => { e.answer = 'private'; }, e => { e.pending.calls[1].path = 'private'; },
  ]) {
    const copy = structuredClone(evidence);
    change(copy);
    assert.throws(() => checkPartial(study, copy));
  }
});
