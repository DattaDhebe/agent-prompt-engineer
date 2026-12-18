import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256 } from '../eval/run.mjs';
import { blind } from '../eval/agent/report.mjs';
import { protocol } from '../eval/agent/retry/run.mjs';
import { supplement } from '../eval/agent/retry/repeat.mjs';
import { verify } from '../eval/agent/retry/report.mjs';
import { originalPairs, published, recordCombined, verifyCombined } from '../eval/agent/retry/combined.mjs';

const study = await protocol();
const extra = await supplement();
const miss = 'private miss';
const original = 'private writing';
const later = 'supplemental writing';
const interrupted = 'interrupted writing';

test('published comparisons keep the incomplete run separate and show third-attempt recoveries', async () => {
  const combined = await published();
  const earlier = await originalPairs();
  const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
  assert.deepEqual(earlier.interruption, combined.interruption);
  assert.equal(sum(combined.interruption.workloads, 'calls'), 53);
  assert.equal(combined.interruption.interrupted.subsequentCharge, null);
  for (const [report, tasks, calls] of [[earlier, 192, 446], [combined, 288, 670]]) {
    assert.deepEqual(report.qualifies, { codex: false, claude: false });
    const groups = Object.values(report.results.observed).flatMap(v => Object.values(v));
    const details = groups.flatMap(g => Object.values(g.detail));
    assert.equal(sum(details, 'tasks'), tasks);
    assert.equal(sum(details, 'calls'), calls);
    assert.equal(sum(details, 'exits'), 0);
    for (const view of [report.results, report.stopped]) {
      for (const band of Object.values(view)) {
        for (const group of Object.values(band).flatMap(v => Object.values(v))) {
          assert.ok(group.inconclusive && !group.meetsTarget);
          assert.ok(group.byRepeat.every(r => r.inconclusive && !r.meetsTarget));
        }
      }
    }
    if (report === combined) {
      const identical = details.map(d => d.identical);
      assert.equal(sum(identical, 'sequences'), 48);
      assert.equal(sum(identical, 'recovered'), 3);
    }
  }
});

