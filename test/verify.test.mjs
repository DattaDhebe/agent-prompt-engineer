import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatOptimization, parseTask } from '../optimize.mjs';
import { readText } from '../eval/run.mjs';
import { parseHoldout, verify } from '../eval/verify.mjs';

const read = name => readText(new URL('../' + name, import.meta.url));
const taskText = await read('examples/triage-revised.json');
const reportText = await read('eval/triage-revised-results.json');
const holdoutText = await read('examples/triage-holdout.json');
const replayText = await read('eval/triage-holdout-results.json');
const saved = JSON.parse(reportText);
const archived = JSON.parse(replayText);
const base = { taskText, reportText, uses: 200 };
const fresh = { ...base, holdoutText, model: saved.model };
const offline = { ...base, holdoutText, replayText };
const noCalls = () => assert.fail('unexpected model connection');

test('offline replay verifies the recorded answers and counts both rounds of testing once', async () => {
  const report = await verify(offline, noCalls);
  assert.deepEqual(report, archived);
  assert.equal(report.totals.baseline.correct, 8);
  assert.equal(report.totals.guided.correct, 9);
  assert.equal(report.totals.savedTokens, 333);
  assert.equal(report.setup.total, 3716 + 1200 + 867);
  assert.equal(report.tokens.breakEvenUses, 157);
  assert.equal(report.projection.netTokens, 1617);
  const smaller = await verify({ ...offline, uses: 156 }, noCalls);
  assert.equal(smaller.projection.netTokens, -11);
  assert.equal(smaller.eligible, false);
  assert.ok(!formatOptimization(smaller).includes(saved.candidate));
  assert.equal((await verify({ ...offline, uses: 157 }, noCalls)).eligible, true);
});

test('saved prices apply by default and explicit prices override the entire run', async () => {
  const rates = { input: 1, output: 100 };
  const priced = await verify({ ...offline, rates }, noCalls);
  assert.equal(priced.projection.netCost, -0.011154);
  assert.equal(priced.eligible, false);
  const fromFile = { ...offline, replayText: JSON.stringify(priced) };
  assert.deepEqual(await verify(fromFile, noCalls), priced);
  const override = await verify({ ...fromFile, rates: { input: 1, output: 4 } }, noCalls);
  assert.equal(override.cost.breakEvenUses, 167);
  assert.equal(override.projection.netCost, 0.00123);
  assert.equal(override.eligible, true);
  const original = await verify({ ...base, reportText: JSON.stringify({ ...saved, rates }) }, noCalls);
  assert.equal(original.eligible, false);
  assert.deepEqual(original.rates, rates);
});

test('a fresh run sends only the two saved prompts and each new input, with no rewrite', async () => {
  const { prompt, fixed } = parseTask(taskText);
  const inputs = JSON.parse(holdoutText);
  const messages = [];
  const responses = archived.cases.flatMap(row => [row.baseline, row.guided]);
  const result = await verify(fresh, async model => {
    assert.equal(model, saved.model);
    return { ...saved, chat: async turns => {
      messages.push(turns);
      const { response, input, output, total } = responses.shift();
      return { response, input, output, total };
    } };
  });
  assert.deepEqual(result, archived);
  assert.deepEqual(messages, inputs.flatMap(item =>
    [prompt + '\n\n' + fixed, saved.candidate].map(content => [
      { role: 'system', content }, { role: 'user', content: item.input },
    ])));
});

test('failure on a new example rejects a shorter prompt even at high volume', async () => {
  const responses = archived.cases.flatMap(row => [row.baseline, row.guided]);
  responses[1] = { ...responses[1], response: 'wrong' };
  const result = await verify(fresh, async () => ({ ...saved, chat: async () => responses.shift() }));
  assert.ok(result.projection.netTokens > 0);
  assert.equal(result.eligible, false);
  assert.match(result.reasons[0], /renewal-after-cancellation/);
  assert.ok(!formatOptimization(result).includes(saved.candidate));
  assert.deepEqual(await verify({ ...offline, replayText: JSON.stringify(result) }, noCalls), result);
});

