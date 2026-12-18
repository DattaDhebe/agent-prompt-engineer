import assert from 'node:assert/strict';
import test from 'node:test';
import { blind } from '../eval/agent/report.mjs';
import { record, verify } from '../eval/agent/named/report.mjs';

const path = 'notes/release-board.md';
const files = { [path]: 'Café opens at 9', 'archive.md': 'Former opening hours' };
const bytes = Buffer.byteLength(files[path]);
const plan = {
  agents: { codex: 'v1', claude: 'v2' }, toolHashes: { codex: 'one', claude: 'two' },
  runtime: { digest: 'digest' }, limit: 8, context: 8192, repeats: 2, uses: 200,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
  workloads: ['extraction', 'classification', 'writing', 'code'],
};
const items = [
  { id: 'time', workload: 'extraction', request: 'Use notes/release-board.md to answer.', expected: { hour: 9 },
    source: path, attachment: path, inline: false },
  { id: 'label', workload: 'classification', request: 'Classify the bulletin.', expected: 'OPEN',
    source: path, attachment: null, inline: false },
  { id: 'given', workload: 'classification', request: 'Classify this closed shop.', expected: 'CLOSED',
    attachment: null, inline: true },
  { id: 'note', workload: 'writing', request: 'Summarize the release board.', rubric: ['a', 'b', 'c', 'd'],
    source: path, attachment: path, inline: false },
  { id: 'fix', workload: 'code', request: 'Fix the increment.', attachment: null,
    publicTests: [{ input: 2, expected: 3 }], tests: [{ input: 4, expected: 5 }] },
].map(item => ({ files, ...item }));
const answers = { time: '{"hour":9}', label: 'OPEN', given: 'CLOSED', note: 'private reply',
  fix: 'function solve(x) { return x + 1 }' };
const blocks = [];
for (const agent of Object.keys(plan.agents)) {
  for (const repeat of [1, 2]) {
    for (const arm of repeat === 1 ? ['baseline', 'short', 'optimized'] : ['short', 'optimized', 'baseline']) {
      blocks.push({ agent, arm, repeat, schedule: items.map(({ id, request }) => ({ id, request })) });
    }
  }
}
const study = { plan, planSha256: 'frozen', blocks, items };
const action = (tool, ok = true, bytes = 17) => ({ tool, ok, bytes });
const charge = input => ({ input, output: 2, cacheRead: 10, cacheWrite: 1, extraCost: 0 });
const runs = blocks.map(({ arm }) => ({
  trials: items.map(({ id, attachment, inline }) => {
    const reference = arm === 'optimized' && attachment ? { path, bytes } : null;
    const calls = [charge({ baseline: 900, short: 300, optimized: 100 }[arm]), charge(4)];
    const tools = id === 'fix' ? [action('write_file')] : inline || reference ? [] : [action('search')];
    return { id, answer: answers[id] + (id === 'note' ? arm : ''), status: 'complete', calls, tools, reference };
  }),
}));
const panel = rows => blind(items, rows.map(b => ({ trials: b.trials.filter(t => t.status !== 'unmetered') })))
  .map(row => ({ ...row, checks: '1111', votes: ['1111', '1111', '1111'] }));
const original = await record(study, runs, panel(runs));
const optimized = blocks.findIndex(b => b.agent === 'claude' && b.arm === 'optimized' && b.repeat === 2);

