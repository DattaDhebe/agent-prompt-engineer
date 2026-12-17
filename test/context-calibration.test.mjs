import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { privateStudy } from '../calibrate.mjs';
import { evaluate } from '../eval/agent/context/report.mjs';
import { allowed, identity, project, projectGuide } from '../profiles/verified.mjs';

const guide = [
  'Preserve units.',
  '## Optional reference (classification)', 'Use parity labels.', '## End optional reference',
  '## Optional reference (extraction)', 'Keep numeric counts.', '## End optional reference',
].join('\n');
const labels = [1, 2, 3].map(n => ({
  id: 'label-' + n, workload: 'classification', request: 'Classify the parity of ' + n,
  expected: n % 2 ? 'odd' : 'even',
}));
const counts = [1, 2, 3].map(n => ({
  id: 'count-' + n, workload: 'extraction', request: 'Extract the count as JSON from ' + n + ' jars.',
  expected: { count: n },
}));
const both = [...labels, ...counts];

test('private plan binds the agent, guide, cases, answers and projected uses', async () => {
  const frozen = await privateStudy('codex', guide, labels, 75);
  assert.deepEqual(Object.keys(frozen.plan.agents), ['codex']);
  assert.deepEqual(frozen.plan.workloads, ['classification']);
  assert.equal(frozen.schedule.length, 2 * (1 + 3 * 3));
  assert.deepEqual(frozen.schedule.filter(t => !t.repeat).map(t => t.arm).sort(), ['baseline', 'optimized']);
  assert.deepEqual(await privateStudy('codex', guide, labels, 75), frozen);
  for (const args of [
    ['claude', guide, labels, 75], ['codex', guide + '\n', labels, 75], ['codex', guide, labels, 76],
    ['codex', guide, counts, 75], ['codex', guide, [{ ...labels[0], expected: 'other' }, ...labels.slice(1)], 75],
  ]) assert.notEqual((await privateStudy(...args)).planSha256, frozen.planSha256);
});

test('reject invalid plans and duplicate, incomplete or ungradable cases', async () => {
  for (const uses of [0, -1, 1.5, '3', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(privateStudy('codex', guide, labels, uses), /reuse/);
  }
  await assert.rejects(privateStudy('unknown', guide, labels, 75), /agent/);
  const duplicateId = [{ ...labels[0], id: labels[1].id }, ...labels.slice(1)];
  for (const items of [[], labels.slice(1), [...labels, counts[0]], duplicateId]) {
    await assert.rejects(privateStudy('codex', guide, items, 75), /cases|schedule/);
  }
  for (const edit of [
    { id: 'warmup' }, { id: '../case' }, { request: ' ' },
    { request: ' ' + labels[1].request + '\n' }, { request: 'x'.repeat(16001) },
    { expected: ' ' }, { workload: 'unknown' }, { workload: 'extraction', expected: [] },
    { workload: 'writing', rubric: ['a', 'b', 'c', ''] }, { workload: 'code', tests: [{ input: 1 }] },
  ]) {
    const items = [{ ...labels[0], ...edit }, ...labels.slice(1)];
    await assert.rejects(privateStudy('codex', guide, items, 75), /calibration case/);
  }
});

test('enable only known topics for the same cold project, guide, agent, version, runtime and source', async () => {
  const current = await identity('project', 'codex', guide, 'v1', { model: 'synthetic', digest: 'a' });
  const policy = { identity: structuredClone(current), topics: ['classification'] };
  assert.deepEqual(allowed(policy, current, true), policy.topics);
  assert.deepEqual(allowed(policy, current, false), []);
  for (const topics of [null, 'classification', ['classification', 'unknown']]) {
    assert.deepEqual(allowed({ ...policy, topics }, current, true), []);
  }
  for (const change of [
    { id: 'another' }, { agent: 'claude' }, { guide: 'changed' }, { version: 'v2' },
    { runtime: { ...current.runtime, digest: 'b' } }, { source: 'changed' },
  ]) assert.deepEqual(allowed(policy, { ...current, ...change }, true), []);
});

test('project evidence is separate per root and agent and refuses additional instructions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ape-calibration-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const write = (file, text) => writeFile(join(root, file), text);
  const first = await project('codex', root);
  assert.notEqual((await project('claude', root)).id, first.id);
  await mkdir(join(root, 'other'));
  assert.notEqual((await project('codex', join(root, 'other'))).id, first.id);
  await assert.rejects(project('unknown', root), /codex or claude/);
  await assert.rejects(projectGuide('codex', root), /regular/);
  for (const text of ['  ', 'x'.repeat(32769)]) {
    await write('AGENTS.md', text);
    await assert.rejects(projectGuide('codex', root), /nonempty/);
  }
  await write('AGENTS.md', guide);
  await write('CLAUDE.md', '@AGENTS.md\n');
  for (const agent of ['codex', 'claude']) assert.equal(await projectGuide(agent, root), guide);
  await write('AGENTS.override.md', 'More rules');
  await assert.rejects(projectGuide('codex', root), /Additional/);
  await write('CLAUDE.md', '@AGENTS.md\nMore rules');
  await assert.rejects(projectGuide('claude', root), /import/);
  await write('CLAUDE.md', '@AGENTS.md');
  await write('AGENTS.md', guide + '\n@other.md');
  await assert.rejects(projectGuide('claude', root), /import/);
  await write('AGENTS.md', guide);
  await mkdir(join(root, '.claude', 'rules'), { recursive: true });
  await assert.rejects(projectGuide('claude', root), /Additional/);
});

