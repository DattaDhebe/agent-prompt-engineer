import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '../eval/run.mjs';
import { commonRole } from '../eval/agent/common/role.mjs';
import { protocol, source } from '../eval/agent/lean/run.mjs';
import { verify } from '../eval/agent/lean/report.mjs';

const study = await protocol();
const agents = ['codex', 'claude'];
const arms = ['small', 'compact', 'revised'];

test('lean freezes the same common role and single repair reminder for both clients', async () => {
  const { reminder, sources } = JSON.parse(await source('plan.json'));
  assert.equal(study.planSha256, '44460266d1636596d07690f847597032c52abd272ba73a416a4fa519aa3b00ec');
  for (const file of ['run.mjs', 'report.mjs', '../common/role.mjs', '../revision/client.mjs']) {
    assert.equal(sha256(await source(file)), sources[file]);
  }
  assert.match(commonRole, /This session is read-only/);
  assert.match(reminder, /^For a function-only repair,/);
  for (const agent of agents) assert.deepEqual(study.revisions[agent], { chosen: ['code'], suffix: reminder });
  for (const arm of arms) assert.deepEqual(study.models[arm], study.models.small);
});

test('lean rotates all setups and pairs every unchanged local request in each round', async () => {
  const { blocks, items, plan } = study;
  const files = ['code', 'exact', 'writing'];
  const cases = (await Promise.all(files.map(async f => JSON.parse(await source('../local/' + f + '.json'))))).flat();
  assert.deepEqual(items, cases);
  assert.equal(plan.suiteSha256, sha256(JSON.stringify(cases)));
  assert.deepEqual(plan.workloads.map(w => items.filter(t => t.workload === w).length), [8, 8, 8, 8]);
  const requests = new Map(items.map(t => [t.id, t.request]));
  assert.equal(requests.size, 32);
  assert.equal(new Set(requests.values()).size, 32);
  assert.equal(plan.repeats, 3);
  assert.equal(blocks.length, 18);
  for (const repeat of [1, 2, 3]) {
    const round = blocks.filter(b => b.repeat === repeat);
    const { schedule } = round[0];
    assert.deepEqual(schedule[0], { id: 'warmup', request: plan.warmup });
    assert.equal(schedule.length, 33);
    assert.deepEqual(new Map(schedule.slice(1).map(t => [t.id, t.request])), requests);
    const order = [...arms.slice(repeat - 1), ...arms.slice(0, repeat - 1)];
    for (const agent of agents) assert.deepEqual(round.filter(b => b.agent === agent).map(b => b.arm), order);
    for (const b of round) assert.deepEqual(b.schedule, schedule);
  }
  assert.equal(new Set(blocks.map(b => b.schedule[1].id)).size, 3);
});

