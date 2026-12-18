import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../docs/agents/workspace.js', import.meta.url), 'utf8');
const { breakdown, checkedPair, auditRows, guidedDecision } =
  runInNewContext(script + '\nworkspaceView', { dollars: String, number: String });
const values = rows => Object.fromEntries(rows.map(([key, pair]) => [key, [...pair]]));

function setup(n) {
  return {
    attempts: 4, first: 0, calls: 12 + n, variableCost: n / 8, costPerSuccess: null,
    input: n * 100, cacheRead: n * 2, cacheWrite: n, output: n * 7,
    statuses: { complete: 2, limit: 1, exit: 1 },
    noLookup: 2, edited: 1,
    tools: n * 10, toolFailures: n * 2, bytes: n * 500,
    toolCounts: { list_files: n, search: n, read_file: n * 4, write_file: n * 2, check: n, invalid: n },
  };
}

function comparison(n) {
  return { baseline: setup(n), optimized: setup(n + 1) };
}

const reports = {
  code: { ...comparison(4), byRepeat: [{ repeat: 1, ...comparison(1) }, { repeat: 2, ...comparison(2) }] },
  writing: { ...comparison(8), byRepeat: [{ repeat: 1, ...comparison(3) }, { repeat: 2, ...comparison(4) }] },
};

function rows(scope, round) {
  const { usage, actions } = breakdown(reports, scope, round);
  return Object.fromEntries([...usage, ...actions].map(([key, values]) => [key, [...values]]));
}

test('workspace activity preserves spend, limits and exits when no task passed', () => {
  const all = rows('all', 'all');
  assert.deepEqual(all.Sessions, [8, 8]);
  assert.deepEqual(all['No content read'], [4, 4]);
  assert.deepEqual(all['Edited a file'], [2, 2]);
  assert.deepEqual(all['First passes'], [0, 0]);
  assert.deepEqual(all['Trial spend'], [1.5, 1.75]);
  assert.deepEqual(all['Client exits'], [2, 2]);
  assert.deepEqual(all['Call limit reached'], [2, 2]);
  assert.deepEqual(all['Model calls'], [36, 38]);
  assert.deepEqual(all['Cache reads'], [24, 28]);
  assert.deepEqual(all['Cache writes'], [12, 14]);
});

test('workspace filters use matching tools and usage for each workload and repeat', () => {
  assert.deepEqual(rows('all', '1')['Fresh input tokens'], [400, 600]);
  assert.deepEqual(rows('code', 'all')['Tool output bytes'], [2000, 2500]);
  const selected = rows('writing', '2');
  assert.deepEqual(selected['Read file'], [16, 20]);
  assert.deepEqual(selected['Write file'], [8, 10]);
  assert.deepEqual(selected['Run checks'], [4, 5]);
  assert.deepEqual(selected['Model calls'], [16, 17]);
  assert.deepEqual(selected['All actions'], [40, 50]);
  assert.deepEqual(selected.Unsuccessful, [8, 10]);
  assert.deepEqual(selected['Invalid calls'], [4, 5]);
});

test('approved file filters keep attachment counts and bytes separate from tool activity', () => {
  const data = structuredClone(reports);
  for (const group of Object.values(data)) {
    for (const run of [group, ...group.byRepeat]) {
      Object.assign(run.baseline, { correct: 1, attached: 0, sourceBytes: 0, wrongSource: 0, modelReads: 2 });
      Object.assign(run.optimized, { correct: 2, attached: 2, sourceBytes: 400, wrongSource: 1, modelReads: 1 });
    }
  }
  const selected = data.writing.byRepeat[1].optimized;
  Object.assign(selected, { sourceBytes: 120, noLookup: 1, wrongSource: 0 });
  const all = breakdown(data, 'all', 'all', 'sources');
  assert.deepEqual(values(all.files), {
    'File attached': [0, 4], 'Wrong file': [0, 2], 'Tool lookup hit': [4, 2], 'Attached bytes': [0, 800],
  });
  const one = breakdown(data, 'writing', '2', 'sources');
  assert.deepEqual(values(one.files)['Attached bytes'], [0, 120]);
  assert.deepEqual(values(one.files)['Wrong file'], [0, 0]);
  assert.deepEqual(values(one.usage)['Correct results'], [1, 2]);
  assert.deepEqual(values(one.usage)['First passes'], [0, 0]);
  assert.deepEqual(values(one.usage)['No lookup credit'], [2, 1]);
  const previous = breakdown(reports, 'writing', '2');
  assert.deepEqual(one.actions, previous.actions);
  assert.equal(previous.files.length, 0);
});

