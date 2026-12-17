import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol, source } from '../eval/agent/confirm/run.mjs';
import { verify } from '../eval/agent/confirm/report.mjs';
import { protocol as prior } from '../eval/agent/route/run.mjs';
import { verify as first } from '../eval/agent/route/report.mjs';

const [study, original] = await Promise.all([protocol(), prior()]);
const evidence = async () => JSON.parse(await source('results.json'));
const workloads = ['code', 'extraction', 'classification', 'writing'];

test('Claude replication changes the tasks and alternates the two roles in matched blocks', () => {
  const { blocks, items, models, plan } = study;
  assert.deepEqual(plan.agents, { claude: original.plan.agents.claude });
  assert.deepEqual(models, { small: original.models.small, compact: original.models.small });
  assert.deepEqual(plan.workloads, workloads);
  assert.equal(plan.uses, 200);
  assert.equal(items.length, 32);
  assert.equal(new Set([...items, ...original.items].map(t => t.request)).size, 56);
  assert.equal(items.flatMap(t => t.tests ?? []).length, 83);
  assert.deepEqual(blocks.map(b => b.arm), ['small', 'compact', 'compact', 'small', 'small', 'compact']);
  assert.equal(new Set(blocks.map(b => b.schedule[1].id)).size, 3);
  for (const [i, b] of blocks.entries()) {
    assert.equal(b.agent, 'claude');
    assert.equal(b.repeat, Math.floor(i / 2) + 1);
    assert.deepEqual(b.schedule, blocks[i - i % 2].schedule);
    assert.deepEqual(b.schedule[0], { id: 'warmup', request: plan.warmup });
    assert.deepEqual(b.schedule.slice(1).map(t => t.request).sort(), items.map(t => t.request).sort());
  }
});

const close = (actual, expected) => expected === null ? assert.equal(actual, null) :
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-12, actual + ' vs ' + expected);

function audit(study, data, { results, qualifies }, size) {
  let eligible = true;
  for (const mode of ['observed', 'cold']) for (const workload of workloads) {
    const ids = study.items.filter(t => t.workload === workload).map(t => t.id);
    const report = results[mode].claude[workload];
    assert.equal(report.byRepeat.length, 3);
    // Integer cents per million tokens. Give each attempted task 1/200 of its own block's warmup.
    const price = t => 100 * t.input + 400 * t.output + (mode === 'cold' ? 100 : 10) * t.cacheRead +
      (mode === 'cold' ? 100 : 125) * t.cacheWrite + 1e8 * t.extraCost;
    const runs = [report, ...report.byRepeat].map((row, repeat) => {
      function cost(summary, arm) {
        const blocks = data.blocks.filter(b => b.agent === 'claude' && b.arm === arm && (!repeat || b.repeat === repeat));
        const rows = blocks.flatMap(b => b.trials.filter(t => ids.includes(t.id)));
        const passes = rows.filter(t => t.delivered).length;
        const setup = blocks.reduce((s, b) => s + price(b.setup), 0);
        const spent = rows.reduce((s, t) => s + price(t), 0);
        const total = 200 * spent + size * setup;
        assert.equal(rows.length, size * (repeat ? 1 : 3));
        assert.equal(summary.attempts, rows.length);
        assert.equal(summary.first, passes);
        assert.equal(summary.success, passes);
        close(summary.variableCost, spent / 1e8);
        close(summary.setup, setup / blocks.length / 1e8);
        close(summary.costPerSuccess, passes ? total / (200 * passes * 1e8) : null);
        return { passes, total };
      }
      const a = cost(row.baseline, 'small'), b = cost(row.optimized, 'compact');
      const ratio = a.passes && b.passes ? b.total * a.passes / (a.total * b.passes) : null;
      const pass = ratio !== null && ratio <= 0.7 && b.passes >= a.passes;
      close(row.savings, ratio === null ? null : 1 - ratio);
      if (repeat) assert.equal(row.meetsTarget, pass);
      return { ratio, pass };
    });
    assert.equal(report.meetsTarget, runs.every(r => r.pass));
    assert.equal(report.inconclusive, runs.some(r => r.ratio === null || r.pass !== runs[0].pass));
    eligible &&= runs.every(r => r.pass);
  }
  assert.equal(qualifies.claude, eligible);
}

test('Claude must pass all workloads, repeats and prices independently on each sample', async () => {
  const before = JSON.parse(await source('../route/results.json'));
  const after = await evidence();
  audit(original, before, first(original, before), 6);
  audit(study, after, verify(study, after), 8);
});

test('replication rejects altered identities, missing charges, reordered turns, private text and invalid votes', async () => {
  const record = await evidence();
  for (const change of [
    b => { b.modelDigest = original.models.original.digest; },
    b => { b.planSha256 = original.planSha256; },
    b => { b.compact = !b.compact; },
    b => { delete b.setup.input; },
    b => { b.trials.reverse(); },
    b => { b.trials[0].answer = 'private'; },
    (_, votes) => { votes[0].pop(); },
  ]) {
    const data = structuredClone(record);
    change(data.blocks[0], data.reviews);
    assert.throws(() => verify(study, data));
  }
});
