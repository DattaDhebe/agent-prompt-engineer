import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '../eval/run.mjs';
import { role } from '../eval/agent/retry/client.mjs';
import { checkUsage, protocol, usage } from '../eval/agent/retry/run.mjs';
import { record, validate, verify } from '../eval/agent/retry/report.mjs';

const study = await protocol();
const close = (actual, expected) => assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-12,
  actual + ' vs ' + expected);

test('retry pairs six independent requests per workload while rotating clients, arms and tasks', () => {
  const { plan, items, blocks, planSha256 } = study;
  assert.equal(planSha256, '515401e41533ae0ebb98450df1dc4761e767e689fd153cf31b5f097e0e721719');
  assert.equal(plan.suiteSha256, sha256(JSON.stringify(items)));
  assert.deepEqual(plan.workloads.map(w => items.filter(t => t.workload === w).length), [6, 6, 6, 6]);
  assert.equal(new Set(items.map(t => t.request)).size, 24);
  assert.equal(blocks.length, 12);
  const requests = new Map(items.map(t => [t.id, t.request]));
  const order = ['codex baseline', 'codex optimized', 'claude optimized', 'claude baseline'];
  for (const repeat of [1, 2, 3]) {
    const round = blocks.filter(b => b.repeat === repeat);
    assert.deepEqual(round.map(b => b.agent + ' ' + b.arm), repeat === 2 ? order.toReversed() : order);
    const { schedule } = round[0];
    assert.equal(schedule.length, 24);
    assert.equal(schedule[0].id, 'retry-' + plan.workloads[repeat - 1] + '-0' + repeat);
    assert.deepEqual(new Map(schedule.map(t => [t.id, t.request])), requests);
    for (const b of round) assert.deepEqual(b.schedule, schedule);
  }
});

test('only optimized retries shorten the role, with different token limits for each client and role', () => {
  const steps = [0, 1, 2, 3];
  assert.deepEqual(steps.map(i => role('baseline', i)), steps.map(() => 'small'));
  assert.deepEqual(steps.map(i => role('optimized', i)), ['small', 'small', 'compact', 'compact']);
  for (const n of [-1, 1.5, 4, '2']) assert.throws(() => role('optimized', n));
  assert.throws(() => role('other', 1));
  for (const [agent, standard, short] of [['codex', 4096, 1000], ['claude', 1000, 300]]) {
    for (const compact of [false, true]) {
      const floor = compact ? short : standard;
      const row = { input: 0, cacheRead: floor, cacheWrite: 0, output: 1, extraCost: 0, status: 'client' };
      const check = patch => checkUsage(agent, { ...row, ...patch }, compact ? 2 : 1, compact);
      check({});
      check({ output: 12287 - floor });
      for (const patch of [{ cacheRead: floor - 1 }, { output: 12288 - floor }, { output: 0 },
        { input: -1 }, { cacheRead: floor + 0.5 }, { cacheWrite: 1 }, { extraCost: 1 }, { status: 'other' }]) {
        assert.throws(() => check(patch));
      }
    }
  }
});

test('record keeps exact nonblank equality within each task without publishing replies or requests', async () => {
  const text = 'Synthetic reply';
  const schedule = study.items.filter(t => t.workload === 'classification').slice(0, 3);
  const block = { ...study.blocks[0], schedule };
  const subset = { ...study, blocks: [block] };
  const warmup = { input: 5000, cacheRead: 0, cacheWrite: 0, output: 5, extraCost: 0,
    status: 'verified', call: { compact: false }, log: text };
  const answers = [[text, text, text], [text, text + ' ', text], [' ', ' ', schedule[2].expected]];
  const trials = schedule.flatMap(({ id }, i) => answers[i].map(answer => ({ ...warmup, id, answer })));
  const data = await record(subset, [{ warmup, trials }], []);
  validate(subset, data);
  assert.deepEqual(data.blocks[0].tasks.map(t => t.calls.map(c => c.same)),
    [[false, true, true], [false, false, false], [false, false, false]]);
  assert.equal(data.blocks[0].tasks[2].calls[2].pass, true);
  const published = JSON.stringify(data);
  for (const value of [text, sha256(text), schedule[0].request]) assert.ok(!published.includes(value));
});

