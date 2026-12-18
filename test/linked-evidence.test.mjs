import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnose, published } from '../eval/agent/linked/evidence.mjs';
import { protocol, source } from '../eval/agent/linked/run.mjs';
import { verify } from '../eval/agent/named/report.mjs';

const pairs = {
  combined: ['baseline', 'optimized'],
  role: ['baseline', 'short'],
  attachment: ['short', 'optimized'],
};
const clients = ['codex', 'claude'];
const repeats = [1, 2, 3];
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
const close = (actual, expected) => {
  if (expected === null) assert.equal(actual, null);
  else assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10,
    'Expected ' + expected + ', received ' + actual);
};

function auditSchedule({ items, blocks, plan, planSha256 }, evidence) {
  const projects = new Map(items.map(t => [t.id, t]));
  assert.equal(projects.size, 16);
  assert.equal(new Set(plan.workloads).size, 4);
  assert.equal(plan.repeats, 3);
  assert.equal(blocks.length, 18);
  assert.equal(evidence.length, 18);
  assert.equal(evidence.flatMap(b => b.trials).length, 288);
  for (const agent of clients) {
    for (const repeat of repeats) {
      const matched = evidence.filter(b => b.agent === agent && b.repeat === repeat);
      assert.deepEqual(matched.map(b => b.arm).sort(), ['baseline', 'optimized', 'short']);
    }
  }
  for (const [i, { trials, ...header }] of evidence.entries()) {
    const { agent, arm, repeat, schedule } = blocks[i];
    assert.deepEqual(header, { agent, arm, repeat, planSha256, version: plan.agents[agent],
      modelDigest: plan.runtime.digest, toolsHash: plan.toolHashes[agent] });
    assert.deepEqual(trials.map(t => t.id), schedule.map(t => t.id));
    assert.deepEqual(new Set(trials.map(t => t.id)), new Set(projects.keys()));
    for (const t of trials) {
      const item = projects.get(t.id);
      if (t.status === 'unmetered') {
        assert.ok(!Object.hasOwn(t, 'reference'));
        continue;
      }
      // Neither the path nor any source text belongs in the public record.
      const path = arm === 'optimized' ? item.attachment : null;
      assert.deepEqual(t.reference, path === null ? null : {
        correct: path === item.source, bytes: Buffer.byteLength(item.files[path]),
      });
    }
  }
}

function auditCharges(total, trials, rates, uses) {
  const calls = trials.flatMap(t => t.calls);
  const initial = trials.map(t => t.calls[0]);
  assert.equal(total.calls, calls.length);
  assert.equal(total.initialInput, initial.every(Boolean) ?
    sum(initial, 'input') + sum(initial, 'cacheRead') + sum(initial, 'cacheWrite') : null);
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost']) {
    assert.equal(total[key], sum(calls, key));
  }
  // A source already in the first prompt costs input tokens, never a second tool charge.
  const spend = calls.reduce((n, c) => n + c.extraCost + (c.input * rates.input + c.output * rates.output +
    c.cacheRead * rates.cacheRead + c.cacheWrite * rates.cacheWrite) / 1e6, 0);
  const unknown = trials.filter(t => t.status === 'unmetered').length;
  const unit = unknown || !total.success ? null : spend / total.success;
  assert.equal(total.unknownCalls, unknown);
  assert.equal(Boolean(total.variableCostIsMinimum), unknown > 0);
  assert.equal(total.setup, 0);
  close(total.variableCost, spend);
  close(total.projectedCost, unknown ? null : spend * uses / trials.length);
  close(total.costPerSuccess, unit);
  return unit;
}

