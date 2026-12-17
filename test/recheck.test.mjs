import assert from 'node:assert/strict';
import test from 'node:test';
import { readText } from '../eval/run.mjs';
import { atReadRate } from '../eval/agent/cache/pricing.mjs';
import { protocol as firstStudy } from '../eval/agent/prefix/run.mjs';
import { verify } from '../eval/agent/prefix/report.mjs';
import { protocol, published } from '../eval/agent/recheck/run.mjs';
import { screen as repair } from '../eval/agent/repair/screen.mjs';
import { screen as broader } from '../eval/agent/function/screen.mjs';

const study = await protocol();
const data = JSON.parse(await readText(new URL('../eval/agent/recheck/results.json', import.meta.url)));
const reports = await published();
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12);

test('the replication uses 16 new requests, 192 attempts and 12 warmups in paired rotations', async () => {
  const original = await firstStudy();
  const requests = new Set(original.items.map(t => t.request));
  assert.equal(study.items.length, 16);
  assert.ok(study.items.every(t => !requests.has(t.request)));
  assert.deepEqual(data.reviews, []);
  assert.equal(data.blocks.length, 12);
  for (const block of data.blocks) {
    const offset = block.repeat - 1;
    const ids = study.items.map(t => t.id);
    assert.deepEqual(block.trials.map(t => t.id), ids.slice(offset).concat(ids.slice(0, offset)));
    assert.ok(block.setup.input > 0);
    assert.equal(block.setup.cacheRead, 0);
  }
});

test('missing attempts, extra private fields, mismatched setups and fabricated delivery fail verification', () => {
  for (const change of [
    d => d.blocks.splice(1, 1),
    d => d.blocks[0].trials.pop(),
    d => d.blocks[1].trials.reverse(),
    d => { d.blocks[0].planSha256 = 'changed'; },
    d => { d.blocks[0].setup.cacheRead = 1; },
    d => { d.blocks[0].trials[0].answer = 'private'; },
    d => { d.blocks[0].trials[0].first = false; },
    d => { d.blocks[0].trials[0].delivered = false; },
    d => { d.blocks[0].trials[0].changed = true; },
    d => { d.blocks[0].trials[0].cacheRead = -1; },
  ]) {
    const copy = structuredClone(data);
    change(copy);
    assert.throws(() => verify(study, copy));
  }
});

test('formatting changes grades on the same calls and each setup is charged once per 200 tasks', () => {
  for (const agent of ['codex', 'claude']) {
    for (const arm of ['baseline', 'optimized']) {
      const blocks = data.blocks.filter(b => b.agent === agent && b.arm === arm);
      assert.deepEqual(blocks.map(b => b.repeat), [1, 2, 3]);
      const trials = blocks.flatMap(b => b.trials);
      for (const [mode, read] of [['observed', 0.1], ['cold', 1]]) {
        const spend = r => (r.input + read * r.cacheRead + 4 * r.output) / 1e6 + r.extraCost;
        const setup = blocks.reduce((sum, b) => sum + spend(b.setup), 0) / 3;
        const variable = trials.reduce((sum, t) => sum + spend(t), 0);
        for (const [name, views] of Object.entries(reports)) {
          const result = views[mode][agent].extraction;
          const r = result[arm];
          const field = name === 'both' || (name === 'combined' && arm === 'optimized') ? 'delivered' : 'success';
          assert.equal(r.attempts, 48);
          assert.equal(r.first, trials.filter(t => t[field]).length);
          assert.equal(r.first, r.success);
          close(r.costPerSuccess, (setup * 48 / 200 + variable) / r.success);
          result.byRepeat.forEach((rep, i) => close(rep[arm].setup, spend(blocks[i].setup)));
        }
      }
    }
  }
});

test('discounted reads alone cannot qualify the cache change for either client', () => {
  const { both, raw, combined } = reports;
  for (const [agent, passes, original] of [
    ['codex', [[10, 12], [11, 11], [10, 11]], 17],
    ['claude', [[9, 9], [9, 8], [9, 8]], 4],
  ]) {
    const r = both.observed[agent].extraction;
    assert.deepEqual(r.byRepeat.map(t => [t.baseline.first, t.optimized.first]), passes);
    assert.equal(raw.observed[agent].extraction.baseline.first, original);
    assert.equal(both.cold[agent].extraction.meetsTarget, false);
    assert.equal(combined.cold[agent].extraction.meetsTarget, true);
    assert.deepEqual(r.prices, agent === 'codex' ? { min: 0, max: 38 } : null);
    for (let pct = 0; pct <= 100; pct++) {
      assert.equal(atReadRate(r, pct / 100).meets, agent === 'codex' && pct <= 38);
    }
  }
  assert.equal(raw.observed.claude.extraction.byRepeat[0].optimized.costPerSuccess, null);
});

test('both JavaScript reminders stop before inference for different reasons', async () => {
  assert.deepEqual(await repair(), { eligible: 24, recognized: 6, unrelated: 36, falseSelections: 0,
    tasks: 10, selected: 0, proceed: false });
  assert.deepEqual(await broader(), { eligible: 30, recognized: 6, unrelated: 45, falseSelections: 1,
    tasks: 10, selected: 3, proceed: false });
});
