import assert from 'node:assert/strict';
import test from 'node:test';
import { blind } from '../eval/agent/report.mjs';
import { reviewPanel } from '../eval/agent/prefix/report.mjs';
import { record, validate, verify } from '../eval/agent/desk/report.mjs';

const plan = {
  agents: { codex: 'one', claude: 'two' }, toolHashes: { codex: 'alpha', claude: 'beta' },
  runtime: { digest: 'model' }, limit: 8, context: 16384, repeats: 3, uses: 200,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
  workloads: ['code', 'extraction', 'classification', 'writing'],
};
const items = [
  { id: 'c', workload: 'code', publicTests: [{ input: 2, expected: 6 }], tests: [{ input: 4, expected: 12 }] },
  { id: 'e', workload: 'extraction', inline: true, expected: { total: 3 } },
  { id: 'f', workload: 'extraction', inline: false, expected: { total: 3 } },
  { id: 'g', workload: 'classification', inline: true, expected: 'ACTIVE' },
  { id: 'h', workload: 'classification', inline: false, expected: 'ACTIVE' },
  { id: 'i', workload: 'writing', inline: true, rubric: ['a', 'b', 'c', 'd'] },
  { id: 'j', workload: 'writing', inline: false, rubric: ['e', 'f', 'g', 'h'] },
].map(item => ({ ...item, request: 'private prompt ' + item.id }));
const answers = { c: 'function solve(x) { return x * 3 }', e: '{"total":3}', f: '{"total":3}',
  g: 'ACTIVE', h: 'ACTIVE', i: 'private reply', j: 'private reply' };
const blocks = [];
for (const agent of Object.keys(plan.agents)) {
  for (let repeat = 1; repeat <= plan.repeats; repeat++) {
    for (const arm of ['baseline', 'optimized']) {
      blocks.push({ agent, arm, repeat, schedule: items.map(({ id, request }) => ({ id, request })) });
    }
  }
}
const study = { plan, planSha256: 'frozen', blocks, items };
const action = (tool, ok = true, bytes = 11) => ({ tool, ok, bytes });
const runs = blocks.map(({ arm }) => ({
  trials: items.map(({ id, inline }) => {
    const n = arm === 'baseline' ? 2 : 1;
    return {
      id, answer: answers[id], status: 'complete',
      calls: [{ input: n * 100, output: n * 10, cacheRead: n * 50, cacheWrite: n * 2, extraCost: 0 }],
      tools: id === 'c' ? [action('write_file'), action('check', false), action('check')] :
        inline ? [] : [action('search'), action('read_file')],
    };
  }),
}));
const original = blind(items, runs);
const panel = reviewPanel(original, ['0111', '1011', '1101'].map(checks => original.map(r => ({ ...r, checks }))));
const evidence = await record(study, runs, panel);

test('inline tasks need no synthetic read and every repeat keeps real actions, charges and grades', () => {
  const json = JSON.stringify(evidence);
  assert.doesNotMatch(json, /private|total|ACTIVE|solve|answer|request|inline|rubric/);
  assert.equal(evidence.reviews.length, 2);
  const report = verify(study, evidence);
  assert.equal(JSON.stringify(evidence), json);
  assert.deepEqual(report.qualifies, { codex: true, claude: true });
  for (const band of Object.values(report.results)) {
    for (const agent of Object.values(band)) {
      for (const workload of [agent.extraction, agent.classification, agent.writing]) {
        for (const section of [workload, ...workload.byRepeat]) {
          const n = section === workload ? 3 : 1;
          for (const arm of [section.baseline, section.optimized]) {
            assert.deepEqual([arm.first, arm.success, arm.calls], [2 * n, 2 * n, 2 * n]);
            assert.deepEqual([arm.inline, arm.inlinePassed, arm.fileTasks, arm.filePassed], [n, n, n, n]);
            assert.deepEqual([arm.modelReads, arm.tools, arm.bytes, arm.noLookup], [n, 2 * n, 22 * n, 0]);
          }
          assert.equal(section.savings, 0.5);
          assert.deepEqual(section.losses, { inline: 0, file: 0 });
        }
      }
      const code = agent.code.optimized;
      assert.deepEqual([code.inline, code.fileTasks, code.edited, code.noLookup], [0, 3, 3, 0]);
      assert.deepEqual([code.checked, code.toolCounts.check, code.toolFailures], [3, 6, 3]);
    }
  }
  assert.equal(report.results.observed.codex.extraction.optimized.variableCost, 6 * 147.5e-6);
  assert.equal(report.results.cold.codex.extraction.optimized.variableCost, 6 * 192e-6);
});