function auditArm(total, trials, items, rates, uses) {
  const known = trials.filter(t => t.status !== 'unmetered');
  const inline = t => !!items.get(t.id).inline;
  const code = t => items.get(t.id).workload === 'code';
  const read = t => t.tools.some(a => a.ok && a.bytes > 0 && ['search', 'read_file'].includes(a.tool));
  const edited = t => t.tools.some(a => a.ok && a.bytes > 0 && a.tool === 'write_file');
  const delivered = known.filter(t => t.reference !== null);
  const only = delivered.filter(t => t.reference.correct && !read(t));
  assert.equal(total.attached, delivered.length);
  assert.equal(total.wrongSource, delivered.filter(t => !t.reference.correct).length);
  assert.equal(total.sourceBytes, sum(delivered.map(t => t.reference), 'bytes'));
  assert.equal(total.attachmentOnly, only.length);
  assert.equal(total.modelReads, known.filter(read).length);
  assert.equal(total.noLookup, known.filter(t => !code(t) && !inline(t) && !read(t) && !t.reference?.correct).length);
  assert.equal(total.edited, known.filter(edited).length);
  assert.equal(total.checked, known.filter(t => t.tools.some(a => a.tool === 'check')).length);
  const tools = known.flatMap(t => t.tools);
  assert.equal(total.tools, tools.length);
  assert.equal(total.toolFailures, tools.filter(a => !a.ok).length);
  assert.equal(total.bytes, sum(tools, 'bytes'));
  for (const name of ['list_files', 'search', 'read_file', 'write_file', 'check', 'invalid']) {
    assert.equal(total.toolCounts[name], tools.filter(a => a.tool === name).length);
  }
  for (const status of ['complete', 'limit', 'exit', 'unmetered']) {
    assert.equal(total.statuses[status], trials.filter(t => t.status === status).length);
  }
  for (const t of known) {
    const supplied = code(t) ? edited(t) : inline(t) || read(t) || !!t.reference?.correct;
    assert.equal(t.pass, t.status === 'complete' && t.grade && supplied);
  }
  const passed = known.filter(t => t.pass);
  assert.equal(total.attempts, trials.length);
  assert.equal(total.first, passed.length);
  assert.equal(total.success, passed.length);
  assert.equal(total.firstAccuracy, passed.length / trials.length);
  assert.equal(total.eventualAccuracy, total.firstAccuracy);
  assert.equal(total.inline, trials.filter(inline).length);
  assert.equal(total.fileTasks, trials.length - total.inline);
  assert.equal(total.inlinePassed, passed.filter(inline).length);
  assert.equal(total.filePassed, passed.length - total.inlinePassed);
  return auditCharges(total, trials, rates, uses);
}

function auditGroup(group, blocks, arms, items, rates, uses) {
  assert.deepEqual(group.byRepeat.map(t => t.repeat), repeats);
  assert.deepEqual(group.rates, rates);
  const wrong = blocks.some(b => b.trials.some(t => t.reference?.correct === false));
  let all = true;
  for (const row of [...group.byRepeat, group]) {
    const selected = blocks.filter(b => row === group || b.repeat === row.repeat);
    const [before, after] = arms.map((arm, i) => {
      const trials = selected.filter(b => b.arm === arm).flatMap(b => b.trials.filter(t => items.has(t.id)));
      assert.equal(trials.length, row === group ? 12 : 4);
      return auditArm(i ? row.optimized : row.baseline, trials, items, rates, uses);
    });
    const savings = before && after !== null ? 1 - after / before : null;
    close(row.savings, savings);
    for (const key of ['inline', 'file']) {
      const field = key + 'Passed';
      assert.equal(row.losses[key], Math.max(0, row.baseline[field] - row.optimized[field]));
    }
    const interrupted = selected.some(b => b.trials.some(t => t.status === 'unmetered'));
    if (interrupted || savings === null) assert.equal(row.inconclusive, true);
    const passes = !wrong && !interrupted && savings !== null && savings >= 0.3 - 8 * Number.EPSILON &&
      !row.losses.inline && !row.losses.file;
    assert.equal(row.meetsTarget, passes && (row !== group || all));
    all &&= passes;
  }
  if (all) assert.equal(group.inconclusive, false);
  return all;
}

