import assert from 'node:assert/strict';
import test from 'node:test';
import { blind } from '../eval/agent/report.mjs';
import { record as original, verify as score } from '../eval/agent/guided/report.mjs';
import { record, verify } from '../eval/agent/steady/report.mjs';

const plan = {
  agents: { codex: 'A', claude: 'B' }, toolHashes: { codex: 'a', claude: 'b' },
  runtime: { digest: 'local' }, context: 4096, limit: 8, uses: 200, repeats: 4,
  rates: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
  workloads: ['code', 'extraction', 'classification', 'writing'],
};
const request = 'Return only JSON with sku (string) and count (integer).';
const expected = { sku: '01', count: 5 };
const text = JSON.stringify(expected);
const wrapped = value => '```json\n' + value + '\n```';
const items = [
  // A malformed saved solution resembles a deliverable chat response.
  // Even a misrouted request must never pass the file through the formatter.
  { id: 'a', workload: 'code', selected: 'extraction', request: 'Read parts.csv. ' + request, file: 'inc.js',
    publicTests: [{ input: 0, expected: 1 }], tests: [{ input: 2, expected: 3 }] },
  { id: 'b', workload: 'extraction', selected: 'extraction', expected, inline: false,
    request: 'Read stock.csv. ' + request },
  { id: 'c', workload: 'extraction', selected: 'extraction', expected, inline: true,
    request: 'The sku is 01 and the count is 5. ' + request },
  { id: 'd', workload: 'classification', selected: 'classification', expected: 'Done',
    request: 'Choose a label.', inline: true },
  { id: 'e', workload: 'writing', selected: 'writing', request: 'Write a greeting.',
    inline: true, rubric: ['tone', 'length', 'opening', 'closing'] },
];
const blocks = [];
for (const agent of Object.keys(plan.agents)) {
  for (const repeat of [1, 2, 3, 4]) {
    for (const arm of repeat % 2 ? ['baseline', 'optimized'] : ['optimized', 'baseline']) {
      blocks.push({ agent, arm, repeat, schedule: repeat % 2 ? items : [...items].reverse() });
    }
  }
}
const study = { plan, items, blocks, planSha256: 'test' };
const answers = { a: wrapped(text), b: text, c: text, d: 'Done', e: 'Hello' };
const runs = blocks.map(({ arm, schedule }) => ({ trials: schedule.map(({ id, inline, workload }) => ({
  id, status: 'complete', answer: arm === 'optimized' && workload === 'extraction' ? wrapped(text) : answers[id],
  calls: [{ input: arm === 'baseline' ? 900 : 100, output: 10, cacheRead: 7, cacheWrite: 3, extraCost: 0 }],
  tools: inline ? [] : [{ tool: id === 'a' ? 'write_file' : 'read_file', ok: true, bytes: 6 }],
})) }));
const panel = blind(items, runs).map(row => ({ ...row, votes: ['1111', '1011', '1111'], checks: '1111' }));
const index = blocks.findIndex(b => b.repeat === 2 && b.agent === 'claude' && b.arm === 'optimized');
const trial = (rows, id, at = index) => rows[at].trials.find(t => t.id === id);
const data = await record(study, structuredClone(runs), panel);

