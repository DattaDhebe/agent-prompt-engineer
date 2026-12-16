import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, matches, parseCases, readText, sha256, sum } from '../eval/run.mjs';
import { evaluate, parseTask, skillPath } from '../optimize.mjs';
import { workload } from '../eval/log-workload.mjs';
import { parseReview, review } from '../eval/review.mjs';

const read = name => readText(new URL('../' + name, import.meta.url));
const results = async name => JSON.parse(await read('eval/' + name + '-results.json'));

function checkRows(report, inputs) {
  assert.deepEqual(report.cases.map(c => c.id), inputs.map(c => c.id));
  for (const [i, row] of report.cases.entries()) {
    for (const side of [row.baseline, row.guided]) {
      assert.equal(side.correct, matches(side.response, inputs[i].expected), row.id);
      assert.ok([side.input, side.output].every(n => Number.isSafeInteger(n) && n > 0));
      assert.equal(side.input + side.output, side.total);
    }
  }
  assert.deepEqual(report.totals, compare(sum(report.cases, 'baseline'), sum(report.cases, 'guided')));
}

test('direct report matches instructions, inputs and recorded answers', async () => {
  const report = await results('direct');
  const text = await read('eval/cases.json');
  assert.equal(report.casesSha256, sha256(text));
  assert.equal(report.instructionsSha256, sha256(await read('AGENTS.md')));
  checkRows(report, parseCases(text));
});

test('open-ended comparisons use the request alone or with instructions and count both sides', async () => {
  const report = await results('open-ended');
  const { cases, instructions, instructionsSha256, totals, ...metadata } = report;
  assert.equal(instructionsSha256, sha256(instructions));
  assert.equal(instructions, await read('AGENTS.md'));
  assert.equal(cases.length, 4);
  const messages = [];
  const answers = cases.flatMap(row => [row.baseline, row.guided]);
  const chat = async input => {
    messages.push(input);
    const result = answers.shift();
    assert.equal(result.total, result.input + result.output);
    return result;
  };
  assert.deepEqual(await review({ chat, ...metadata }, cases, instructions), report);
  assert.deepEqual(messages, cases.flatMap(({ request }) => {
    const user = { role: 'user', content: request };
    return [[user], [{ role: 'system', content: instructions }, user]];
  }));
});

test('open-ended input accepts a new case list and rejects incomplete or duplicate cases', () => {
  const row = { id: 'ab', request: 'Write a summary', criteria: ['Covers main point'] };
  assert.deepEqual(parseReview(JSON.stringify([row])), [row]);
  assert.deepEqual(parseReview(JSON.stringify({ cases: [{ ...row, baseline: 'omit' }] })), [row]);
  for (const data of [null, [], [null], [row, row], [{ ...row, criteria: [] }],
    [{ ...row, criteria: [' '] }], [{ ...row, request: ' ' }], [{ ...row, id: 2 }]]) {
    assert.throws(() => parseReview(JSON.stringify(data)));
  }
});

test('held-out requests, instructions, rubric totals and all token counts match the report', async () => {
  const text = await read('eval/transfer-results.json');
  const questions = parseReview(text);
  const report = JSON.parse(text);
  assert.equal(questions.length, 5);
  assert.equal(report.casesSha256, sha256(JSON.stringify(questions, null, 2) + '\n'));
  assert.equal(report.installed, await read('AGENTS.md'));
  for (const [side, criteria, complete, total] of [
    ['baseline', 10, 1, 1042], ['installed', 14, 2, 1118], ['candidate', 13, 1, 1079],
  ]) {
    let passed = 0, tasks = 0, tokens = 0;
    for (const item of report.cases) {
      const r = item[side];
      assert.equal(item.criteria.length, 4);
      assert.match(r.checks, /^[01]{4}$/);
      assert.ok(r.response.trim());
      assert.equal(r.input + r.output, r.total);
      passed += r.checks.split('1').length - 1;
      if (r.checks === '1111') tasks++;
      tokens += r.total;
    }
    assert.deepEqual([passed, tasks, tokens], [criteria, complete, total]);
  }
});

for (const name of ['logs', 'reviews', 'triage', 'triage-revised']) {
  test('recompute archived checks, setup and eligibility for ' + name, async () => {
    const r = await results(name);
    const text = await read('examples/' + name + '.json');
    const task = parseTask(text);
    assert.equal(r.taskSha256, sha256(text));
    assert.equal(r.skillSha256, sha256(await readText(skillPath)));
    assert.equal(r.generation.total, r.generation.input + r.generation.output);
    assert.equal(r.candidate, r.generation.response.trim() + '\n\n' + task.fixed);
    checkRows(r, task.cases);
    for (const [key, value] of Object.entries(evaluate(r.generation, r.cases, r.rates))) {
      assert.deepEqual(r[key], value, key);
    }
  });
}

test('revised triage retains all six original tickets and their expected queues', async () => {
  const original = JSON.parse(await read('examples/triage.json'));
  const revised = JSON.parse(await read('examples/triage-revised.json'));
  assert.equal(original.examples.length, 6);
  const byId = new Map(revised.examples.map(item => [item.id, item]));
  for (const item of original.examples) assert.deepEqual(byId.get(item.id), item, item.id);
  assert.equal((await results('triage')).eligible, false);
  assert.equal((await results('triage-revised')).eligible, true);
});

test('workload report uses the published model, prompts and log generator', async () => {
  const report = await results('replay');
  const logs = await results('logs');
  assert.ok(logs.eligible);
  for (const key of ['model', 'digest', 'ollamaVersion', 'settings', 'taskSha256']) {
    assert.deepEqual(report[key], logs[key], key);
  }
  assert.equal(report.candidateSha256, sha256(logs.candidate));
  assert.equal(report.workloadSha256, sha256(JSON.stringify(workload())));
  checkRows(report, workload());
});