test('three paired reports reuse anonymous grades and charge source input once, separate from tools', () => {
  const json = JSON.stringify(original);
  assert.doesNotMatch(json, /private reply|release-board|Café|solve|OPEN|CLOSED|request|answer|path/);
  assert.equal(original.reviews.length, 3);
  const data = JSON.parse(json);
  const { combined, role, attachment } = verify(study, data);
  assert.deepEqual(data, original);
  assert.deepEqual(data.blocks[optimized].trials[0].reference, { correct: true, bytes });
  assert.deepEqual(data.blocks[optimized].trials[0].tools, []);
  assert.deepEqual(runs[optimized].trials[0].reference, { path, bytes });
  assert.deepEqual(runs[optimized].trials[0].tools, []);
  for (const report of [combined, role, attachment]) assert.deepEqual(report.qualifies, { codex: true, claude: true });
  for (const band of ['observed', 'cold']) {
    for (const agent of Object.keys(plan.agents)) {
      const both = combined.results[band][agent];
      const short = role.results[band][agent];
      const attached = attachment.results[band][agent];
      for (const name of plan.workloads) {
        assert.deepEqual(both[name].baseline, short[name].baseline);
        assert.deepEqual(both[name].optimized, attached[name].optimized);
        assert.deepEqual(short[name].optimized, attached[name].baseline);
      }
      for (const group of [both.extraction, both.writing]) {
        for (const section of [group, ...group.byRepeat]) {
          const { optimized: o, baseline: b } = section;
          const n = section === group ? 2 : 1;
          assert.deepEqual([b.attached, b.sourceBytes, b.modelReads, b.tools, b.bytes], [0, 0, n, n, 17 * n]);
          assert.deepEqual([o.attached, o.sourceBytes, o.wrongSource, o.modelReads, o.noLookup], [n, bytes * n, 0, 0, 0]);
          assert.deepEqual([o.calls, o.tools, o.toolCounts.read_file, o.bytes, o.first], [2 * n, 0, 0, 0, n]);
          assert.deepEqual([o.initialInput, b.initialInput, o.input], [111 * n, 911 * n, 104 * n]);
        }
      }
      assert.equal(both.code.optimized.edited, 2);
      assert.equal(both.code.optimized.noLookup, 0);
      assert.equal(both.classification.optimized.noLookup, 0);
      assert.equal(both.classification.optimized.inlinePassed, 2);
      assert.equal(both.classification.optimized.filePassed, 2);
      assert.equal(both.classification.optimized.modelReads, 2);
      assert.equal(short.extraction.optimized.initialInput, 622);
    }
  }
  assert.equal(combined.results.observed.codex.extraction.optimized.variableCost, 249e-6);
  assert.equal(combined.results.cold.codex.extraction.optimized.variableCost, 284e-6);
});

test('actual reads count once per session, failed and empty reads do not satisfy a file task', () => {
  const data = structuredClone(original);
  const [time, label, , note, fix] = data.blocks[optimized].trials;
  time.tools = [action('read_file'), action('search'), action('read_file', false)];
  label.tools = [action('list_files'), action('search', true, 0), action('read_file', false)];
  label.pass = false;
  note.tools = [action('read_file', false)];
  note.status = 'exit';
  note.pass = false;
  fix.tools = [action('write_file', false)];
  fix.pass = false;
  const agent = verify(study, data).combined.results.observed.claude;
  const o = agent.extraction.byRepeat[1].optimized;
  assert.deepEqual([o.attached, o.modelReads, o.toolFailures, o.tools, o.bytes], [1, 1, 1, 3, 51]);
  assert.equal(o.toolCounts.read_file, 2);
  assert.equal(agent.code.optimized.edited, 1);
  assert.equal(agent.classification.optimized.noLookup, 1);
  assert.equal(agent.classification.losses.file, 1);
  const w = agent.writing.byRepeat[1].optimized;
  assert.deepEqual([w.modelReads, w.noLookup, w.toolCounts.read_file, w.bytes], [0, 0, 1, 17]);
  assert.equal(w.costPerSuccess, null);
  assert.equal(w.variableCost, 124.5e-6);
});

