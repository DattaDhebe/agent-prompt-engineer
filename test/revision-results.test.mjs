import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol, source } from '../eval/agent/revision/run.mjs';
import { verify } from '../eval/agent/revision/report.mjs';

const study = await protocol();
const workload = new Map(study.items.map(t => [t.id, t.workload]));
const pairs = [['results', 'small', 'revised'], ['prior', 'small', 'compact'], ['change', 'compact', 'revised']];
const failed = { first: false, success: false, delivered: false };
const close = (actual, expected) => expected === null ? assert.equal(actual, null) :
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-12, actual + ' vs ' + expected);

function fixture() {
  const writing = study.items.filter(t => t.workload === 'writing').map(t => t.id);
  const reviews = writing.map(() => ['0111', '1011', '1101']);
  const blocks = study.blocks.map(({ agent, arm, repeat, schedule }) => {
    const { toolsHash, developerParts } = study.tools[agent];
    const compact = arm !== 'small';
    const start = agent === 'codex' ? 'verified' : 'client';
    const setup = { input: 5000 + repeat * 100, output: 5, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
    const trials = schedule.slice(1).map(({ id }, i) => {
      const changed = id === 'general-extraction-01' && arm === 'revised';
      const review = writing.indexOf(id);
      return { id, repeat, status: start, input: { small: 5000, compact: 4200, revised: 1400 }[arm],
        cacheRead: 300, cacheWrite: 0, output: 10 + i, extraCost: 0,
        first: !changed, success: !changed, delivered: true, changed,
        ...(review < 0 ? {} : { review, checks: '1111' }) };
    });
    return { agent, arm, repeat, version: study.plan.agents[agent], planSha256: study.planSha256,
      toolsHash, developerParts, modelDigest: study.models[arm].digest, compact,
      stable: compact && agent === 'codex', start, setup, trials };
  });
  return { blocks, reviews };
}

function checkArm(summary, blocks, matching, price, missing) {
  const rows = blocks.flatMap(matching);
  const passes = rows.filter(t => t.delivered).length;
  assert.equal(summary.attempts, 8 * blocks.length);
  assert.equal(summary.first, passes);
  assert.equal(summary.success, passes);
  close(summary.firstAccuracy, passes / rows.length);
  close(summary.eventualAccuracy, passes / rows.length);
  if (missing) {
    assert.equal(summary.costPerSuccess, null);
    return { passes, total: null };
  }
  const warmups = blocks.reduce((n, b) => n + price(b.setup), 0);
  const spent = rows.reduce((n, t) => n + price(t), 0);
  const total = 200 * spent + 8 * warmups;
  close(summary.setup, warmups / blocks.length / 1e8);
  close(summary.variableCost, spent / 1e8);
  close(summary.costPerSuccess, passes ? total / (200 * passes * 1e8) : null);
  return { passes, total };
}

function audit(data) {
  const report = verify(study, structuredClone(data));
  for (const agent of ['codex', 'claude']) {
    const blocks = data.blocks.filter(b => b.agent === agent);
    const trials = blocks.flatMap(b => b.trials);
    assert.equal(trials.length, 288);
    const statuses = { client: 0, verified: 0, 'metered-exit': 0, 'unknown-exit': 0 };
    for (const t of trials) {
      statuses[t.status]++;
      assert.equal(t.first, t.success);
      if (!t.changed) assert.equal(t.delivered, t.success);
      if (t.status.endsWith('exit')) assert.equal(t.delivered, false);
      if (t.checks) {
        const votes = data.reviews[t.review];
        const pass = [0, 1, 2, 3].every(i => votes.filter(v => v[i] === '1').length >= 2);
        assert.equal(t.first, pass);
      }
    }
    assert.deepEqual(report.metering[agent], statuses);
    let eligible = !statuses['unknown-exit'];
    for (const [view, before, after] of pairs) for (const mode of ['observed', 'cold']) {
      // Integer cents per million tokens. Count failed calls and 8/200 of each warmup.
      const price = t => 100 * t.input + 400 * t.output + (mode === 'cold' ? 100 : 10) * t.cacheRead +
        (mode === 'cold' ? 100 : 125) * t.cacheWrite + 1e8 * t.extraCost;
      for (const key of study.plan.workloads) {
        const group = report[view][mode][agent][key];
        const selected = blocks.filter(b => [before, after].includes(b.arm));
        const matching = b => b.trials.filter(t => workload.get(t.id) === key);
        const missing = selected.flatMap(matching).some(t => t.status === 'unknown-exit');
        assert.deepEqual(group.byRepeat.map(r => r.repeat), [1, 2, 3]);
        const runs = [group, ...group.byRepeat].map((row, repeat) => {
          const subset = arm => selected.filter(b => b.arm === arm && (!repeat || b.repeat === repeat));
          const a = checkArm(row.baseline, subset(before), matching, price, missing);
          const b = checkArm(row.optimized, subset(after), matching, price, missing);
          const ratio = missing || !a.passes || !b.passes ? null : b.total * a.passes / (a.total * b.passes);
          close(row.savings, ratio === null ? null : 1 - ratio);
          const pass = ratio !== null && ratio <= 0.7 && b.passes >= a.passes;
          if (repeat) assert.equal(row.meetsTarget, pass);
          if (missing) assert.equal(row.interruption, true);
          return { ratio, pass };
        });
        const all = runs.every(r => r.pass);
        assert.equal(group.meetsTarget, all);
        assert.equal(group.inconclusive, runs.some(r => r.ratio === null || r.pass !== runs[0].pass));
        if (view === 'results') eligible &&= all;
      }
    }
    assert.equal(report.qualifies[agent], eligible);
  }
  return report;
}

test('synthetic revision charges metered failures and uses delivered grades for all three comparisons', () => {
  const data = fixture();
  const block = data.blocks.find(b => b.agent === 'codex' && b.arm === 'small');
  Object.assign(block.trials.find(t => workload.get(t.id) === 'code'), failed, { status: 'metered-exit', output: 900 });
  const report = audit(data);
  assert.deepEqual(report.qualifies, { codex: true, claude: true });
  assert.equal(report.results.observed.codex.code.gained, 1);
  assert.equal(report.prior.observed.codex.code.gained, 1);
  assert.equal(report.change.observed.codex.code.gained, 0);
  assert.equal(report.prior.observed.codex.code.meetsTarget, false);
});

test('synthetic unknown exit in compact disqualifies only that client, keeping primary prices', () => {
  const data = fixture();
  const block = data.blocks.find(b => b.agent === 'claude' && b.arm === 'compact');
  const row = block.trials.find(t => workload.get(t.id) === 'code');
  Object.assign(row, failed, { status: 'unknown-exit', input: null, output: null, cacheRead: null,
    cacheWrite: null, extraCost: null });
  assert.deepEqual(audit(data).qualifies, { codex: true, claude: false });
  row.input = 0;
  assert.throws(() => verify(study, data));
});

test('synthetic cold price failure, lower accuracy or no successes in one repeat blocks qualification', () => {
  const data = fixture();
  const block = data.blocks.find(b => b.agent === 'codex' && b.arm === 'revised');
  const code = block.trials.filter(t => workload.get(t.id) === 'code');
  for (const t of code) t.cacheRead = 3000;
  const report = audit(data);
  assert.equal(report.results.observed.codex.code.meetsTarget, true);
  assert.equal(report.qualifies.codex, false);
  for (const t of code) t.cacheRead = 300;
  Object.assign(code[0], failed);
  const decline = audit(data).results.observed.codex.code;
  assert.ok(decline.savings > 0.30 && !decline.meetsTarget);
  assert.equal(decline.lost, 1);
  for (const t of code) Object.assign(t, failed);
  assert.equal(audit(data).results.observed.codex.code.inconclusive, true);
});

test('synthetic revision rejects altered configuration, private fields, impossible grades and exits', () => {
  for (const mutate of [
    b => { b.planSha256 = 'other'; }, b => { b.toolsHash = 'other'; },
    b => { b.modelDigest = 'changed'; }, b => { b.stable = true; }, b => { b.compact = false; },
    b => { b.start = 'unknown-exit'; }, b => { b.setup.cacheRead = 1; }, b => { b.trials.pop(); },
    (_, t) => { t.answer = 'private'; }, (_, t) => { t.status = 'verified'; },
    (_, t) => { t.extraCost = 1; }, (_, t) => { t.first = false; }, (_, t) => { t.changed = true; },
    (_, t) => { t.delivered = false; }, (_, t, data) => { data.reviews[0][0] = '0000'; },
    (_, t, data) => { data.reviews[0].push('private'); },
  ]) {
    const data = fixture();
    const b = data.blocks.find(b => b.agent === 'claude' && b.arm === 'compact');
    mutate(b, b.trials[0], data);
    assert.throws(() => verify(study, data));
  }
  const data = fixture();
  data.blocks.find(b => b.agent === 'codex').trials[0].status = 'metered-exit';
  assert.throws(() => verify(study, data));
});

test('public revision ledger reproduces all decisions, pass counts and prices', async () => {
  audit(JSON.parse(await source('results.json')));
});