function mixedTasks() {
  const data = structuredClone(reports);
  for (const [workload, group] of Object.entries(data)) {
    for (const run of [group, ...group.byRepeat]) {
      for (const arm of ['baseline', 'optimized']) {
        const code = workload === 'code';
        Object.assign(run[arm], {
          inline: code ? 0 : 3, inlinePassed: code ? 0 : 2,
          fileTasks: code ? 4 : 1, filePassed: code ? 3 : 0,
          first: code ? 3 : 2, modelReads: code ? 4 : 0, noLookup: code ? 0 : 1,
          edited: code ? 4 : 0, checked: code ? 2 : 0, unknownCalls: arm === 'optimized' && code ? 1 : 0,
          initialInput: arm === 'optimized' ? 6000 : 12000,
        });
      }
    }
  }
  Object.assign(data.writing.byRepeat[1].optimized, {
    first: 2, inlinePassed: 1, filePassed: 1, modelReads: 1, noLookup: 0,
  });
  return data;
}

test('short role filters show first passes by source and count tool use per session separately', () => {
  const data = mixedTasks();
  const selected = (scope, round) => breakdown(data, scope, round, 'desk');
  const all = selected('all', 'all');
  assert.deepEqual(values(all.subsets), {
    'Self-contained': ['2/3', '2/3'], 'Needs a file': ['3/5', '3/5'],
  });
  assert.deepEqual(values(all.usage)['Avg. first input'], [3000, 1500]);
  assert.deepEqual(values(all.usage)['Unverified calls'], [0, 1]);
  assert.deepEqual(values(all.usage)['Metered calls'], [36, 38]);
  assert.deepEqual(values(all.usage)['Ran checks'], [2, 2]);
  assert.deepEqual(values(all.actions)['Run checks'], [12, 14]);
  assert.deepEqual(values(selected('code', '1').subsets)['Self-contained'], ['—', '—']);
  const writing = selected('writing', '2');
  assert.deepEqual(values(writing.usage)['Read or found content'], [0, 1]);
  assert.deepEqual(values(writing.usage)['Missed lookup'], [1, 0]);
  assert.deepEqual(values(writing.usage)['First passes'], [2, 2]);
  assert.deepEqual(values(writing.subsets), {
    'Self-contained': ['2/3', '1/3'], 'Needs a file': ['0/1', '1/1'],
  });
  assert.equal(writing.files.length, 0);
  assert.equal(breakdown(reports, 'all', 'all').subsets.length, 0);
});

test('each checks-on-save comparison maps the selected results and labels to the same two setups', () => {
  const data = { combined: {}, role: {}, feedback: {} };
  for (const [pair, left, right] of [
    ['combined', 'Standard', 'Short + checks'],
    ['role', 'Standard', 'Short'],
    ['feedback', 'Short', 'Short + checks'],
  ]) {
    const [study, label, baseline] = checkedPair(data, pair);
    assert.equal(study, data[pair]);
    assert.equal(baseline, left);
    assert.equal(label, right);
  }
});