// At the plan's rates, each baseline trial costs 1000 millionths and each
// optimized one costs 500. The two warmups cost 900 and 600 respectively.
async function paired(uses, items = labels) {
  const frozen = await privateStudy('codex', guide, items, uses);
  const usage = input => ({ input, output: 10, cacheRead: 0, cacheWrite: 0, extraCost: 0 });
  const arms = {};
  for (const arm of ['baseline', 'optimized']) {
    const full = arm === 'baseline';
    const trials = frozen.schedule.filter(t => t.arm === arm && t.repeat).map(({ id, repeat }) => ({
      id, repeat, route: full ? null : items.find(t => t.id === id).workload,
      first: true, success: true, ...usage(full ? 960 : 460),
    }));
    arms[arm] = { setup: usage(full ? 860 : 560), trials };
  }
  const records = { planSha256: frozen.planSha256, agents: { codex: { toolsHash: 'a'.repeat(64), arms } } };
  const score = (chargeCalibration = true) => evaluate(frozen, records, { chargeCalibration }).codex;
  return { arms, records, score };
}

test('charge all calibration trials and both warmups once, including at the inclusive 30% boundary', async () => {
  const { score } = await paired(75);
  const result = score().classification;
  assert.equal(result.selected, 9);
  for (const row of [result, ...result.byRepeat]) {
    assert.equal(row.baseline.setup, 0);
    assert.equal(row.optimized.setup, 15000 / 1e6);
    assert.equal(row.savings, 0.3);
    assert.equal(row.meetsTarget, true);
  }
  const shorter = await paired(74);
  assert.equal(shorter.score(false).classification.meetsTarget, true);
  assert.equal(shorter.score().classification.meetsTarget, false);
});

test('each workload must recover the full calibration cost, including failed trials in other workloads', async () => {
  const { score, arms } = await paired(200, both);
  for (const arm of Object.values(arms)) {
    for (const row of arm.trials) if (row.id.startsWith('count-')) row.first = row.success = false;
  }
  const { classification, extraction } = score();
  assert.equal(classification.optimized.setup, (18 * 1500 + 1500) / 1e6);
  assert.equal(classification.meetsTarget, true);
  assert.equal(extraction.optimized.setup, classification.optimized.setup);
  assert.equal(extraction.savings, null);
  assert.equal(extraction.meetsTarget, false);
});

test('a loss in one repeat disqualifies an aggregate accuracy tie even with enough savings', async () => {
  const { score, arms } = await paired(200);
  for (const row of arms.optimized.trials) row.input = 260;
  const loss = arms.optimized.trials.find(t => t.repeat === 1);
  const gain = arms.baseline.trials.find(t => t.repeat === 2);
  loss.first = loss.success = false;
  const decline = score().classification;
  assert.ok(decline.savings > 0.3);
  assert.match(decline.reasons.join(' '), /accuracy declined/);
  assert.equal(decline.meetsTarget, false);
  gain.first = gain.success = false;
  const result = score().classification;
  assert.equal(result.baseline.first, result.optimized.first);
  assert.ok(result.byRepeat.every(r => r.savings > 0.3));
  assert.deepEqual(result.byRepeat.map(r => r.meetsTarget), [false, true, true]);
  assert.equal(result.meetsTarget, false);
});

test('a wrong selection disqualifies both workloads, and abstaining throughout cannot qualify', async () => {
  const mixed = [{ ...labels[0], request: 'Extract the price as JSON.' }, ...both.slice(1)];
  const { arms, score } = await paired(200, mixed);
  assert.throws(() => score(), /route/);
  for (const row of arms.optimized.trials) if (row.id === labels[0].id) row.route = 'extraction';
  const result = score();
  assert.equal(result.classification.misrouted, 3);
  assert.equal(result.classification.meetsTarget, false);
  assert.equal(result.extraction.meetsTarget, false);
  const plain = await paired(200, labels.map(t => ({ ...t, request: 'Explain ' + t.id })));
  for (const row of plain.arms.optimized.trials) row.route = null;
  assert.equal(plain.score().classification.meetsTarget, false);
});

test('refuse altered controls, incomplete trials, retries, cache usage and raw text in measurements', async () => {
  const { arms, records, score } = await paired(200);
  const trials = arms.optimized.trials;
  const original = trials[0];
  for (const edit of [
    { request: 'raw request' }, { answer: 'raw answer' }, { route: null }, { first: false },
    { cacheRead: 1 }, { cacheWrite: 1 }, { extraCost: 1 }, { input: 12287 }, { output: 0 },
  ]) {
    trials[0] = { ...original, ...edit };
    assert.throws(() => score());
  }
  trials[0] = original;
  assert.doesNotMatch(JSON.stringify(score()), /Classify the parity|Preserve units|label-1/);
  const last = trials.pop();
  assert.throws(() => score(), /Incomplete/);
  trials.push(last);
  records.agents.codex.toolsHash = '';
  assert.throws(() => score(), /tool/);
  records.planSha256 = '';
  assert.throws(() => score(), /protocol/);
});
