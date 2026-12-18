import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { automaticJSON, rawJSON } from '../profiles/raw-json.mjs';
import { jsonObject } from '../profiles/json-object.mjs';
import { readText } from '../eval/run.mjs';
import { agentScript, browserDetector, prefixScript, verifiedBatch, verifiedCache, verifiedContext,
  verifiedDecision, verifiedMixed, verifiedPrefix, verifiedResults, verifiedSteady, verifiedNative } from '../scripts/export-agent-results.mjs';
import { accuracyBudget } from '../eval/agent/decision/impact.mjs';
import { atReadRate } from '../eval/agent/cache/pricing.mjs';

const read = name => readText(new URL('../' + name, import.meta.url));
const records = JSON.parse(await read('eval/agent/results.json'));

test('shared browser cards reproduce all three independently scored prefix comparisons', async () => {
  const saved = runInNewContext(await prefixScript() + '\nJSON.stringify(prefixReport)');
  assert.deepEqual(JSON.parse(saved), await verifiedPrefix());
});

test('the demo includes all thirty-two comparison views', async () => {
  assert.equal(await read('docs/agents/results.js'), await agentScript());
  assert.match(await read('docs/index.html'), /ape\/agents\//);
  const html = await read('docs/agents/index.html');
  for (const variant of ['routine', 'selective', 'direct', 'json', 'context', 'automatic', 'contract', 'reuse', 'mixed', 'decision', 'raw', 'batch', 'records', 'prefix', 'recheck', 'brief', 'common', 'checks', 'work', 'route', 'dispatch', 'revision', 'lean', 'retry', 'workspace', 'sources', 'desk', 'checked', 'guided', 'linked', 'steady', 'native']) {
    assert.ok(html.includes('value="' + variant + '"'));
  }
  assert.match(html, /type="range" min="0" max="100"/);
  assert.match(html, /id="prefix-mode"/);
  assert.match(html, /id="replication"/);
  assert.match(html, /id="try-brief"/);
  assert.match(html, /id="common-usage"/);
  assert.match(html, /id="try-checks"/);
  assert.match(html, /id="try-work"/);
  assert.match(html, /id="try-dispatch"/);
  assert.match(html, /id="revision-mode"/);
  assert.match(html, /id="retry-mode"/);
  assert.match(html, /id="workspace-scope"/);
  assert.match(html, /id="workspace-round"/);
  assert.match(html, /id="workspace-files"/);
  assert.match(html, /id="workspace-feedback"/);
  assert.match(html, /id="checked-pair"/);
  assert.match(html, /id="linked-pair"/);
  assert.match(html, /id="linked-audit"/);
  assert.match(html, /id="workspace-guided"/);
  assert.match(html, /id="steady-delivery"/);
  assert.match(html, /id="guide-audit"/);
  assert.match(html, /id="route-mode"/);
  assert.match(html, /id="route-price"/);
});

test('grouped task costs match the original call ledger including retries at both prices', async () => {
  const { intent, results } = await verifiedBatch();
  const { agents } = JSON.parse(await read('eval/agent/batch/results.json'));
  assert.deepEqual(Object.values(intent).map(r => r.falseSelections), [0, 3, 1, 3]);
  for (const [agent, runs] of Object.entries(agents)) {
    for (const view of Object.values(results)) {
      for (const [name, r] of Object.entries(view[agent])) {
        if (intent[name].falseSelections) assert.equal(r.meetsTarget, false);
        for (const arm of ['baseline', 'optimized']) {
          const groups = runs[arm].groups.filter(g => g.ids[0].startsWith(name + '-'));
          const calls = groups.flatMap(g => g.calls);
          const grades = groups.flatMap(g => g.grades);
          assert.equal(grades.length, 18);
          assert.equal(r[arm].attempts, grades.length);
          if (arm === 'optimized') {
            assert.equal(r.calls, calls.length);
            assert.equal(r.fallback, calls.length - groups.length);
            assert.equal(r.grouped, groups.filter(g => g.ids.length > 1).flatMap(g => g.ids).length);
          }
          for (const key of ['first', 'success']) {
            assert.equal(r[arm][key], grades.filter(g => g[key]).length);
          }
          const cost = call => Object.entries(r.rates).reduce((sum, [key, rate]) => sum + call[key] * rate, 0) / 1e6 + call.extraCost;
          const total = calls.reduce((sum, call) => sum + cost(call), 0);
          assert.ok(Math.abs(total - r[arm].variableCost) < 1e-12);
          if (r[arm].success) {
            const each = (total + cost(runs[arm].setup) * grades.length / 200) / r[arm].success;
            assert.ok(Math.abs(each - r[arm].costPerSuccess) < 1e-12);
          } else assert.equal(r[arm].costPerSuccess, null);
        }
      }
    }
  }
});

test('the browser and local launcher use the same automatic delivery rule on all 112 requests', async () => {
  const browser = runInNewContext(await browserDetector() + '\ndetector', { jsonObject });
  const samples = JSON.parse(await read('test/fixtures/automatic-intent.json'))
    .concat(JSON.parse(await read('eval/agent/automatic/tasks.json')));
  assert.equal(samples.length, 112);
  for (const { request } of samples) {
    assert.equal(browser.rawJSON(request), rawJSON(request));
    for (const answer of ['```json\n{"ref":9007199254740993}\n```', 'original', '```\n[]\n```']) {
      assert.equal(browser.automaticJSON(request, answer), automaticJSON(request, answer));
    }
  }
});

test('classification projections charge development once and keep the recorded calls unchanged', async () => {
  const { intent, results } = await verifiedDecision();
  assert.deepEqual(intent, { eligible: 24, selected: 6, falseSelections: 0, unrelated: 36 });
  for (const agent of ['codex', 'claude']) {
    const original = results.observed[agent].classification;
    const cold = results.cold[agent].classification;
    assert.ok(cold.developmentCost > original.developmentCost);
    for (const r of [original, cold]) {
      assert.equal(r.matched, 3);
      assert.equal(r.baseline.attempts + r.optimized.attempts, 60);
      assert.equal(r.gained - r.lost, r.optimized.success - r.baseline.success);
      const snapshot = structuredClone(r);
      const one = accuracyBudget(r, 30);
      const two = accuracyBudget(r, 30, true);
      assert.ok(one.atMost <= r.matched);
      const passes = r.baseline.first + one.atMost;
      if (passes && r.baseline.first) {
        const expected = 1 - (r.optimized.projectedCost + r.developmentCost) /
          (r.uses * passes / r.optimized.attempts) / r.baseline.costPerSuccess;
        assert.ok(Math.abs(two.best - expected) < 1e-12);
        assert.ok(two.best < one.best);
      }
      assert.deepEqual(r, snapshot);
    }
  }
});

test('the public comparisons count 300 fresh attempts and reuse only the shared Claude control', async () => {
  const cache = await verifiedCache();
  const mixed = (await verifiedMixed()).results;
  let total = 0;
  for (const agent of ['codex', 'claude']) {
    for (const [name, report] of Object.entries(cache.observed[agent])) {
      const delivery = mixed.observed[agent][name];
      for (const run of [report.baseline, report.optimized, delivery.baseline, delivery.optimized]) {
        assert.equal(run.attempts, 15);
        assert.equal(run.first, run.success);
      }
      assert.equal(delivery.baseline.projectedCost, delivery.optimized.projectedCost);
      if (agent === 'claude') assert.deepEqual(report.baseline, delivery.baseline);
      total += report.optimized.attempts + delivery.baseline.attempts +
        (agent === 'codex' ? report.baseline.attempts : 0);
      for (const [expected, rate] of [[report, 0.1], [cache.cold[agent][name], 1]]) {
        const priced = atReadRate(report, rate);
        for (const [id, arm] of [['original', 'baseline'], ['stable', 'optimized']]) {
          const cost = expected[arm].costPerSuccess;
          if (cost === null) assert.equal(priced[id], null);
          else assert.ok(Math.abs(priced[id] - cost) < 1e-12);
        }
        assert.equal(priced.meets, expected.meetsTarget);
      }
    }
  }
  assert.equal(total, 300);
});

test('guide study includes abstentions and distinguishes setup charges from inference', async () => {
  const { trial, calibrated } = await verifiedContext();
  for (const agent of ['codex', 'claude']) {
    const groups = Object.values(trial[agent]);
    assert.equal(groups.length, 4);
    assert.equal(groups.reduce((n, r) => n + r.selected, 0), 21);
    const spent = groups.reduce((n, r) => n + r.baseline.variableCost + r.optimized.variableCost, 0) +
      groups[0].baseline.setup + groups[0].optimized.setup;
    for (const [workload, raw] of Object.entries(trial[agent])) {
      const projected = calibrated[agent][workload];
      assert.equal(projected.baseline.setup, 0);
      assert.ok(Math.abs(projected.optimized.setup - spent) < 1e-12);
      assert.equal(raw.misrouted, 0);
      if (agent === 'codex') {
        assert.ok(projected.inconclusive);
        assert.equal(projected.meetsTarget, false);
      }
      if (['code', 'classification'].includes(workload)) assert.equal(raw.meetsTarget, false);
      for (const key of ['baseline', 'optimized']) {
        assert.equal(raw[key].attempts, 9);
        assert.equal(raw[key].first, raw[key].success);
        assert.equal(raw[key].first, projected[key].first);
        assert.equal(raw[key].cacheRead + raw[key].cacheWrite, 0);
        assert.equal(raw[key].variableCost, projected[key].variableCost);
      }
    }
  }
});

const replication = JSON.parse(await read('eval/agent/replication-results.json'));
for (const sample of [records, JSON.parse(await read('eval/agent/selective-results.json')), replication]) {
test(sample.optimizer.profile + ' uses the frozen CLI trials and every warmup exactly once', async () => {
  const results = await verifiedResults(sample);
  for (const [agent, groups] of Object.entries(results.observed)) {
    assert.equal(sample.agents[agent].activations, sample.optimizer.profile === 'selective' ? 24 : 36);
    if (sample !== replication) assert.deepEqual(sample.agents[agent].arms.baseline, records.agents[agent].arms.baseline);
    for (const [task, report] of Object.entries(groups)) {
      for (const arm of ['baseline', 'optimized']) {
        assert.equal(report[arm].attempts, 9);
        assert.equal(report[arm].first, report[arm].success);
        const cold = results.cold[agent][task][arm];
        assert.equal(cold.first, report[arm].first);
        assert.ok(cold.variableCost >= report[arm].variableCost);
        assert.equal(cold.costPerSuccess === null, cold.success === 0);
        const setup = sample.agents[agent].arms[arm].setup;
        const expected = (setup.input + setup.cacheRead + setup.output * 4) / 1e6;
        assert.equal(cold.setup, expected);
        assert.equal(cold.projectedCost, expected + cold.variableCost * 200 / 9);
      }
    }
  }
});
}

test('JSON delivery keeps identical inference, warmup and cache charges for each consumer', async () => {
  const saved = JSON.parse(await read('eval/agent/json-results.json'));
  const results = await verifiedResults(saved);
  for (const mode of Object.values(results)) {
    for (const { extraction: report } of Object.values(mode)) {
      assert.equal(report.baseline.attempts, 30);
      for (const { baseline, optimized } of [report, ...report.byRepeat]) {
        for (const key of ['input', 'cacheRead', 'cacheWrite', 'output', 'extraCost', 'projectedCost', 'setup']) {
          assert.equal(baseline[key], optimized[key]);
        }
        assert.ok(optimized.first >= baseline.first);
      }
    }
  }
  for (const fields of [{ delivered: 'text' }, { answer: 'private' }, { unwrapped: false, first: false, delivered: true },
    { first: true, success: true, unwrapped: true }]) {
    const bad = structuredClone(saved);
    Object.assign(bad.agents.codex.series.trials[0], fields);
    await assert.rejects(verifiedResults(bad));
  }
  const bad = structuredClone(replication);
  const row = bad.agents.codex.arms.baseline.trials.find(t => 'fenceOnly' in t);
  Object.assign(row, { first: true, success: true, fenceOnly: true });
  await assert.rejects(verifiedResults(bad), /diagnostic/);
});

test('the public exporter rejects altered identities, leaked answers and unmatched conditions', async () => {
  for (const alter of [
    r => { r.planSha256 = 'unmatched'; }, r => { r.runtimeSha256 = ''; },
    r => { r.optimizer.rule = 'other'; }, r => { r.agents.claude.activations--; },
    r => { r.agents.codex.arms.optimized.trials.reverse(); },
    r => { r.agents.codex.arms.baseline.trials[0].answer = 'not public'; },
    r => { r.agents.codex.arms.optimized.trials[3].checks = 'invalid'; },
    r => { r.agents.claude.arms.optimized.setup.cacheRead = -3; },
    r => { r.agents.codex.arms.baseline.trials[0].first = !r.agents.codex.arms.baseline.trials[0].success; },
  ]) {
    const changed = structuredClone(records);
    alter(changed);
    await assert.rejects(verifiedResults(changed));
  }
});

test('the four-round dashboard recovers original and delivered prices for both clients and price assumptions', async () => {
  const { breakdown } = runInNewContext(await read('docs/agents/workspace.js') + '\nworkspaceView', {
    number: String, dollars: String,
  });
  const { results, raw } = await verifiedSteady();
  const saved = JSON.parse(runInNewContext(await read('docs/agents/results.js') + '\nJSON.stringify(steadyReport)'));
  assert.deepEqual(saved.results, results);
  assert.ok(!Object.hasOwn(saved, 'raw'));
  for (const [mode, groups] of Object.entries(results)) {
    for (const [agent, tasks] of Object.entries(groups)) {
      for (const [key, group] of Object.entries(tasks)) {
        const original = raw.results[mode][agent][key];
        for (const round of ['all', '1', '2', '3', '4']) {
          const { delivery, usage } = breakdown(tasks, key, round, 'steady');
          const row = g => round === 'all' ? g : g.byRepeat[Number(round) - 1];
          for (const [i, side] of ['baseline', 'optimized'].entries()) {
            const before = row(original)[side];
            const after = row(group)[side];
            assert.equal(delivery[0][1][i], after.delivered);
            assert.equal(delivery[1][1][i], after.first - before.first);
            assert.equal(delivery[2][1][i], before.first);
            const samePrice = (n, price) => price === null ? assert.equal(n, null) :
              assert.ok(n !== null && Math.abs(n - price) < 1e-12);
            samePrice(delivery[3][1][i], before.costPerSuccess);
            samePrice(usage.at(-1)[1][i], after.costPerSuccess);
          }
        }
      }
    }
  }
});

test('native hook dashboard shows matched outcomes without mixing in JSON delivery', async () => {
  const { breakdown } = runInNewContext(await read('docs/agents/workspace.js') + '\nworkspaceView', {
    number: String, dollars: String,
  });
  const expected = await verifiedNative();
  const saved = JSON.parse(runInNewContext(await read('docs/agents/results.js') + '\nJSON.stringify(nativeReport)'));
  assert.deepEqual(saved, expected);
  for (const agents of Object.values(saved.results)) {
    for (const tasks of Object.values(agents)) {
      for (const [key, group] of Object.entries(tasks)) {
        for (const round of ['all', '1', '2', '3', '4']) {
          const view = breakdown(tasks, key, round, 'native');
          assert.equal(view.delivery.length, 0);
          const row = round === 'all' ? group : group.byRepeat[Number(round) - 1];
          for (const [i, side] of ['baseline', 'optimized'].entries()) {
            const result = row[side];
            const passes = value => value?.attempts ? value.first + '/' + value.attempts : '—';
            assert.equal(view.pairs[0][1][i], passes(result.selected));
            assert.equal(view.pairs[3][1][i], passes(result.fallback));
            assert.equal(view.guided[0][1][i], result.guided);
            const { passed, failed } = result.spendByCall;
            const amounts = Array.from(view.spend, ([, values]) => values[i]);
            assert.deepEqual(amounts, [passed.first, passed.later, failed.first, failed.later]);
            assert.ok(Math.abs(amounts.reduce((n, amount) => n + amount, 0) - result.variableCost) < 1e-12);
            const actual = view.usage.at(-1)[1][i];
            if (result.costPerSuccess === null) assert.equal(actual, null);
            else assert.ok(actual !== null && Math.abs(actual - result.costPerSuccess) < 1e-12);
          }
        }
      }
    }
  }
});