test('linked study reproduces every paired view from the same 288 public attempts', async () => {
  const study = await protocol();
  const { plan, selection } = study;
  const data = JSON.parse(await source('evidence.json'));
  auditSchedule(study, data.blocks);
  const verified = verify(study, data);
  const reports = await published();
  assert.deepEqual(Object.keys(reports).sort(), Object.keys(pairs).sort());
  const { requested, controls, correct, missed, wrong, unwanted } = selection.tally;
  assert.equal(requested, 32);
  assert.equal(controls, 48);
  assert.ok(Object.values(selection.tally).every(n => Number.isSafeInteger(n) && n >= 0));
  assert.ok(unwanted <= controls);
  assert.equal(correct + missed + wrong, requested);
  assert.equal(selection.eligible, correct > 0 && wrong === 0 && unwanted === 0);
  for (const [name, arms] of Object.entries(pairs)) {
    const { results, qualifies } = reports[name];
    assert.deepEqual(reports[name].selection, name === 'role' ? undefined : selection);
    for (const agent of clients) {
      const blocks = data.blocks.filter(b => b.agent === agent && arms.includes(b.arm));
      let eligible = true;
      for (const price of ['observed', 'cold']) {
        const rates = { ...plan.rates };
        if (price === 'cold') rates.cacheRead = rates.cacheWrite = rates.input;
        for (const topic of plan.workloads) {
          const items = new Map(study.items.filter(t => t.workload === topic).map(t => [t.id, t]));
          const group = results[price][agent][topic];
          if (!auditGroup(group, blocks, arms, items, rates, plan.uses)) eligible = false;
        }
      }
      assert.equal(verified[name].qualifies[agent], eligible);
      assert.equal(qualifies[agent], eligible && (name === 'role' || selection.eligible));
    }
  }
});

test('linked verification rejects altered identities, charges, references, results and private fields', async () => {
  const study = await protocol();
  const data = JSON.parse(await source('evidence.json'));
  const reject = change => {
    const copy = structuredClone(data);
    change(copy);
    assert.throws(() => verify(study, copy));
  };
  reject(d => { d.blocks[0].planSha256 = 'changed'; });
  reject(d => { d.blocks.pop(); });
  reject(d => { d.blocks[0].trials.reverse(); });
  reject(d => { d.blocks[0].trials[0].answer = 'private'; });
  reject(d => { d.blocks.find(b => b.arm === 'baseline').trials[0].reference = { correct: true, bytes: 1 }; });
  reject(d => { d.reviews.push(['1111', '1111', '1111']); });
  const trials = d => d.blocks.flatMap(b => b.trials);
  const attached = d => trials(d).find(t => t.reference);
  if (attached(data)) {
    reject(d => { attached(d).reference.path = 'private.md'; });
    reject(d => { attached(d).reference.bytes++; });
    reject(d => { attached(d).reference.correct = !attached(d).reference.correct; });
    reject(d => { attached(d).reference = null; });
  }
  const known = d => trials(d).find(t => t.status !== 'unmetered');
  reject(d => { d.blocks[0].trials[0].calls[0] = { input: -1, cacheRead: 0, cacheWrite: 0, output: 1, extraCost: 0 }; });
  if (known(data)) {
    reject(d => { known(d).pass = !known(d).pass; });
  }
});

test('private diagnosis separates syntax, shape, values and delivery without changing grades', () => {
  const item = { id: 'x', workload: 'extraction', attachment: 'x.csv', expected: { name: 'a', n: 1 } };
  const replies = ['bad', '[1]', '{"name":"b","n":1}', '{"name":"a","n":"1"}', '{"n":1,"name":"a"}'];
  const trials = replies.map(answer => ({ id: 'x', status: 'complete', answer }));
  trials.push({ id: 'x', status: 'unmetered' }, { id: 'other', status: 'complete', answer: 'private' });
  const before = structuredClone(trials);
  assert.deepEqual(diagnose({ items: [item] }, [{ trials }]), {
    attempts: 6, interrupted: 1, invalidJson: 1, otherShape: 2, wrongValues: 1, exact: 1,
  });
  assert.deepEqual(trials, before);
});