// Each letter represents a distinct delivered reply within one task. Only P passes.
// Writing buys all three replies, even for first and second passes.
function fixture() {
  const reviews = [];
  const keys = new Map();
  const blocks = study.blocks.map(({ agent, arm, repeat, schedule }) => {
    const { toolsHash, developerParts } = study.tools[agent];
    const setup = { input: 5000 + repeat * 100, output: 5, cacheRead: 0, cacheWrite: 0, extraCost: 0,
      status: agent === 'codex' ? 'verified' : 'client', compact: false };
    const tasks = schedule.map(({ id }) => {
      const writing = id.startsWith('retry-writing-');
      const sequence = ['P', 'AP', 'AAP', 'AAA', 'ABP', 'ABC'][Number(id.at(-1)) - 1];
      const replies = writing ? sequence.padEnd(3, 'P') : sequence;
      const calls = Array.from(replies, (reply, i) => {
        const compact = arm === 'optimized' && i > 0;
        const pass = reply === 'P';
        const call = { ...setup, input: compact ? 1000 : 5000, cacheRead: 100, compact,
          pass, empty: false, same: reply === replies[i - 1] };
        if (writing) {
          if (!keys.has(id + reply)) {
            keys.set(id + reply, reviews.length);
            reviews.push(pass ? ['0111', '1011', '1101'] : ['1111', '1110', '1110']);
          }
          call.review = keys.get(id + reply);
        }
        return call;
      });
      return { id, calls };
    });
    return { agent, arm, repeat, tasks, setup, toolsHash, developerParts, version: study.plan.agents[agent],
      modelDigest: study.models.small.digest, planSha256: study.planSha256 };
  });
  return { blocks, reviews };
}

test('retry charges all calls, splits third attempts by prior equality and replays writing to first pass', () => {
  const { results, stopped, qualifies } = verify(study, fixture());
  assert.deepEqual(qualifies, { codex: true, claude: true });
  for (const mode of ['observed', 'cold']) {
    const standard = 5000 + 4 * 5 + (mode === 'cold' ? 100 : 10);
    const compact = standard - 4000;
    const group = results[mode].codex.code;
    const { optimized, detail } = group;
    assert.deepEqual([optimized.attempts, optimized.first, optimized.success], [18, 3, 12]);
    assert.deepEqual([optimized.firstAccuracy, optimized.eventualAccuracy], [3 / 18, 12 / 18]);
    const { calls, first, second, third, failed, identical, other } = detail.optimized;
    assert.deepEqual([calls, first, second, third, failed], [45, 3, 3, 6, 6]);
    for (const pair of [identical, other]) {
      assert.deepEqual([pair.sequences, pair.distinct, pair.recovered], [6, 2, 3]);
      close(pair.cost, 6 * compact / 1e6);
    }
    assert.deepEqual([identical.repeated, other.repeated], [3, 0]);
    const setup = 5220 * 18 / 200;
    close(group.baseline.costPerSuccess, (45 * standard + setup) / 12e6);
    close(optimized.costPerSuccess, (18 * standard + 27 * compact + setup) / 12e6);
    close(group.byRepeat[0].optimized.setup, 5120 / 1e6);
    assert.deepEqual(stopped[mode].codex.code, group);
    const writing = results[mode].codex.writing;
    assert.equal(writing.detail.optimized.calls, 54);
    close(writing.optimized.costPerSuccess, (18 * standard + 36 * compact + setup) / 12e6);
    assert.deepEqual(stopped[mode].codex.writing, group);
  }
});

test('metered failures stay charged while a missing charge withholds only the affected comparison', () => {
  const data = fixture();
  const third = b => b.tasks.find(t => t.id === 'retry-code-06').calls[2];
  Object.assign(third(data.blocks[0]), { status: 'metered-exit', empty: true, output: 905 });
  const missing = third(data.blocks[2]);
  Object.assign(missing, { status: 'unknown-exit', empty: true, ...usage({}) });
  const { results, qualifies } = verify(study, data);
  assert.deepEqual(qualifies, { codex: true, claude: false });
  for (const { codex, claude } of Object.values(results)) {
    assert.equal(codex.code.detail.baseline.exits, 1);
    assert.equal(codex.code.baseline.output, 45 * 5 + 900);
    assert.equal(claude.code.detail.optimized.other.cost, null);
    assert.equal(claude.code.inconclusive, true);
    for (const row of [claude.code, ...claude.code.byRepeat]) {
      assert.deepEqual([row.savings, row.baseline.costPerSuccess, row.optimized.costPerSuccess], [null, null, null]);
    }
    assert.equal(claude.writing.meetsTarget, true);
  }
  missing.input = 0;
  assert.throws(() => validate(study, data), /missing usage/);
});

