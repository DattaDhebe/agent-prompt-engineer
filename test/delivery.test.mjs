import test from 'node:test';
import assert from 'node:assert/strict';
import { readText } from '../eval/run.mjs';
import { auditIntent, protocol, verify } from '../eval/agent/delivery/run.mjs';
import { probe, totalInput } from '../eval/agent/delivery/roles.mjs';
import { deliverObject, wantsObject } from '../profiles/delivery.mjs';
import { deliveryPair } from '../eval/agent/json.mjs';
import { compareWorkloads } from '../eval/agent/report.mjs';

test('provider probe isolates single synthetic channels and counts cache hits once', () => {
  for (const agent of ['codex', 'claude']) {
    const base = JSON.stringify(probe('test', agent, 'control'));
    for (const key of ['top', 'first', 'second', 'last', agent === 'codex' ? 'developer' : 'system']) {
      const data = JSON.stringify(probe('test', agent, key));
      const added = ' violet valley on a river.'.repeat(32);
      assert.ok(data.includes(added));
      assert.equal(data.replace(added, ''), base);
    }
  }
  const counters = { input_tokens: 13, cache_read_input_tokens: 2, cache_creation_input_tokens: 4,
    input_tokens_details: { cached_tokens: 10 } };
  assert.equal(totalInput('codex', counters), 13);
  assert.equal(totalInput('claude', counters), 19);
  assert.throws(() => totalInput('claude', { input_tokens: 10, cache_read_input_tokens: -1 }));
  assert.throws(() => totalInput('codex', {}));
});

test('experimental detector can unwrap one explicit contract and preserves ambiguous requests', async () => {
  const object = '{"city":"Rome"}';
  const fence = '```json\n' + object + '\n```';
  const request = 'Return only one JSON object with a city field.';
  assert.equal(deliverObject(request, fence), object);
  assert.equal(deliverObject(request, fence + '\nOther text'), fence + '\nOther text');
  for (const task of ['Write a template.', 'Return JSON.', 'Return only one JSON object in Markdown.',
    'Return only one JSON object and a summary.', 'Source: ' + request, 'Do not ' + request]) {
    assert.equal(deliverObject(task, fence), fence);
  }
  assert.deepEqual(await auditIntent(), { truePositive: 0, falsePositive: 0, trueNegative: 28, falseNegative: 12 });
});

const data = () => readText(new URL('../eval/agent/delivery/results.json', import.meta.url)).then(JSON.parse);

test('each project comparison counts one warmup and the same 30 model calls in both alternatives', async () => {
  const frozen = await protocol();
  const records = await data();
  const views = await verify(frozen, records);
  assert.equal(frozen.schedule.length, 31);
  assert.equal(frozen.items.filter(t => wantsObject(t.request)).length, 0);
  for (const agent of ['codex', 'claude']) {
    for (const mode of ['cold', 'observed']) {
      const automatic = views.automatic[mode][agent].extraction;
      const contract = views.contract[mode][agent].extraction;
      assert.deepEqual(automatic.baseline, contract.baseline);
      assert.deepEqual(automatic.baseline, automatic.optimized);
      assert.equal(automatic.meetsTarget, false);
      assert.equal(automatic.selected, 0);
      assert.equal(automatic.unwrapped, 0);
      assert.equal(contract.selected, 30);
      assert.equal(contract.baseline.attempts, 30);
      const setup = records.agents[agent].series.setup;
      assert.equal(contract.baseline.setup, (setup.input + 4 * setup.output) / 1e6);
      for (const { baseline, optimized } of [contract, ...contract.byRepeat]) {
        assert.equal(baseline.first, baseline.success);
        assert.equal(optimized.first, optimized.success);
        assert.ok(optimized.first >= baseline.first);
        for (const name of ['input', 'cacheRead', 'cacheWrite', 'output', 'extraCost', 'projectedCost', 'setup']) {
          assert.equal(baseline[name], optimized[name]);
        }
      }
    }
  }
});

test('reject extra data, missing developer text, altered setup, inconsistent deliveries or reused trial IDs', async () => {
  const frozen = await protocol();
  const records = await data();
  for (const change of [
    (r, a) => { r.planSha256 = 'different'; },
    (r, a) => { a.developerParts = 0; },
    (r, a) => { a.toolsHash = ''; },
    (r, a) => { a.series.setup.cacheRead++; },
    (r, a, t) => { t[0].answer = 'private'; },
    (r, a, t) => { t[0].first = !t[0].success; },
    (r, a, t) => { t[0].cacheWrite = 1; },
    (r, a, t) => { t[0].input = 12288; },
    (r, a, t) => { t[0].delivered = 'no'; },
    (r, a, t) => { t[1].id = t[0].id; },
    (r, a, t) => { t.pop(); },
  ]) {
    const bad = structuredClone(records);
    const agent = bad.agents.codex;
    change(bad, agent, agent.series.trials);
    await assert.rejects(verify(frozen, bad));
  }
});

test('reported passes and conclusions hold when the ambiguous branch name is excluded', async () => {
  const frozen = await protocol();
  const records = await data();
  const expected = {
    codex: { raw: [6, 3, 3], delivered: [10, 9, 10], tokens: 161286, reduced: [10, 26] },
    claude: { raw: [1, 0, 0], delivered: [10, 10, 10], tokens: 51728, reduced: [1, 27] },
  };
  for (const [agent, { raw, delivered, tokens, reduced }] of Object.entries(expected)) {
    const series = records.agents[agent].series;
    const keep = row => row.id !== 'delivery-02';
    for (const cold of [false, true]) {
      const full = compareWorkloads(frozen, deliveryPair(series), cold).extraction;
      const subset = compareWorkloads({ ...frozen, items: frozen.items.filter(keep) },
        deliveryPair({ ...series, trials: series.trials.filter(keep) }), cold).extraction;
      const { input, output, cacheRead, cacheWrite } = full.baseline;
      assert.equal(input + output + cacheRead + cacheWrite, tokens);
      assert.deepEqual(full.byRepeat.map(t => t.baseline.first), raw);
      assert.deepEqual(full.byRepeat.map(t => t.optimized.first), delivered);
      assert.deepEqual([subset.baseline.first, subset.optimized.first], reduced);
      assert.equal(full.meetsTarget, agent === 'codex');
      assert.equal(subset.meetsTarget, full.meetsTarget);
      assert.equal(full.inconclusive, agent === 'claude');
      assert.equal(subset.inconclusive, full.inconclusive);
    }
  }
});
