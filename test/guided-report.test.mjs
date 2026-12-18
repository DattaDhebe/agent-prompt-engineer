import assert from 'node:assert/strict';
import test from 'node:test';
import { blind } from '../eval/agent/report.mjs';
import { verifyAttempts } from '../eval/agent/desk/account.mjs';
import { record, verify } from '../eval/agent/guided/report.mjs';

const plan = {
  agents: { codex: 'A', claude: 'B' }, toolHashes: { codex: 'a', claude: 'b' },
  runtime: { digest: 'local' }, context: 4096, limit: 8, uses: 200, repeats: 3,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
  workloads: ['code', 'extraction', 'classification', 'writing'],
};
const items = [
  { id: 'a', workload: 'code', selected: 'code', request: 'Repair the increment.',
    publicTests: [{ input: 0, expected: 1 }], tests: [{ input: 2, expected: 3 }] },
  { id: 'b', workload: 'extraction', selected: 'extraction', request: 'Read count.json.',
    inline: false, expected: { count: 1 } },
  { id: 'c', workload: 'classification', selected: 'classification', request: 'Choose a label.',
    inline: true, expected: 'Done' },
  { id: 'd', workload: 'classification', selected: null, request: 'Use the project labels.',
    inline: false, expected: 'Done' },
  { id: 'e', workload: 'writing', selected: 'writing', request: 'Write a greeting.',
    inline: true, rubric: ['tone', 'length', 'opening', 'closing'] },
];
const blocks = [];
for (const agent of Object.keys(plan.agents)) {
  for (const repeat of [1, 2, 3]) {
    for (const arm of repeat === 2 ? ['optimized', 'baseline'] : ['baseline', 'optimized']) {
      blocks.push({ agent, repeat, arm, schedule: repeat === 2 ? [...items].reverse() : items });
    }
  }
}
const study = { plan, items, blocks, planSha256: 'test' };
const charge = input => ({ input, output: 2, cacheRead: 7, cacheWrite: 3, extraCost: 0 });
const answers = { a: 'function solve(x) { return x + 1; }', b: '{"count":1}', c: 'Done', d: 'Done', e: 'Hello' };
const runs = blocks.map(({ arm, schedule }) => ({ trials: schedule.map(({ id, inline }) => ({
  id, status: 'complete', answer: answers[id],
  calls: [charge(arm === 'baseline' ? 900 : 100), charge(10)],
  tools: inline ? [] : [{ tool: id === 'a' ? 'write_file' : 'read_file', bytes: 6, ok: true }],
})) }));
const votes = history => blind(items, history.map(b => ({
  trials: b.trials.filter(t => t.status !== 'unmetered'),
}))).map(r => ({ ...r, votes: ['1111', '1011', '1111'], checks: '1111' }));
const original = await record(study, runs, votes(runs));
const second = (agent, arm) => blocks.findIndex(b => b.agent === agent && b.arm === arm && b.repeat === 2);
const index = second('claude', 'optimized');
const trial = (data, id) => data.blocks[index].trials.find(row => row.id === id);