test('retry rejects changes to frozen inputs, task order, stopping, grades, roles and public fields', () => {
  for (const change of [
    b => { b.planSha256 = 'changed'; }, b => { b.toolsHash = 'changed'; }, b => { b.modelDigest = 'changed'; },
    b => { b.setup.compact = true; }, b => { b.setup.cacheRead = 1; }, b => { b.setup.status = 'metered-exit'; },
    b => b.tasks.reverse(), b => b.tasks.pop(), b => { b.tasks[0].request = 'private'; },
    (_, c) => c.pop(), (_, c) => c.push(c[2]), (_, c) => { c[0].pass = true; },
    (_, c) => { c[0].compact = true; }, (_, c) => { c[1].compact = false; },
    (_, c) => { c[0].same = true; }, (_, c) => { c[1].empty = true; }, (_, c) => { c[2].same = true; },
    (_, c) => { c[2].empty = true; }, (_, c) => { c[2].status = 'metered-exit'; },
    (_, c) => { c[0].answer = 'private'; }, (_, c) => { c[1].hash = sha256('private'); },
    (_, c, w) => w.pop(), (_, c, w) => { w[1].same = false; }, (_, c, w) => { w[0].pass = false; },
    (_, c, w, data) => data.reviews.push(['1111', '1111', '1111']),
    (_, c, w, data) => { data.blocks[2].setup.status = 'verified'; },
  ]) {
    const data = fixture();
    const block = data.blocks[1];
    const calls = id => block.tasks.find(t => t.id === 'retry-' + id).calls;
    change(block, calls('code-03'), calls('writing-01'), data);
    assert.throws(() => validate(study, data), Error, String(change));
  }
});

test('first or eventual losses in one repeat veto pooled savings, and zero passes give no price', () => {
  const data = fixture();
  const [one, two] = data.blocks.filter(b => b.agent === 'codex' && b.arm === 'optimized')
    .map(b => b.tasks.filter(t => t.id.startsWith('retry-code-')));
  const task = (round, n) => round.find(t => t.id === 'retry-code-0' + n);
  task(one, 3).calls[2].pass = false;
  task(two, 6).calls[2].pass = true;
  const report = verify(study, data);
  const group = report.results.observed.codex.code;
  assert.ok(group.savings > 0.3 && group.optimized.success === group.baseline.success);
  assert.deepEqual(group.byRepeat.map(r => r.meetsTarget), [false, true, true]);
  assert.equal(group.inconclusive, true);
  assert.equal(report.qualifies.codex, false);
  task(one, 3).calls[2].pass = true;
  task(one, 1).calls = structuredClone(task(one, 2).calls);
  const first = verify(study, data).results.observed.codex.code;
  assert.ok(first.savings > 0.3 && !first.meetsTarget && first.lost === 1);
  for (const t of one) t.calls = structuredClone(task(one, 4).calls);
  const zero = verify(study, data).results.observed.codex.code;
  assert.equal(zero.inconclusive, true);
  assert.equal(zero.byRepeat[0].optimized.costPerSuccess, null);
  assert.equal(zero.byRepeat[0].savings, null);
});

test('either full input prices or the stop-at-first writing replay can veto a passing comparison', () => {
  const data = fixture();
  for (const b of data.blocks.filter(b => b.arm === 'optimized')) {
    for (const { id, calls } of b.tasks) for (const c of calls.slice(1)) {
      if (b.agent === 'codex' && id.startsWith('retry-code-')) c.cacheRead = 3000;
      if (b.agent === 'claude' && id.startsWith('retry-writing-')) c.input = 2500;
    }
  }
  const { results, stopped, qualifies } = verify(study, data);
  assert.equal(results.observed.codex.code.meetsTarget, true);
  assert.equal(results.cold.codex.code.meetsTarget, false);
  for (const mode of ['observed', 'cold']) {
    assert.equal(results[mode].claude.writing.meetsTarget, true);
    assert.equal(stopped[mode].claude.writing.meetsTarget, false);
  }
  assert.deepEqual(qualifies, { codex: false, claude: false });
});
