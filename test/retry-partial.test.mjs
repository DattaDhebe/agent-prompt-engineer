import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '../eval/run.mjs';
import { blind } from '../eval/agent/report.mjs';
import { reviewPanel } from '../eval/agent/prefix/report.mjs';
import { expectedHeader } from '../eval/agent/prefix/run.mjs';
import { protocol } from '../eval/agent/retry/run.mjs';
import { parsePartial, recordPartial, validatePartial } from '../eval/agent/retry/partial.mjs';

const study = await protocol();
const block = study.blocks.find(b => b.agent === 'codex' && b.arm === 'baseline' && b.repeat === 3);
const item = id => study.items.find(t => t.id === id);
const reply = 'synthetic private reply';
const pass = 'synthetic private writing pass';

// Only the interruption boundary is fixed. This synthetic history has four
// classification passes, no repair or extraction passes and three writing passes.
function fixture() {
  const { toolsHash, developerParts } = study.tools.codex;
  const makeRow = (id, attempt, answer) => ({
    id, attempt, answer, runtime: { ...study.models.small }, status: 'verified',
    call: { tools: toolsHash, developerParts, topic: null, guide: study.guide, compact: false },
    input: 5000, output: 20, cacheRead: attempt ? 200 : 0, cacheWrite: 0, extraCost: 0,
  });
  const warmup = makeRow('warmup', 0, reply);
  const labels = [1, 1, 2, 2, 3];
  const writing = [1, 2, 3, 4, 4];
  const trials = block.schedule.slice(0, 20).flatMap(({ id }, i) => {
    const { workload, expected } = item(id);
    let answers = Array(i === 19 ? 2 : 3).fill(reply);
    if (workload === 'classification') {
      answers = answers.slice(0, labels.shift());
      if (answers.length < 3) answers[answers.length - 1] = expected;
    }
    if (workload === 'writing') answers.fill(pass, writing.shift() - 1);
    return answers.map((answer, j) => makeRow(id, j + 1, answer));
  });
  return { header: expectedHeader(study, block), warmup, trials };
}

const log = ({ header, warmup, trials }) => [header, warmup, ...trials].map(t => JSON.stringify(t)).join('\n') + '\n';

function panel(run) {
  const original = blind(study.items, [run]);
  return reviewPanel(original, [0, 1, 2].map(i => original.map(row => ({
    ...row, checks: (row.answer === pass ? ['0111', '1011', '1101'] : ['1111', '1110', '1110'])[i],
  }))));
}

test('partial audit preserves private rows, charges every measured call and keeps later spend unknown', async () => {
  const raw = fixture();
  const run = await parsePartial(study, log(raw));
  assert.deepEqual(run, { warmup: raw.warmup, trials: raw.trials });
  const reviews = panel(run);
  const data = await recordPartial(study, run, reviews);
  validatePartial(study, JSON.parse(JSON.stringify(data)));
  assert.deepEqual(data.interrupted, { agent: 'codex', arm: 'baseline', repeat: 3, position: 20,
    scheduled: 24, attempt: 2, workload: 'extraction', subsequentCharge: null });
  assert.deepEqual(data.warmup, { input: 5000, output: 20, cacheRead: 0, cacheWrite: 0,
    extraCost: 0, observed: 5080 / 1e6, cold: 5080 / 1e6 });
  assert.deepEqual(data.workloads.map(t => [t.workload, t.started, t.finished, t.first, t.passed, t.calls]), [
    ['code', 5, 5, 0, 0, 15], ['extraction', 5, 4, 0, 0, 14],
    ['classification', 5, 5, 2, 4, 9], ['writing', 5, 5, 1, 3, 15],
  ]);
  for (const { input, output, cacheRead, calls, observed, cold } of data.workloads) {
    assert.deepEqual([input, output, cacheRead], [5000 * calls, 20 * calls, 200 * calls]);
    assert.equal(observed, 5100 * calls / 1e6);
    assert.equal(cold, 5280 * calls / 1e6);
  }
  const json = JSON.stringify(data);
  for (const value of [reply, pass, sha256(reply), reviews[0].key, reviews[0].request,
    run.trials[0].id, study.planSha256, 'review', 'total']) assert.ok(!json.includes(value));
});

