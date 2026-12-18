import assert from 'node:assert/strict';
import test from 'node:test';
import { blind } from '../eval/agent/report.mjs';
import { reviewPanel } from '../eval/agent/prefix/report.mjs';
import { record, verify } from '../eval/agent/sources/report.mjs';

const path = 'notes/release-board.md';
const files = { [path]: 'Café opens at 9', 'src/item.js': 'function solve(x) { return x }' };
const bytes = Buffer.byteLength(files[path]);
const plan = {
  agents: { codex: 'v1', claude: 'v2' }, toolHashes: { codex: 'one', claude: 'two' },
  runtime: { digest: 'digest' }, limit: 8, context: 8192, repeats: 2, uses: 200,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
  workloads: ['extraction', 'classification', 'writing', 'code'],
};
const items = [
  { id: 'e', workload: 'extraction', request: 'Use notes/release-board.md to answer.', expected: { hour: 9 } },
  { id: 'p', workload: 'classification', request: 'Explain a local bulletin.', expected: 'OPEN' },
  { id: 'w', workload: 'writing', request: 'Summarize the release board.', rubric: ['a', 'b', 'c', 'd'] },
  { id: 'c', workload: 'code', request: 'Fix src/item.js.', source: 'src/item.js',
    publicTests: [{ input: 2, expected: 3 }], tests: [{ input: 4, expected: 5 }] },
].map(item => ({ files, source: path, ...item }));
const answers = { e: '{"hour":9}', p: 'OPEN', w: 'private reply', c: 'function solve(x) { return x + 1 }' };
const blocks = [];
for (const agent of Object.keys(plan.agents)) {
  for (let repeat = 1; repeat <= plan.repeats; repeat++) {
    for (const arm of ['baseline', 'optimized']) {
      blocks.push({ agent, arm, repeat, schedule: items.map(({ id, request }) => ({ id, request })) });
    }
  }
}
const study = { plan, planSha256: 'frozen', blocks, items };
const action = (tool, ok = true, bytes = 17) => ({ tool, ok, bytes });
const runs = blocks.map(({ arm }) => ({
  trials: items.map(({ id, source }) => {
    const attached = arm === 'optimized' && id !== 'p';
    const n = arm === 'baseline' ? 2 : 1;
    return {
      id, answer: answers[id], status: 'complete',
      calls: [{ input: 100 * n, output: 10 * n, cacheRead: 50 * n, cacheWrite: 2 * n, extraCost: 0 }],
      tools: id === 'c' ? [action('write_file')] : attached ? [] : [action('search')],
      reference: attached ? { path: source, bytes: Buffer.byteLength(files[source]) } : null,
    };
  }),
}));
const original = blind(items, runs);
const panel = reviewPanel(original, ['0111', '1011', '1101'].map(checks => original.map(r => ({ ...r, checks }))));
const evidence = await record(study, runs, panel);

test('verified local reads count for grading, remain anonymous and never inflate MCP or provider usage', () => {
  const json = JSON.stringify(evidence);
  assert.doesNotMatch(json, /release-board|src\/item|Café|private reply|solve|OPEN|request|answer|path/);
  assert.deepEqual(evidence.reviews, [['0111', '1011', '1101']]);
  const row = evidence.blocks[1].trials[0];
  assert.deepEqual(row.reference, { bytes, correct: true });
  assert.equal(row.pass, true);
  assert.deepEqual(row.tools, []);
  assert.deepEqual(runs[1].trials[0].reference, { path, bytes });
  assert.deepEqual(runs[1].trials[0].tools, []);
  const report = verify(study, JSON.parse(json));
  assert.deepEqual(report.qualifies, { codex: true, claude: true });
  for (const band of Object.values(report.results)) {
    for (const agent of Object.values(band)) {
      for (const workload of [agent.extraction, agent.writing]) {
        for (const section of [workload, ...workload.byRepeat]) {
          const { optimized: o, baseline: b } = section;
          const n = section === workload ? 2 : 1;
          assert.deepEqual([b.attached, b.sourceBytes, b.modelReads, b.tools, b.bytes], [0, 0, n, n, 17 * n]);
          assert.deepEqual([o.attached, o.sourceBytes, o.wrongSource, o.modelReads, o.noLookup], [n, bytes * n, 0, 0, 0]);
          assert.deepEqual([o.calls, o.tools, o.toolCounts.read_file, o.bytes, o.success], [n, 0, 0, 0, n]);
          assert.equal(section.savings, 0.5);
        }
      }
      assert.equal(agent.code.optimized.edited, 2);
      assert.equal(agent.code.optimized.attached, 2);
      assert.equal(agent.code.optimized.toolCounts.read_file, 0);
      assert.equal(agent.classification.optimized.modelReads, 2);
    }
  }
  assert.equal(report.results.observed.codex.extraction.optimized.variableCost, 295e-6);
  assert.equal(report.results.cold.codex.extraction.optimized.variableCost, 384e-6);
});