test('selection is derived from the protocol without changing charges, grades or public trial fields', () => {
  const data = structuredClone(original);
  const report = verify(study, data);
  assert.deepEqual(data, original);
  assert.equal(data.reviews.length, 1);
  assert.doesNotMatch(JSON.stringify(data), /answer|Hello|solve\(|request|guided|selected|wrong/);
  assert.deepEqual(report.qualifies, { claude: true, codex: true });
  for (const band of Object.values(report.results)) {
    for (const groups of Object.values(band)) {
      for (const [name, group] of Object.entries(groups)) {
        for (const row of [group, ...group.byRepeat]) {
          const repeats = row === group ? 3 : 1;
          const attempts = repeats * (name === 'classification' ? 2 : 1);
          for (const arm of ['baseline', 'optimized']) {
            const total = row[arm];
            const expected = arm === 'optimized' ? repeats : 0;
            assert.equal(total.attempts, attempts);
            assert.equal(total.first, attempts);
            assert.equal(total.calls, 2 * attempts);
            assert.equal(total.initialInput, attempts * (arm === 'optimized' ? 110 : 910));
            assert.equal(total.guided, expected);
            assert.equal(total.guidedPassed, expected);
            assert.equal(total.wrong, 0);
            for (const key of ['initialInput', 'guided', 'guidedPassed', 'wrong']) delete total[key];
          }
        }
      }
    }
  }
  assert.deepEqual(report, verifyAttempts(study, original));
});

test('a wrong guide or a completely missed workload vetoes every repeat despite cheaper perfect answers', () => {
  for (const selected of ['writing', null]) {
    const modified = structuredClone(study);
    modified.items[2].selected = selected;
    const { results, qualifies } = verify(modified, original);
    assert.deepEqual(qualifies, { claude: false, codex: false });
    for (const band of Object.values(results)) {
      for (const groups of Object.values(band)) {
        assert.equal(groups.writing.meetsTarget, true);
        const group = groups.classification;
        for (const row of [group, ...group.byRepeat]) {
          assert.equal(row.meetsTarget, false);
          assert.equal(row.inconclusive, true);
          assert.ok(row.savings > 0.3);
          assert.equal(row.optimized.wrong, selected === null ? 0 : row === group ? 3 : 1);
          assert.equal(row.optimized.guided, row.optimized.wrong);
          assert.match(row.reasons.join(' '), selected === null ? /No guide/ : /wrong workload/);
        }
      }
    }
  }
});

test('one lost inline pass still vetoes a repeat even if a fallback passes and overall accuracy holds', () => {
  const data = structuredClone(original);
  const baseline = data.blocks[second('claude', 'baseline')].trials.find(t => t.id === 'd');
  baseline.tools = [];
  baseline.pass = false;
  Object.assign(trial(data, 'c'), { grade: false, pass: false });
  const report = verify(study, data);
  assert.deepEqual(report.qualifies, { claude: false, codex: true });
  for (const band of Object.values(report.results)) {
    const group = band.claude.classification;
    const row = group.byRepeat[1];
    assert.equal(row.baseline.first, row.optimized.first);
    assert.equal(row.optimized.guidedPassed, 0);
    assert.equal(row.optimized.guided, 1);
    assert.equal(group.optimized.guidedPassed, 2);
    assert.equal(row.losses.inline, 1);
    assert.equal(row.meetsTarget, false);
    assert.equal(group.meetsTarget, false);
  }
});

test('rejected streams retain charges, block the interrupted repeat and do not fabricate votes', async () => {
  const history = structuredClone(runs);
  const rows = history[index].trials;
  rows[0] = { id: 'e', status: 'unmetered', problem: 'tool-json', calls: [charge(20)] };
  rows[2] = { id: 'c', status: 'unmetered', problem: 'no-final', calls: [] };
  const data = await record(study, history, votes(history));
  assert.deepEqual(trial(data, 'e'), rows[0]);
  assert.deepEqual(trial(data, 'c'), rows[2]);
  const { results, qualifies } = verify(study, data);
  assert.deepEqual(qualifies, { codex: true, claude: false });
  for (const band of Object.values(results)) {
    const { writing, classification, extraction } = band.claude;
    assert.equal(writing.savings, null);
    assert.equal(writing.optimized.initialInput, 250);
    assert.equal(writing.optimized.input, 240);
    assert.equal(writing.optimized.unknownCalls, 1);
    assert.equal(writing.optimized.guided, 3);
    assert.equal(writing.optimized.guidedPassed, 2);
    assert.equal(classification.optimized.costPerSuccess, null);
    assert.equal(classification.optimized.initialInput, null);
    assert.equal(classification.byRepeat[1].optimized.initialInput, null);
    assert.equal(classification.byRepeat[0].optimized.initialInput, 220);
    assert.equal(extraction.byRepeat[1].inconclusive, true);
    assert.equal(extraction.byRepeat[0].meetsTarget, true);
    assert.equal(extraction.meetsTarget, false);
  }
  for (const extra of [{ problem: 'raw message' }, { calls: [charge(-1)] }, { selected: 'code' }, { tools: [] }]) {
    const copy = structuredClone(data);
    Object.assign(trial(copy, 'e'), extra);
    assert.throws(() => verify(study, copy));
  }
});

test('invalid selector state, unexpected metadata, duplicate trials and ordering changes fail validation', () => {
  for (const selected of [undefined, '', false, 'unknown']) {
    const modified = structuredClone(study);
    modified.items[0].selected = selected;
    assert.throws(() => verify(modified, original), /selection/);
  }
  for (const mutate of [
    data => { trial(data, 'b').tools[0].checked = 'pass'; },
    data => { trial(data, 'c').selected = 'code'; },
    data => { trial(data, 'c').problem = 'no-final'; },
    data => { data.blocks[index].trials.reverse(); },
    data => { data.blocks[index].trials.push(trial(data, 'e')); },
    data => { data.blocks[index].arm = 'short'; },
    data => { data.reviews.push(['1111', '1111', '1111']); },
  ]) {
    const copy = structuredClone(original);
    mutate(copy);
    assert.throws(() => verify(study, copy));
  }
});