test('only the measured prefix of the original standard-role block can be read', async () => {
  for (const change of [
    ({ header }) => { header.planSha256 = 'wrong'; }, ({ header }) => { header.repeat = 1; },
    ({ header }) => { header.version = 'wrong'; }, ({ warmup }) => { warmup.cacheRead = 1; },
    ({ warmup }) => { warmup.id = 'other'; }, ({ warmup }) => { warmup.status = 'metered-exit'; },
    (_, row) => { row.runtime.digest = 'wrong'; }, (_, row) => { row.call.compact = true; },
    (_, row) => { row.call.topic = 'retry'; }, (_, row) => { row.call.tools = 'wrong'; },
    (_, row) => { row.call.developerParts++; }, (_, row) => { row.call.guide = 'wrong'; },
    (_, row) => { row.call.request = reply; }, (_, row) => { row.extra = true; },
    (_, row) => { row.attempt++; }, (_, row) => { row.status = 'metered-exit'; },
    (_, row) => { row.status = 'unknown-exit'; }, (_, row) => { row.output = 0; },
    (_, row) => { row.input = 3000; }, (_, row) => { row.answer = null; },
    ({ trials }) => { [trials[1], trials[2]] = [trials[2], trials[1]]; },
    ({ trials }) => trials.pop(), ({ trials }) => trials.push({ complete: study.planSha256 }),
    ({ trials }) => { trials[0].answer = reply; }, // early stop on a failed classification
    ({ trials }) => { trials.at(-1).answer = JSON.stringify(item(trials.at(-1).id).expected); },
    ({ trials }) => { trials.at(-2).answer = JSON.stringify(item(trials.at(-2).id).expected); },
    ({ trials }) => {
      trials.find(t => t.id === 'retry-code-01').answer =
        'function solve({left,top,width,height,x,y}) {return x>=left && x<left+width && y>=top && y<top+height}';
    },
  ]) {
    const raw = fixture();
    change(raw, raw.trials[1]);
    await assert.rejects(parsePartial(study, log(raw)), Error, String(change));
  }
  await assert.rejects(parsePartial(study, log(fixture()) + reply), { message: 'Malformed partial log.' });
});

test('recording checks the private history again and requires blinded writing grades', async () => {
  const run = await parsePartial(study, log(fixture()));
  const reviews = panel(run);
  await assert.rejects(recordPartial(study, run));
  await assert.rejects(recordPartial(study, run, reviews.slice(1)), { message: 'Missing or duplicate partial writing review.' });
  await assert.rejects(recordPartial(study, run, [...reviews, reviews[0]]));
  const forged = structuredClone(reviews);
  forged[0].checks = '0000';
  await assert.rejects(recordPartial(study, run, forged), /panel/);
  run.trials.at(-1).attempt = 3;
  await assert.rejects(recordPartial(study, run, reviews));
});

test('partial publication rejects private fields, invalid counts, prices and impossible usage', async () => {
  const run = await parsePartial(study, log(fixture()));
  const data = await recordPartial(study, run, panel(run));
  assert.throws(() => validatePartial({ ...study, planSha256: 'different plan' }, data), /original/);
  for (const change of [
    d => { d.total = 0; }, d => { d.interrupted.subsequentCharge = 0; },
    d => { d.interrupted.position--; }, d => { d.interrupted.attempt++; },
    d => { d.interrupted.id = 'private'; }, d => { d.warmup.answer = reply; },
    d => { d.warmup.observed++; }, d => { d.warmup.cacheRead++; }, d => d.workloads.reverse(),
    d => d.workloads.pop(), d => { d.workloads.reviews = []; }, (_, t) => { t.review = 0; },
    (_, t) => { t.hash = sha256(reply); },
    (_, t) => { t.started--; }, (_, t) => { t.finished++; }, (_, t) => { t.first = 1; },
    (_, t) => { t.passed = 5; }, (_, t) => { t.passed = 1.5; }, (_, t) => { t.calls--; },
    (_, t) => { t.cacheWrite = 1; }, (_, t) => { t.extraCost = 1; }, (_, t) => { t.input = -1; },
    (_, t) => { t.input = 4096; }, (_, t) => { t.output = 13; }, (_, t) => { t.output = 12288 * 14; },
    (_, t) => { delete t.output; }, (_, t) => { t.cacheRead = 0.5; }, (_, t) => { t.cold = null; },
    (_, t) => { t.observed++; }, (d, t) => { d.workloads[3].calls--; t.calls++; },
    d => { d.workloads[2].passed--; }, d => { d.workloads[2].calls++; },
  ]) {
    const copy = structuredClone(data);
    change(copy, copy.workloads[1]);
    assert.throws(() => validatePartial(study, copy), Error, String(change));
  }
});