test('automatic checks count each save separately from sessions and explicit check calls', () => {
  const data = mixedTasks();
  for (const group of Object.values(data)) {
    for (const run of [group, ...group.byRepeat]) {
      Object.assign(run.baseline, { autoPass: 0, autoFail: 0, unavailable: 0 });
      Object.assign(run.optimized, { autoPass: 0, autoFail: 0, unavailable: 0 });
    }
  }
  Object.assign(data.code.optimized, { autoPass: 4, autoFail: 5, unavailable: 1, initialInput: null });
  Object.assign(data.code.byRepeat[1].optimized, { autoPass: 2, autoFail: 3, unavailable: 1 });
  const all = breakdown(data, 'all', 'all', 'checked');
  assert.deepEqual(values(all.feedback), { Passed: [0, 4], Failed: [0, 5], Unavailable: [0, 1] });
  assert.deepEqual(values(all.usage)['Known spend'], [1.5, 1.75]);
  assert.deepEqual(values(all.usage)['Unverified calls'], [0, 1]);
  assert.deepEqual(values(all.usage)['Avg. first input'], [3000, null]);
  const [, inputs, format] = all.usage.find(([name]) => name === 'Avg. first input');
  assert.deepEqual([...inputs].map(format), ['3000', '—']);
  const code = breakdown(data, 'code', '2', 'checked');
  assert.deepEqual(values(code.feedback), { Passed: [0, 2], Failed: [0, 3], Unavailable: [0, 1] });
  assert.deepEqual(values(code.usage)['Requested checks'], [2, 2]);
  assert.deepEqual(values(code.usage)['Avg. first input'], [3000, 1500]);
  assert.deepEqual(values(code.actions)['Run checks'], [2, 3]);
  assert.deepEqual(values(code.actions)['Write file'], [4, 6]);
  assert.deepEqual(values(code.actions)['All actions'], [20, 30]);
  const writing = breakdown(data, 'writing', '2', 'checked');
  assert.deepEqual(values(writing.usage)['Missed lookup'], [1, 0]);
  assert.deepEqual(values(writing.subsets)['Needs a file'], ['0/1', '1/1']);
  assert.deepEqual(values(writing.feedback), { Passed: [0, 0], Failed: [0, 0], Unavailable: [0, 0] });
  assert.equal(breakdown(data, 'all', 'all', 'desk').feedback.length, 0);
});

test('save outcomes distinguish public tests from full grading and follow activity filters', () => {
  const data = mixedTasks();
  data.code.optimized.saves = { failedFirst: 3, revised: 2, recovered: 1, lastPublicPass: 2, accepted: 1, missing: 1 };
  data.code.byRepeat[1].optimized.saves = { failedFirst: 0, revised: 0, recovered: 0, lastPublicPass: 0, accepted: 0, missing: 0 };
  const note = (scope, round) => breakdown(data, scope, round, 'checked').outcomes;
  assert.match(note('all', 'all'), /Of 3 .*2 had another edit and 1 passed full grading/);
  assert.match(note('code', 'all'), /Of 2 .*1 passed full grading.*Missing tool history in 1/);
  assert.match(note('code', '2'), /No recorded first save failed/);
  assert.equal(note('writing', 'all'), '');
  assert.equal(note('code', '1'), '');
  assert.equal(breakdown(data, 'all', 'all', 'desk').outcomes, '');
});

