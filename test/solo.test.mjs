import assert from 'node:assert/strict';
import test from 'node:test';
import { readText, sha256 } from '../eval/run.mjs';
import { runInNewContext } from 'node:vm';
import { repairScreen } from '../profiles/repair-screen.mjs';
import { browserRoles } from '../scripts/export-agent-results.mjs';
import { published, verifyInterruption } from '../eval/agent/solo/interruption.mjs';
import { screen } from '../eval/agent/solo/screen.mjs';
import { protocol } from '../eval/agent/solo/run.mjs';
import { verify } from '../eval/agent/brief/report.mjs';
import { selected } from '../eval/agent/brief/run.mjs';
import { standaloneTopic } from '../profiles/standalone.mjs';

const study = await protocol();
const data = JSON.parse(await readText(new URL('../eval/agent/solo/interrupted.json', import.meta.url)));
const { results, intent } = await published();
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12);

test('the coding follow-up is limited to fresh Codex sessions and independent function repairs', () => {
  const { items, blocks } = study;
  assert.equal(items.length, 12);
  assert.equal(items.flatMap(t => t.tests).length, 113);
  assert.equal(blocks.length, 6);
  assert.deepEqual(blocks.map(b => b.arm), ['baseline', 'optimized', 'optimized', 'baseline', 'baseline', 'optimized']);
  assert.equal(new Set(blocks.map(b => b.schedule[1].id)).size, 3);
  for (const [i, b] of blocks.entries()) {
    assert.equal(b.agent, 'codex');
    assert.equal(b.repeat, Math.floor(i / 2) + 1);
    assert.equal(b.schedule.length, 13);
    assert.deepEqual(b.schedule, blocks[i - i % 2].schedule);
    assert.deepEqual(new Set(b.schedule.slice(1).map(t => t.id)), new Set(items.map(t => t.id)));
    assert.equal(selected(b, 0), null);
    assert.equal(b.schedule.filter((_, n) => selected(b, n) === 'code').length, b.arm === 'optimized' ? 4 : 0);
  }
});

test('the language test stops deployment independently of the cost result', async () => {
  assert.deepEqual(intent.code, { eligible: 15, recognized: 10, other: 30, falseSelections: 2, selected: 4, wrong: 0 });
  const panel = JSON.parse(await readText(new URL('fixtures/solo-intent.json', import.meta.url)));
  const mistakes = panel.filter(t => !t.eligible && standaloneTopic(t.request) === 'code').map(t => t.request);
  assert.equal(mistakes.length, 2);
  assert.ok(mistakes.some(t => t.includes('both JavaScript functions')));
  assert.ok(mistakes.some(t => t.includes('error log')));
  assert.ok(mistakes.every(t => repairScreen(t) === null));
});

test('the interrupted comparison charges every measured task and never estimates the unmetered setup', async () => {
  const { completed, planned, interrupted } = await published();
  assert.equal(completed, 12);
  assert.equal(planned, 72);
  assert.equal(interrupted.stage, 'warmup');
  assert.equal(interrupted.usage, null);
  assert.throws(() => verify(study, { blocks: [data.baseline], reviews: [] }));
  for (const [mode, rate] of [['observed', 0.1], ['cold', 1]]) {
    const report = results[mode].codex.code;
    assert.equal(report.meetsTarget, false);
    assert.equal(report.inconclusive, true);
    assert.equal(report.savings, null);
    assert.equal(report.optimized, null);
    assert.equal(report.byRepeat.length, 1);
    assert.ok(report.reasons.includes('Role selection failed a check.'));
    const cost = row => (row.input + row.cacheRead * rate + 4 * row.output) / 1e6;
    const rows = data.baseline.trials;
    const variable = rows.reduce((n, t) => n + cost(t), 0);
    const setup = cost(data.baseline.setup);
    const r = report.baseline;
    assert.equal(r.attempts, 12);
    assert.equal(r.first, 2);
    assert.equal(r.success, 2);
    assert.equal(r.input + r.cacheRead + r.output, 65378);
    assert.deepEqual(rows.filter(t => t.success).map(t => t.id), ['solo-04', 'solo-05']);
    close(r.setup, setup);
    close(r.variableCost, variable);
    close(r.costPerSuccess, (variable + setup * rows.length / 200) / r.success);
  }
});

test('reject private fields, invented usage, mixed blocks and missing baseline attempts', () => {
  for (const change of [
    d => { d.prompt = 'private'; },
    d => { d.interrupted.answer = 'private'; },
    d => { d.interrupted.usage = 0; },
    d => { d.interrupted.stage = 'solo-01'; },
    d => { d.interrupted.repeat = 2; },
    d => d.baseline.trials.pop(),
    d => d.baseline.trials.reverse(),
    d => { d.baseline.trials[0].topic = 'code'; },
    d => { d.baseline.trials[1].answer = 'private'; },
    d => { d.baseline.setup.cacheRead = 1; },
    d => { d.baseline.trials[1].changed = true; },
    d => { d.baseline.trials[0].input = -1; },
  ]) {
    const altered = structuredClone(data);
    change(altered);
    assert.throws(() => verifyInterruption(study, altered));
  }
});

test('the new rule can only abstain, with identical decisions in the browser and offline screen', async () => {
  const demo = runInNewContext(await browserRoles() + '\nbriefRules');
  const probes = async name => JSON.parse(await readText(new URL('fixtures/' + name + '.json', import.meta.url)));
  const prior = [...study.items, ...await probes('solo-intent'), ...await probes('standalone-intent'),
    ...await probes('brief-intent')];
  const fresh = await probes('repair-screen');
  const seen = new Set(prior.map(t => t.request));
  assert.ok(fresh.every(t => !seen.has(t.request)));
  for (const { request } of [...prior, ...fresh]) {
    const pick = repairScreen(request);
    assert.equal(demo.repairScreen(request), pick);
    if (pick !== null) {
      assert.equal(pick, 'code');
      assert.equal(standaloneTopic(request), 'code');
    }
  }
  assert.equal(sha256(await readText(new URL('fixtures/repair-screen.json', import.meta.url))),
    'aac686c72b350636db3afb142e8d84fa7514cd6558153fd178f3a715fd27ab79');
  assert.deepEqual(await screen(), {
    eligible: 16, other: 32, original: { hits: 10, falseSelections: 10 },
    candidate: { hits: 1, falseSelections: 2 }, advance: false,
  });
});