// Reuse the public revision block identities and ordering, with synthetic grades and charges.
const previous = JSON.parse(await source('../revision/results.json'));
function fixture() {
  const writing = study.items.filter(t => t.workload === 'writing').map(t => t.id);
  const reviews = writing.map(() => ['0111', '1011', '1101']);
  const setup = { input: 5000, output: 5, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
  const blocks = previous.blocks.map(({ trials, ...b }) => ({
    ...b, planSha256: study.planSha256, setup: { ...setup },
    trials: trials.map(t => {
      const id = t.id.replace(/^general-/, 'local-');
      const review = writing.indexOf(id);
      return { ...setup, id, repeat: b.repeat, status: b.start, cacheRead: 100,
        input: { small: 5000, compact: 2000, revised: 1500 }[b.arm],
        first: true, success: true, delivered: true, changed: false,
        ...(review < 0 ? {} : { review, checks: '1111' }) };
    }),
  }));
  return { blocks, reviews };
}

test('lean charges failed exits, withholding only comparisons with missing usage', () => {
  const data = fixture();
  const firstCode = (agent, arm) => data.blocks.find(b => b.agent === agent && b.arm === arm && b.repeat === 1)
    .trials.find(t => t.id === 'local-code-01');
  const failed = { first: false, success: false, delivered: false };
  Object.assign(firstCode('codex', 'small'), failed, { status: 'metered-exit', output: 905 });
  const missing = firstCode('claude', 'compact');
  Object.assign(missing, failed, { status: 'unknown-exit', input: null, output: null,
    cacheRead: null, cacheWrite: null, extraCost: null });
  const { results, prior, change, qualifies, metering } = verify(study, data);
  assert.deepEqual(qualifies, { codex: true, claude: false });
  assert.equal(metering.codex['metered-exit'], 1);
  assert.equal(metering.claude['unknown-exit'], 1);
  for (const mode of ['observed', 'cold']) {
    const { baseline, gained } = results[mode].codex.code;
    assert.equal(gained, 1);
    assert.equal(baseline.attempts, 24);
    assert.equal(baseline.first, 23);
    const warmup = 5000 + 4 * 5;
    const usage = 24 * (5000 + 4 * 5 + (mode === 'cold' ? 100 : 10)) + 4 * 900;
    const expected = (usage + 24 * warmup / 200) / (23 * 1e6);
    assert.ok(Math.abs(baseline.costPerSuccess - expected) < 1e-12);
    assert.equal(results[mode].claude.code.meetsTarget, true);
    for (const [comparison, compact] of [[prior, 'optimized'], [change, 'baseline']]) {
      const group = comparison[mode].claude.code;
      assert.equal(group.interruption, true);
      assert.equal(group.savings, null);
      assert.equal(group[compact].attempts, 24);
      assert.equal(group[compact].success, 23);
      assert.equal(group[compact].costPerSuccess, null);
      assert.ok(Number.isFinite(comparison[mode].claude.writing.savings));
    }
  }
  missing.input = 0;
  assert.throws(() => verify(study, data), /Invalid turn status/);
});

test('lean rejects unmatched trials, passes on exits and private output fields', () => {
  for (const mutate of [
    b => { b.planSha256 = previous.blocks[0].planSha256; },
    b => { b.trials[0].id = b.trials[1].id; },
    b => { b.trials[0].status = 'metered-exit'; },
    b => { b.setup.answer = 'private'; },
    b => { b.trials[0].answer = 'private'; },
    b => { b.trials[0].request = 'private'; },
    (_, reviews) => { reviews[0].push('private'); },
  ]) {
    const { blocks, reviews } = fixture();
    mutate(blocks[0], reviews);
    assert.throws(() => verify(study, { blocks, reviews }));
  }
});

test('all 576 public grades reproduce the decisions and per-round pass counts', async () => {
  const data = JSON.parse(await source('results.json'));
  const { results, prior, change, metering, qualifies } = verify(study, data);
  assert.equal(data.reviews.length, 104);
  assert.equal(data.reviews.filter(v => new Set(v).size === 1).length, 97);
  assert.equal(metering.codex.verified, 288);
  assert.equal(metering.claude.client, 288);
  assert.deepEqual(qualifies, { codex: false, claude: false });
  const expected = {
    codex: [['000', '111', '111'], ['666', '666', '666'], ['777', '677', '566'], ['334', '332', '323']],
    claude: [['111', '111', '111'], ['666', '666', '666'], ['666', '454', '666'], ['433', '333', '333']],
  };
  const doc = await source('README.md');
  for (const agent of agents) {
    for (const [i, topic] of study.plan.workloads.entries()) {
      const primary = results.observed[agent][topic];
      const full = results.cold[agent][topic];
      const runs = (group, side) => group.byRepeat.map(r => r[side].first).join('');
      assert.deepEqual([runs(primary, 'baseline'), runs(prior.observed[agent][topic], 'optimized'),
        runs(primary, 'optimized')], expected[agent][i]);
      assert.deepEqual(change.observed[agent][topic].optimized, primary.optimized);
      const passes = [primary, full].every(t => t.meetsTarget && !t.inconclusive);
      assert.equal(passes, topic === 'extraction' || agent === 'claude' && topic !== 'writing');
      const label = (agent === 'codex' ? 'Codex' : 'Claude Code') + ' · ' + (topic === 'code' ? 'repair' : topic);
      const pct = n => n === null ? 'Undefined' : (100 * n).toFixed(1) + '%';
      const price = n => n === null ? 'Undefined' : '$' + n.toFixed(6);
      const pair = r => r.baseline.first + '→' + r.optimized.first;
      assert.ok(doc.includes('| ' + [label, primary.byRepeat.map(pair).join(', '), pair(primary),
        price(primary.baseline.costPerSuccess) + ' → ' + price(primary.optimized.costPerSuccess),
        pct(primary.savings), pct(full.savings), passes ? 'Yes' : 'No'].join(' | ') + ' |'));
    }
  }
});