function fixture({ agent, arm, repeat, schedule }, partial = false) {
  const { toolsHash: tools, developerParts } = study.tools[agent];
  function row(id, attempt, answer) {
    const compact = arm === 'optimized' && attempt > 1;
    return { id, attempt, answer, status: 'client', runtime: study.models.small,
      call: { tools, developerParts, topic: null, guide: study.guide, compact },
      input: compact ? 1000 : 5000, output: 20, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
  }
  const labels = [1, 1, 2, 2, 3];
  const trials = schedule.slice(0, partial ? 20 : 24).flatMap(({ id }, i) => {
    const { workload, expected } = study.items.find(t => t.id === id);
    const count = !partial ? 3 : i === 19 ? 2 : workload === 'classification' ? labels.shift() : 3;
    const answers = Array(count).fill(miss);
    if (workload === 'writing') answers[2] = partial ? interrupted : repeat === 3 ? later : original;
    if (workload === 'classification') answers[count - 1] = expected;
    if (!partial && workload === 'extraction') answers[2] = JSON.stringify(expected);
    return answers.map((answer, j) => row(id, j + 1, answer));
  });
  return { warmup: row('warmup', 0, miss), trials };
}

const runs = study.blocks.map(b => fixture(b));
const partial = fixture(study.blocks[8], true);
const form = blind(study.items, [...runs, partial]);
const votes = [0, 1, 2].map(i => form.map(r => ({
  ...r, checks: r.answer === miss ? '0011' : ['0111', '1011', '1101'][i],
})));
const evidence = await recordCombined(study, extra, runs, partial, votes);

test('pool blinded votes, publish only used votes and keep interrupted work out of paired spending', () => {
  assert.equal(form.length, 6 * 3 + 5);
  assert.equal(evidence.reviews.length, 6 * 3);
  const json = JSON.stringify(evidence);
  for (const text of [miss, original, interrupted, later, sha256(original), form[0].key, form[0].request]) {
    assert.ok(!json.includes(text));
  }
  const data = JSON.parse(json);
  const report = verifyCombined(study, extra, data);
  const first = verifyCombined(study, extra, data, { originalOnly: true });
  assert.deepEqual(data, evidence);
  assert.deepEqual(data.blocks.map(b => b.planSha256), Array(8).fill(study.planSha256).concat(Array(4).fill(extra.planSha256)));
  assert.deepEqual(report.interruption, first.interruption);
  assert.equal(report.interruption.interrupted.subsequentCharge, null);
  assert.equal(report.interruption.workloads.reduce((n, w) => n + w.calls, 0), 53);
  assert.equal(report.interruption.workloads.find(w => w.workload === 'writing').passed, 5);
  for (const [r, repeats] of [[report, 3], [first, 2]]) {
    const { baseline, optimized, detail, byRepeat } = r.results.observed.codex.writing;
    assert.equal(byRepeat.length, repeats);
    assert.equal(baseline.attempts, 6 * repeats);
    assert.equal(baseline.success, 6 * repeats);
    assert.equal(detail.baseline.calls, 18 * repeats);
    assert.equal(baseline.input, 6 * repeats * 15000);
    assert.equal(optimized.input, 6 * repeats * 7000);
  }
});

test('a favorable numerical result remains inconclusive across every view, workload and repeat', () => {
  // Give synthetic code tasks a third-attempt pass so every workload
  // would clear the threshold if the interruption were ignored.
  const good = structuredClone(evidence);
  for (const block of good.blocks) {
    for (const { id, calls } of block.tasks) {
      if (id.startsWith('retry-code-')) Object.assign(calls[2], { pass: true, same: false });
    }
  }
  const control = { reviews: good.reviews, blocks: good.blocks.map(b => ({ ...b, planSha256: study.planSha256 })) };
  assert.deepEqual(verify(study, control).qualifies, { codex: true, claude: true });
  for (const originalOnly of [true, false]) {
    const { qualifies, results, stopped } = verifyCombined(study, extra, good, { originalOnly });
    assert.deepEqual(qualifies, { codex: false, claude: false });
    for (const view of [results, stopped]) {
      for (const band of Object.values(view)) {
        for (const agent of Object.values(band)) {
          for (const group of Object.values(agent)) {
            for (const row of [group, ...group.byRepeat]) {
              assert.ok(row.savings >= 0.3);
              assert.equal(row.meetsTarget, false);
              assert.equal(row.inconclusive, true);
              assert.match(row.reasons[0], /interrupted/);
            }
          }
        }
      }
    }
  }
});

test('reject malformed schedules, source swaps, hidden fields, gaps and invented prices', () => {
  for (const mutate of [
    s => s.blocks.reverse(), s => { s.blocks[1].schedule[0].id = 'other'; },
    s => { s.planSha256 = study.planSha256; }, s => { s.plan.rates.input++; },
  ]) {
    const copy = structuredClone(extra);
    mutate(copy);
    assert.throws(() => verifyCombined(study, copy, evidence), /schedules/);
  }
  for (const mutate of [
    d => { d.private = miss; }, d => { delete d.interruption; },
    d => { d.interruption.interrupted.subsequentCharge = 0; },
    d => { d.interruption.workloads[0].calls--; }, d => d.blocks.pop(),
    d => { d.blocks[7].planSha256 = extra.planSha256; }, d => { d.blocks[8].planSha256 = study.planSha256; },
    d => { d.blocks[9].modelDigest = 'wrong'; }, d => { d.blocks[8].tasks[0].calls[0].answer = miss; },
    d => { [d.blocks[10], d.blocks[11]] = [d.blocks[11], d.blocks[10]]; },
    d => d.reviews.push(['1111', '1111', '1111']),
  ]) {
    const copy = structuredClone(evidence);
    mutate(copy);
    assert.throws(() => verifyCombined(study, extra, copy), Error, String(mutate));
  }
});

test('the review requires three complete forms, including answers unique to the partial run', async () => {
  for (const mutate of [
    v => v.pop(), v => { v[0].find(r => r.answer === interrupted).checks = ''; },
    v => { v[1][0].answer = 'edited'; }, v => v[2].reverse(),
  ]) {
    const copy = structuredClone(votes);
    mutate(copy);
    await assert.rejects(recordCombined(study, extra, runs, partial, copy));
  }
  await assert.rejects(recordCombined(study, extra, runs.slice(1), partial, votes));
});