test('mismatched private or public retrieval data and unearned passes are rejected', async () => {
  for (const change of [
    rows => { rows[0].trials[0].reference = { path, bytes }; },
    rows => { rows[1].trials[0].reference = null; },
    rows => { rows[1].trials[0].reference.bytes--; },
    rows => { rows[1].trials[0].reference.path = 'src/item.js'; },
    rows => { delete rows[1].trials[1].reference; },
  ]) {
    const copy = structuredClone(runs);
    change(copy);
    await assert.rejects(record(study, copy, panel), /source reference/);
    const data = structuredClone(evidence);
    change(data.blocks);
    assert.throws(() => verify(study, data), /source reference/);
  }
  for (const change of [
    trials => { trials[0].reference.correct = false; },
    trials => { trials[0].pass = false; },
    trials => { trials[1].tools = []; },
    trials => { trials[3].tools = [action('write_file', false)]; },
    trials => { trials[0].tools.push({ ...action('read_file'), path }); },
  ]) {
    const data = structuredClone(evidence);
    change(data.blocks[1].trials);
    assert.throws(() => verify(study, data));
  }
});

test('model reads count once per trial and missed lookups, failed writes and exits retain their cost', async () => {
  const rows = structuredClone(runs);
  const trials = rows[1].trials;
  trials[0].tools = [action('read_file'), action('search'), action('read_file', false)];
  trials[1].tools = [action('list_files'), action('read_file', false), action('search', true, 0)];
  trials[2].status = 'exit';
  trials[3].tools = [action('read_file'), action('write_file', false)];
  const data = await record(study, rows, panel);
  assert.deepEqual(data.blocks[1].trials.map(t => t.pass), [true, false, false, false]);
  const agent = verify(study, data).results.observed.codex;
  const o = agent.extraction.byRepeat[0].optimized;
  assert.deepEqual([o.attached, o.modelReads, o.toolFailures, o.tools, o.bytes], [1, 1, 1, 3, 51]);
  assert.equal(o.toolCounts.read_file, 2);
  assert.equal(agent.code.optimized.edited, 1);
  assert.equal(agent.classification.optimized.noLookup, 1);
  assert.equal(agent.writing.optimized.variableCost, 295e-6);
  assert.equal(agent.writing.byRepeat[0].optimized.costPerSuccess, null);
});

test('an incorrect automatic source disqualifies the whole agent even after a successful code edit', async () => {
  for (const index of [0, 3]) {
    const changed = structuredClone(study);
    changed.items[index].source = index === 3 ? path : 'src/item.js';
    const data = await record(changed, runs, panel);
    const row = data.blocks[1].trials[index];
    assert.equal(row.reference.correct, false);
    assert.equal(row.pass, index === 3);
    const report = verify(changed, data);
    assert.deepEqual(report.qualifies, { codex: false, claude: false });
    for (const band of Object.values(report.results)) {
      const group = band.codex[items[index].workload];
      assert.equal(group.optimized.wrongSource, 2);
      assert.equal(group.optimized.attached, 2);
      assert.equal(group.byRepeat[0].optimized.wrongSource, 1);
      assert.equal(band.codex.writing.meetsTarget, false);
      assert.match(band.codex.writing.reasons.join(' '), /incorrect source/);
    }
  }
});
