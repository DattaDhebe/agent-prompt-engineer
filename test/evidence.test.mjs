import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, matches, parseCases, readText, sha256, sum } from '../eval/run.mjs';
import { evaluate, parseTask, skillPath } from '../optimize.mjs';
import { workload } from '../eval/log-workload.mjs';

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
