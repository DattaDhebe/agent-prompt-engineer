import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { automaticPolicy, deliver } from '../ask.mjs';
import { protocol, published } from '../eval/agent/automatic/run.mjs';
import { codexContext } from '../profiles/ollama.mjs';

const request = 'Extract the city as a raw JSON object with key city. The location is Pune.';
const text = '{"city":"Pune"}';
const answer = '\x60\x60\x60json\n' + text + '\n\x60\x60\x60';
const unchanged = { text: answer, eligible: false };

test('both recorded comparisons include every failure and qualify at both prices', async () => {
  const { intent, results } = await published();
  assert.deepEqual(intent, { truePositive: 23, falsePositive: 0, trueNegative: 60, falseNegative: 13 });
  for (const view of Object.values(results)) {
    for (const [agent, values] of [['codex', [20, 37, 19, 2]], ['claude', [4, 34, 38, 8]]]) {
      const r = view[agent].extraction;
      assert.deepEqual([r.baseline.first, r.optimized.first, r.unwrapped, r.stillWrong], values);
      assert.equal(r.selected, 42);
      assert.equal(r.baseline.attempts, 48);
      assert.equal(r.optimized.attempts, 48);
      assert.equal(r.inconclusive, false);
      for (const { baseline, optimized, savings, meetsTarget } of [r, ...r.byRepeat]) {
        for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost', 'setup', 'projectedCost']) {
          assert.equal(baseline[key], optimized[key]);
        }
        assert.ok(optimized.first >= baseline.first);
        assert.ok(savings >= 0.3);
        assert.equal(meetsTarget, true);
      }
    }
  }
});

for (const agent of ['codex', 'claude']) {
  test(agent + ' checks the project, request, evidence and live call before changing delivery', async t => {
    const { guide, plan } = await protocol();
    const cwd = await mkdtemp(join(tmpdir(), 'ape-auto-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await writeFile(join(cwd, 'AGENTS.md'), guide);
    await writeFile(join(cwd, 'CLAUDE.md'), '@AGENTS.md\n');
    const turn = { agent, cwd, version: plan.agents[agent], request };
    const policy = await automaticPolicy(turn);
    assert.ok(policy);
    for (const patch of [{ version: 'unknown' }, { request: 'Fetch a record.' },
      { request: request + ' Use Markdown.' }, { agent: 'other' }]) {
      assert.equal(await automaticPolicy({ ...turn, ...patch }), null);
    }
    const models = [{ digest: plan.runtime.digest, context_length: codexContext }];
    const call = { topic: null, tools: policy.toolsHash, guide: policy.guide, developerParts: policy.developerParts };
    const result = { answer, call, runtime: plan.runtime, input: 5200, cacheRead: 0, output: 22, cacheWrite: 0, extraCost: 0 };
    assert.deepEqual(deliver(policy, request, result, models), { text, eligible: true });
    assert.deepEqual(deliver(null, request, result, models), unchanged);
    assert.deepEqual(deliver(policy, request + '!', result, models), unchanged);
    for (const changed of [null, [], [null], [...models, ...models], [{ ...models[0], digest: 'other' }],
      [{ ...models[0], context_length: 4096 }]]) {
      assert.deepEqual(deliver(policy, request, result, changed), unchanged);
    }
    for (const patch of [{ call: null }, { call: { ...call, topic: 'writing' } },
      { call: { ...call, tools: 'drift' } }, { call: { ...call, guide: 'drift' } },
      { call: { ...call, developerParts: 1 } }, { runtime: { ...plan.runtime, digest: 'other' } },
      { output: 0 }, { extraCost: undefined }, { extraCost: 1 }, { cacheWrite: 2 }, { input: 1 }]) {
      assert.deepEqual(deliver(policy, request, { ...result, ...patch }, models), unchanged);
    }
    await writeFile(join(cwd, 'AGENTS.md'), guide + 'Require Markdown.\n');
    assert.equal(await automaticPolicy(turn), null);
    await writeFile(join(cwd, 'AGENTS.md'), guide);
    await writeFile(join(cwd, agent === 'codex' ? 'AGENTS.override.md' : 'CLAUDE.local.md'), 'More rules.');
    assert.equal(await automaticPolicy(turn), null);
  });
}