test('wrong sources cannot earn lookup credit and veto both attachment comparisons even after a real read', async () => {
  const changed = structuredClone(study);
  changed.items[0].source = 'archive.md';
  const rows = structuredClone(runs);
  rows[optimized].trials[0].tools.push(action('search'));
  const data = await record(changed, rows, panel(rows));
  assert.equal(data.blocks[optimized].trials[0].pass, true);
  const { combined, role, attachment } = verify(changed, data);
  assert.deepEqual(role.qualifies, { codex: true, claude: true });
  for (const report of [combined, attachment]) {
    assert.deepEqual(report.qualifies, { codex: false, claude: false });
    for (const band of Object.values(report.results)) {
      const group = band.claude.extraction;
      assert.equal(group.optimized.wrongSource, 2);
      assert.equal(group.optimized.noLookup, 1);
      assert.equal(group.optimized.first, 1);
      assert.equal(group.byRepeat[0].optimized.wrongSource, 1);
      assert.equal(band.claude.writing.meetsTarget, false);
      assert.match(band.claude.writing.reasons.join(' '), /incorrect source/);
    }
  }
});

test('unmetered attempts preserve known charges and never assume an attachment or initial input', async () => {
  const rows = structuredClone(runs);
  rows[optimized].trials[0] = { id: 'time', status: 'unmetered', calls: [charge(20)], problem: 'tool-json' };
  rows[optimized].trials[3] = { id: 'note', status: 'unmetered', calls: [], problem: 'no-final' };
  const data = await record(study, rows, panel(rows));
  const { combined, role, attachment } = verify(study, data);
  assert.equal(role.qualifies.claude, true);
  for (const report of [combined, attachment]) {
    assert.deepEqual(report.qualifies, { codex: true, claude: false });
    const { extraction, writing } = report.results.observed.claude;
    assert.equal(extraction.savings, null);
    assert.equal(extraction.optimized.attempts, 2);
    assert.equal(extraction.optimized.first, 1);
    assert.equal(extraction.optimized.initialInput, 111 + 31);
    assert.equal(extraction.optimized.attached, 1);
    assert.equal(extraction.optimized.sourceBytes, bytes);
    assert.equal(extraction.optimized.unknownCalls, 1);
    assert.equal(writing.optimized.initialInput, null);
    assert.equal(writing.byRepeat[0].optimized.initialInput, 111);
    assert.equal(writing.byRepeat[1].optimized.initialInput, null);
  }
  for (const change of [{ reference: null }, { problem: 'private error' }, { tools: [] }, { calls: [charge(-1)] }]) {
    const copy = structuredClone(data);
    Object.assign(copy.blocks[optimized].trials[0], change);
    assert.throws(() => verify(study, copy));
  }
});

test('rejects forged attachments, private data, automatic checks and mismatched identities or votes', async () => {
  for (const change of [
    rows => { rows[0].trials[0].reference = { path, bytes }; },
    rows => { rows[1].trials[0].reference = { correct: true, bytes }; },
    rows => { rows[optimized].trials[0].reference = null; },
    rows => { rows[optimized].trials[0].reference.bytes--; },
    rows => { rows[optimized].trials[0].reference.path = 'archive.md'; },
    rows => { delete rows[optimized].trials[1].reference; },
    rows => { rows[optimized].trials[2].reference = { path, bytes }; },
  ]) {
    const copy = structuredClone(runs);
    change(copy);
    await assert.rejects(record(study, copy, panel(copy)), /source reference/);
    const data = structuredClone(original);
    change(data.blocks);
    assert.throws(() => verify(study, data), /source reference/);
  }
  for (const change of [
    b => { b.agent = 'codex'; },
    b => { b.arm = 'short'; },
    b => { b.trials.reverse(); },
    b => { b.trials[0].reference.correct = false; },
    b => { b.trials[0].pass = false; },
    b => { b.trials[1].tools = []; },
    b => { b.trials[4].tools[0].checked = 'pass'; },
    b => { b.trials[4].tools[0].path = path; },
    (b, data) => { data.reviews.push(['1111', '1111', '1111']); },
  ]) {
    const data = structuredClone(original);
    change(data.blocks[optimized], data);
    assert.throws(() => verify(study, data));
  }
});