test('a rejected development run cannot pass by requesting more work or changing the saved decision', async () => {
  const report = JSON.parse(await read('eval/triage-results.json'));
  const result = await verify({
    ...fresh, uses: 10000, taskText: await read('examples/triage.json'),
    reportText: JSON.stringify({ ...report, eligible: true, reasons: [] }),
  }, noCalls);
  assert.equal(result.holdoutSkipped, true);
  assert.equal(result.eligible, false);
  assert.match(result.reasons[0], /Failed checks/);
});

test('holdout checks reject repeated IDs and normalized inputs within or across samples', () => {
  const prior = [{ id: 'old', request: 'Café now' }];
  const sample = { id: 'new', input: 'one more', expected: 'other' };
  for (const rows of [
    [{ ...sample, id: 'old ' }], [{ ...sample, input: ' Cafe\u0301\nnow' }],
    [sample, { ...sample, id: 'new ', input: 'two' }], [sample, { ...sample, id: 'third', input: 'one   more' }],
  ]) assert.throws(() => parseHoldout(JSON.stringify(rows), prior), /Repeated holdout/);
});

test('invalid evidence fails before connecting to a model', async () => {
  for (const [alter, expected] of [
    [r => { delete r.model; }, /metadata/],
    [r => { r.taskSha256 = 'old'; }, /different task/],
    [r => { r.candidate = r.generation.response; }, /fixed instructions/],
    [r => { r.cases.pop(); }, /one result/],
    [r => { delete r.cases[0].guided.response; }, /Missing response/],
    [r => { r.cases[0].guided.response = 'wrong'; }, /score/],
    [r => { r.generation.total++; }, /token counts/],
    [r => { r.setup.input--; }, /setup/],
    [r => { r.rates = { input: 0, output: 0 }; }, /prices/],
  ]) {
    const changed = structuredClone(saved);
    alter(changed);
    await assert.rejects(verify({ ...fresh, reportText: JSON.stringify(changed) }, noCalls), expected);
  }
});

test('replay rejects stale identity, scores and inconsistent totals', async () => {
  for (const [alter, expected] of [
    [r => { r.reportSha256 = 'stale'; }, /reportSha256/],
    [r => { r.holdoutSha256 = 'stale'; }, /holdoutSha256/],
    [r => { r.cases[0].baseline.correct = false; }, /score/],
    [r => { r.cases[0].savedTokens++; }, /savings/],
    [r => { r.totals.guided.input--; }, /totals/],
    [r => { r.setup.total--; }, /setup/],
    [r => { r.rates = { input: 1 }; }, /prices/],
  ]) {
    const changed = structuredClone(archived);
    alter(changed);
    await assert.rejects(verify({ ...offline, replayText: JSON.stringify(changed) }, noCalls), expected);
  }
});

test('incompatible sources and model settings fail before sending a prompt', async () => {
  for (const opts of [{ ...fresh, replayText }, { ...base, holdoutText }, { ...base, replayText }]) {
    await assert.rejects(verify(opts, noCalls), /exactly one/);
  }
  await assert.rejects(verify({ ...fresh, model: 'other' }, noCalls), /exact model/);
  for (const key of ['model', 'digest', 'settings', 'ollamaVersion']) {
    await assert.rejects(verify(fresh, async () => ({ ...saved, [key]: null, chat: noCalls })), /differs/);
  }
});

test('CLI distinguishes a pass, a rejected budget and invalid options', () => {
  const cli = fileURLToPath(new URL('../eval/verify.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const pass = run('--uses', '108', '--rates', '1,4', '--json');
  assert.equal(pass.status, 0, pass.stderr);
  assert.equal(JSON.parse(pass.stdout).projection.netCost, 0.000001);
  const rejected = run('--uses', '101', '--rates', '1,4');
  assert.equal(rejected.status, 2);
  assert.match(rejected.stdout, /No net cost savings/);
  assert.ok(!rejected.stdout.includes(saved.candidate));
  assert.equal(run('--uses', '100').status, 2);
  assert.equal(run('--uses', '1', '--task', 'missing').status, 1);
  assert.equal(run().status, 1);
});