test('delivery retains the private originals and reproduces independent raw grades and charges', async () => {
  const history = structuredClone(runs);
  const evidence = await record(study, history, panel);
  assert.deepEqual(history, runs);
  assert.deepEqual(evidence, data);
  assert.doesNotMatch(JSON.stringify(evidence), /answer|Hello|solve\(|stock|request|sku|count|expected/);
  const report = verify(study, evidence);
  assert.deepEqual(evidence, data);
  assert.deepEqual(report.raw, score(study, await original(study, runs, panel)));
  assert.ok(!Object.hasOwn(trial(evidence.blocks, 'a'), 'delivered'));
  assert.deepEqual(report.qualifies, { codex: false, claude: false });
  for (const [price, band] of Object.entries(report.results)) {
    for (const [agent, groups] of Object.entries(band)) {
      assert.equal(groups.extraction.meetsTarget, true);
      assert.equal(report.raw.results[price][agent].extraction.meetsTarget, false);
      for (const [name, group] of Object.entries(groups)) {
        const raw = report.raw.results[price][agent][name];
        for (const row of [group, ...group.byRepeat]) {
          const before = row === group ? raw : raw.byRepeat[row.repeat - 1];
          for (const arm of ['baseline', 'optimized']) {
            const total = row[arm];
            const changes = arm === 'optimized' && name === 'extraction' ? (row === group ? 8 : 2) : 0;
            assert.equal(total.delivered, changes);
            assert.equal(total.recovered, changes);
            assert.equal(total.first, before[arm].first + changes);
            assert.equal(total.variableCost, before[arm].variableCost);
            if (changes) assert.equal(before[arm].costPerSuccess, null);
          }
        }
      }
    }
  }
});

test('wrong values and missing reads stay failures, and incomplete or baseline replies stay unchanged', async () => {
  const history = structuredClone(runs);
  trial(history, 'c').answer = wrapped('{"sku":"01","count":6}');
  trial(history, 'b').tools = [];
  trial(history, 'b', index + 1).answer = wrapped(text);
  const last = blocks.findIndex(b => b.repeat === 4 && b.agent === 'claude' && b.arm === 'optimized');
  trial(history, 'b', last).status = 'exit';
  trial(history, 'c', last).answer = text;
  const evidence = await record(study, history, panel);
  const rows = evidence.blocks;
  assert.equal(trial(rows, 'c').delivered, true);
  assert.equal(trial(rows, 'c').grade, false);
  assert.equal(trial(rows, 'b').delivered, true);
  assert.equal(trial(rows, 'b').grade, true);
  assert.equal(trial(rows, 'b').pass, false);
  for (const row of [trial(rows, 'b', index + 1), trial(rows, 'b', last), trial(rows, 'c', last)]) {
    assert.ok(!Object.hasOwn(row, 'delivered'));
  }
  assert.equal(trial(rows, 'b', index + 1).grade, false);
  assert.equal(trial(rows, 'b', last).grade, false);
  const group = verify(study, evidence).results.observed.claude.extraction;
  assert.equal(group.optimized.delivered, 6);
  assert.equal(group.optimized.recovered, 4);
  assert.equal(group.byRepeat[1].optimized.recovered, 0);
  assert.equal(group.meetsTarget, false);
});

test('interrupted attempts keep their known spend and block both comparisons', async () => {
  const history = structuredClone(runs);
  const row = trial(history, 'c');
  delete row.answer;
  delete row.tools;
  Object.assign(row, { status: 'unmetered', problem: 'tool-json' });
  const evidence = await record(study, history, panel);
  const report = verify(study, evidence);
  for (const results of [report.results, report.raw.results]) {
    const group = results.observed.claude.extraction;
    assert.equal(group.optimized.input, 800);
    assert.equal(group.savings, null);
    assert.equal(group.inconclusive, true);
  }
  assert.equal(report.results.observed.claude.extraction.optimized.delivered, 7);
  trial(evidence.blocks, 'c').delivered = true;
  assert.throws(() => verify(study, evidence));
});

test('rejects attempts to change valid answers or non-extraction candidates', async () => {
  const valid = structuredClone(study);
  valid.items[1].expected = wrapped(text);
  await assert.rejects(record(valid, runs, panel), /correct answer/);
  const mismatch = structuredClone(study);
  mismatch.items[1].workload = 'classification';
  await assert.rejects(record(mismatch, runs, panel), /candidate/);
  const history = structuredClone(runs);
  trial(history, 'c').delivered = true;
  await assert.rejects(record(study, history, panel), /fields/);
});

test('forged markers, extra metadata and invalid schedules fail closed', () => {
  for (const mutate of [
    ...[false, undefined, null, 1, 'true'].map(value => d => { trial(d.blocks, 'b').delivered = value; }),
    d => { trial(d.blocks, 'b', index + 1).delivered = true; },
    d => { trial(d.blocks, 'a').delivered = true; },
    d => { trial(d.blocks, 'd').delivered = true; },
    d => { trial(d.blocks, 'b').status = 'exit'; },
    d => { Object.assign(trial(d.blocks, 'c'), { empty: true, grade: false, pass: false }); },
    d => { trial(d.blocks, 'c').answer = 'private'; },
    d => { trial(d.blocks, 'b').tools[0].path = 'private'; },
    d => { d.raw = 'private'; },
    d => { d.blocks[index].trials.reverse(); },
    d => { d.blocks.pop(); },
  ]) {
    const copy = structuredClone(data);
    mutate(copy);
    assert.throws(() => verify(study, copy));
  }
  for (const patch of [{ selected: null }, { selected: 'code' }, { file: 'x' }, { request: 'Give JSON.' }]) {
    const copy = structuredClone(study);
    Object.assign(copy.items[1], patch);
    assert.throws(() => verify(copy, data), /candidate/);
  }
  assert.throws(() => verify({ ...study, plan: { ...plan, repeats: 3 } }, data), /four repeats/);
});
