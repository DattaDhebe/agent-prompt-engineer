import assert from 'node:assert/strict';
import test from 'node:test';
import { readText } from '../eval/run.mjs';
import { agentScript, verifiedResults } from '../scripts/export-agent-results.mjs';

const read = name => readText(new URL('../' + name, import.meta.url));
const records = JSON.parse(await read('eval/agent/results.json'));

test('the demo includes the two verified experiments', async () => {
  assert.equal(await read('docs/agents/results.js'), await agentScript());
  assert.match(await read('docs/index.html'), /agent-prompt-engineer\/agents\//);
  assert.match(await read('docs/agents/index.html'), /value="selective"/);
});

for (const sample of [records, JSON.parse(await read('eval/agent/selective-results.json'))]) {
test(sample.optimizer.profile + ' uses the frozen CLI trials and every warmup exactly once', async () => {
  const results = await verifiedResults(sample);
  for (const [agent, groups] of Object.entries(results.observed)) {
    assert.equal(sample.agents[agent].activations, sample.optimizer.profile === 'routine' ? 36 : 24);
    assert.deepEqual(sample.agents[agent].arms.baseline, records.agents[agent].arms.baseline);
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