test('missing file access, bad types, case errors and unsaved or incorrect code earn no credit', async () => {
  const rows = structuredClone(runs.slice(0, 3));
  const [code, inline, file, label, lookup, writing, note] = rows[0].trials;
  code.tools = [action('check', false), action('write_file', false)];
  rows[1].trials[0].answer = 'function solve(x) { return 6 }';
  rows[2].trials[0].answer = 'function solve(x) { return 12 }';
  inline.answer = '{"total":"3"}';
  file.tools = [action('read_file', true, 0), action('list_files')];
  label.answer = 'active';
  lookup.tools = [action('search', false)];
  writing.status = 'exit';
  note.tools = [];
  const data = await record({ ...study, blocks: blocks.slice(0, 3) }, rows, panel);
  assert.ok(data.blocks[0].trials.every(t => !t.pass));
  assert.deepEqual(data.blocks[0].trials.map(t => t.grade), [true, false, true, false, true, true, true]);
  assert.ok(data.blocks.slice(1).every(b => !b.trials[0].grade));
});

test('inline and file losses veto qualification even with equal pooled first passes', () => {
  for (const [lost, offset, group] of [[1, 2, 'inline'], [2, 1, 'file']]) {
    const data = structuredClone(evidence);
    for (const [block, task] of [[0, offset], [1, lost]]) {
      const row = data.blocks[block].trials[task];
      row.grade = row.pass = false;
    }
    const report = verify(study, data);
    assert.deepEqual(report.qualifies, { codex: false, claude: true });
    for (const band of Object.values(report.results)) {
      const workload = band.codex.extraction;
      assert.equal(workload.baseline.first, workload.optimized.first);
      assert.equal(workload.savings, 0.5);
      for (const section of [workload, workload.byRepeat[0]]) {
        assert.equal(section.losses[group], 1);
        assert.equal(section.meetsTarget, false);
        assert.match(section.reasons.join(' '), new RegExp(group));
      }
      assert.ok(workload.byRepeat[1].meetsTarget);
      assert.ok(workload.inconclusive);
    }
  }
});

test('offsetting losses between repeats and full price regressions still fail the combined gate', () => {
  const data = structuredClone(evidence);
  for (const [index, task] of [[0, 1], [1, 2], [2, 2], [3, 1]]) {
    const trial = data.blocks[index].trials[task];
    trial.grade = trial.pass = false;
  }
  for (const block of data.blocks.filter(b => b.agent === 'claude' && b.arm === 'optimized')) {
    for (const row of block.trials) row.calls[0].cacheRead = 250;
  }
  const report = verify(study, data);
  const { extraction } = report.results.observed.codex;
  assert.deepEqual(extraction.losses, { inline: 0, file: 0 });
  assert.ok(!extraction.meetsTarget && extraction.inconclusive);
  assert.match(extraction.reasons.join(' '), /Repeat 1 lost file/);
  assert.ok(report.results.observed.claude.extraction.meetsTarget);
  assert.equal(report.results.cold.claude.extraction.meetsTarget, false);
  assert.deepEqual(report.qualifies, { codex: false, claude: false });
});

test('unread files and failed deliveries keep all charges and zero-success costs are undefined', () => {
  const data = structuredClone(evidence);
  for (const block of data.blocks.filter(b => b.agent === 'codex' && b.arm === 'optimized')) {
    const [, first, second] = block.trials;
    first.status = 'exit';
    second.tools = [action('list_files'), action('search', false)];
    first.pass = second.pass = false;
  }
  const { optimized, savings } = verify(study, data).results.observed.codex.extraction;
  assert.deepEqual([optimized.noLookup, optimized.toolFailures, optimized.first], [3, 3, 0]);
  assert.equal(optimized.variableCost, 6 * 147.5e-6);
  assert.equal(optimized.costPerSuccess, null);
  assert.equal(savings, null);
});

test('source metadata, unearned grades, raw fields and altered activity are rejected', () => {
  for (const change of [
    rows => { rows[0].tools = []; },
    rows => { rows[1].pass = false; },
    rows => { rows[1].grade = false; },
    rows => { rows[1].status = 'exit'; },
    rows => { rows[1].answer = 'private'; },
    rows => { rows[2].tools = []; },
    rows => { rows[2].inline = true; },
    rows => { rows[3].tools = [action('write_file')]; },
    rows => { rows[4].tools[0].path = 'private'; },
    rows => { rows[5].review = 9; },
  ]) {
    const data = structuredClone(evidence);
    change(data.blocks[0].trials);
    assert.throws(() => validate(study, data));
  }
  for (const [index, inline] of [[0, true], [1, undefined], [2, 'true']]) {
    const other = structuredClone(study);
    other.items[index].inline = inline;
    assert.throws(() => verify(other, evidence), /Invalid task source/);
  }
});