test('guide counts follow workspace filters while fallbacks stay in usage, pass and cost totals', () => {
  const data = mixedTasks();
  for (const group of Object.values(data)) {
    for (const run of [group, ...group.byRepeat]) {
      Object.assign(run.baseline, { guided: 0, guidedPassed: 0, wrong: 0 });
      Object.assign(run.optimized, { guided: 3, guidedPassed: 2, wrong: 0 });
    }
  }
  Object.assign(data.writing.optimized, { guided: 2, guidedPassed: 1, wrong: 1 });
  Object.assign(data.writing.byRepeat[1].optimized, { guided: 0, guidedPassed: 0 });
  const all = breakdown(data, 'all', 'all', 'guided');
  assert.deepEqual(values(all.guided), {
    'Guide selected': [0, 5], 'Passed with guide': [0, 3], 'Wrong guide': [0, 1], 'Default role': [8, 3],
  });
  const desk = breakdown(data, 'all', 'all', 'desk');
  for (const key of ['usage', 'subsets', 'actions']) assert.deepEqual(values(all[key]), values(desk[key]));
  assert.equal(desk.guided.length, 0);
  assert.equal(all.feedback.length, 0);
  const writing = breakdown(data, 'writing', '2', 'guided');
  assert.deepEqual(values(writing.guided)['Guide selected'], [0, 0]);
  assert.deepEqual(values(writing.guided)['Default role'], [4, 4]);
  assert.deepEqual(values(writing.usage)['First passes'], [2, 2]);
  assert.deepEqual(values(writing.usage)['Known spend'], [0.5, 0.625]);
  assert.deepEqual(values(breakdown(data, 'all', '2', 'guided').guided)['Default role'], [8, 5]);
});

test('the held-out guide audit lists controls independently from task classes', () => {
  const tally = {
    controls: { requests: 40, correctGuide: 0, unchanged: 39, wrong: 1 },
    writing: { requests: 10, correctGuide: 5, unchanged: 4, wrong: 1 },
    extraction: { requests: 10, correctGuide: 8, unchanged: 2, wrong: 0 },
    classification: { requests: 10, correctGuide: 7, unchanged: 3, wrong: 0 },
    code: { requests: 10, correctGuide: 10, unchanged: 0, wrong: 0 },
  };
  assert.deepEqual(structuredClone(auditRows({ tally })), [
    ['Code fixes', [10, 10, 0, 0]], ['Extraction', [10, 8, 2, 0]], ['Classification', [10, 7, 3, 0]],
    ['Writing', [10, 5, 4, 1]], ['Controls', [40, 0, 39, 1]],
  ]);
});

test('matched guide groups include baseline equivalents and keep unknown spend undefined', () => {
  const data = mixedTasks();
  for (const group of Object.values(data)) {
    Object.assign(group.baseline, {
      selected: { first: 1, attempts: 2, tokens: 54, spend: 1 },
      fallback: { first: 1, attempts: 2, tokens: 42, spend: 2 },
    });
    Object.assign(group.optimized, {
      selected: { first: 2, attempts: 2, tokens: 50, spend: 1 },
      fallback: { first: 1, attempts: 2, tokens: 40, spend: 2 },
    });
  }
  data.code.optimized.fallback.unknown = 1;
  data.code.baseline.selected.first = 0;
  assert.deepEqual(values(breakdown(data, 'all', 'all', 'guided').pairs), {
    'Selected passes': ['1/4', '4/4'], 'Selected tokens': [108, 100], 'Selected cost/pass': [2, 0.5],
    'Fallback passes': ['2/4', '2/4'], 'Fallback tokens': [84, null], 'Fallback cost/pass': [2, null],
  });
  assert.deepEqual(values(breakdown(data, 'code', 'all', 'guided').pairs)['Selected cost/pass'], [null, 0.5]);
  assert.deepEqual(values(breakdown(data, 'writing', 'all', 'guided').pairs)['Fallback cost/pass'], [2, 2]);
  assert.equal(breakdown(data, 'code', 'all', 'desk').pairs.length, 0);
});

test('the guide audit veto stays visible with perfect project scores or missing charges', () => {
  const veto = { eligible: false };
  assert.match(guidedDecision(veto, reports, 2), /blocks rollout for both clients.*2 of 2 workloads/);
  assert.match(guidedDecision(veto, mixedTasks(), 0), /blocks rollout for both clients.*inconclusive/);
  assert.match(guidedDecision({ eligible: true }, reports, 0), /audit passed.*0 of 2 workloads.*Keep the standard role/);
});
