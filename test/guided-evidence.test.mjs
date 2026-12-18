import assert from 'node:assert/strict';
import test from 'node:test';
import { published } from '../eval/agent/guided/evidence.mjs';
import { protocol, source } from '../eval/agent/guided/run.mjs';
import { selectGuide } from '../profiles/guide.mjs';

const topics = ['code', 'extraction', 'classification', 'writing'];
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);
const close = (actual, expected) => {
  if (expected === null) assert.equal(actual, null);
  else assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-10,
    'Expected ' + expected + ', received ' + actual);
};

// Recompute the separate intent gate directly from the frozen requests.
// An abstention is a fallback even if the requested task has a known topic.
async function intentGate() {
  const rows = JSON.parse(await source('../../../test/fixtures/guided-intent.json'));
  assert.equal(rows.length, 80);
  assert.equal(new Set(rows.map(t => t.request)).size, 80);
  const tally = {};
  let eligible = true;
  for (const topic of [...topics, null]) {
    const choices = rows.filter(t => t.topic === topic).map(t => selectGuide(t.request));
    const requests = choices.length;
    assert.equal(requests, topic ? 10 : 40);
    const unchanged = choices.filter(choice => choice === null).length;
    const correctGuide = topic ? choices.filter(choice => choice === topic).length : 0;
    const wrong = requests - unchanged - correctGuide;
    tally[topic ?? 'controls'] = { requests, correctGuide, unchanged, wrong };
    if (wrong || (topic && !correctGuide)) eligible = false;
  }
  return { tally, eligible };
}

function auditArm(total, trials, arm, price, items) {
  const known = trials.filter(t => t.status !== 'unmetered');
  const unknown = trials.length - known.length;
  const activated = trials.filter(t => arm === 'optimized' && items.get(t.id).selected !== null);
  const wrong = activated.filter(t => items.get(t.id).selected !== items.get(t.id).workload);
  const inline = t => !!items.get(t.id).inline;
  const code = t => items.get(t.id).workload === 'code';
  const read = t => t.tools.some(a => a.ok && a.bytes && ['read_file', 'search'].includes(a.tool));
  const edited = t => t.tools.some(a => a.tool === 'write_file' && a.ok && a.bytes);
  const passed = t => t.status === 'complete' && t.grade && (code(t) ? edited(t) : inline(t) || read(t));
  for (const t of trials) assert.equal(Boolean(t.pass), passed(t));
  const first = trials.filter(passed).length;
  const inside = trials.filter(t => inline(t) && passed(t)).length;
  assert.equal(total.attempts, trials.length);
  assert.equal(total.first, first);
  assert.equal(total.success, first);
  assert.equal(total.firstAccuracy, first / trials.length);
  assert.equal(total.eventualAccuracy, first / trials.length);
  assert.equal(total.inline, trials.filter(inline).length);
  assert.equal(total.fileTasks, trials.length - total.inline);
  assert.equal(total.inlinePassed, inside);
  assert.equal(total.filePassed, first - inside);
  assert.equal(total.guided, activated.length);
  assert.equal(total.wrong, wrong.length);
  assert.equal(total.guidedPassed, activated.filter(passed).length);
  assert.equal(total.unknownCalls, unknown);
  for (const status of ['complete', 'exit', 'limit', 'unmetered']) {
    assert.equal(total.statuses[status], trials.filter(t => t.status === status).length);
  }
  assert.equal(total.modelReads, known.filter(read).length);
  assert.equal(total.noLookup, known.filter(t => !inline(t) && !code(t) && !read(t)).length);
  assert.equal(total.edited, known.filter(edited).length);
  assert.equal(total.checked, known.filter(t => t.tools.some(a => a.tool === 'check')).length);
  const actions = known.flatMap(t => t.tools);
  assert.equal(total.tools, actions.length);
  assert.equal(total.toolFailures, actions.filter(a => !a.ok).length);
  assert.equal(total.bytes, sum(actions, 'bytes'));
  for (const name of ['list_files', 'search', 'read_file', 'write_file', 'check', 'invalid']) {
    assert.equal(total.toolCounts[name], actions.filter(a => a.tool === name).length);
  }

  // Each recorded call contributes once, even on an aborted attempt.
  const calls = trials.flatMap(t => t.calls);
  for (const key of ['selected', 'fallback']) {
    const subset = trials.filter(t => (items.get(t.id).selected === null) === (key === 'fallback'));
    if (!subset.length) {
      assert.equal(total[key], undefined);
      continue;
    }
    assert.equal(total[key].attempts, subset.length);
    assert.equal(total[key].first, subset.filter(passed).length);
    assert.equal(total[key].unknown, subset.filter(t => t.status === 'unmetered').length);
    const rows = subset.flatMap(t => t.calls);
    const reads = sum(rows, 'cacheRead'), writes = sum(rows, 'cacheWrite');
    assert.equal(total[key].tokens, sum(rows, 'input') + reads + writes + sum(rows, 'output'));
    const cache = price === 'cold' ? reads + writes : reads / 10 + 1.25 * writes;
    close(total[key].spend, (sum(rows, 'input') + cache + 4 * sum(rows, 'output')) / 1e6 + sum(rows, 'extraCost'));
  }
  const starts = trials.map(t => t.calls[0]);
  const initial = starts.every(Boolean)
    ? sum(starts, 'input') + sum(starts, 'cacheRead') + sum(starts, 'cacheWrite') : null;
  assert.equal(total.initialInput, initial);
  assert.equal(total.calls, calls.length);
  for (const key of ['input', 'cacheRead', 'cacheWrite', 'output', 'extraCost']) {
    assert.equal(total[key], sum(calls, key));
  }
  const cost = calls.reduce((n, c) => {
    const cached = price === 'cold' ? c.cacheRead + c.cacheWrite : c.cacheRead * 0.1 + c.cacheWrite * 1.25;
    return n + (c.input + cached + c.output * 4) / 1e6 + c.extraCost;
  }, 0);
  const perSuccess = unknown || first === 0 ? null : cost / first;
  assert.equal(total.setup, 0);
  assert.equal(Boolean(total.variableCostIsMinimum), unknown > 0);
  close(total.variableCost, cost);
  close(total.projectedCost, unknown ? null : 200 * cost / trials.length);
  close(total.costPerSuccess, perSuccess);
  return { perSuccess, first, inline: inside, file: first - inside, guided: activated.length, wrong: wrong.length };
}

function auditGroup(group, blocks, price, items) {
  assert.deepEqual(group.byRepeat.map(row => row.repeat), [1, 2, 3]);
  let all = true;
  for (const row of [...group.byRepeat, group]) {
    const selected = blocks.filter(b => row === group || b.repeat === row.repeat);
    const [before, after] = ['baseline', 'optimized'].map(arm => {
      const trials = selected.filter(b => b.arm === arm).flatMap(b => b.trials.filter(t => items.has(t.id)));
      assert.equal(trials.length, row === group ? 18 : 6);
      for (const id of items.keys()) {
        assert.equal(trials.filter(t => t.id === id).length, row === group ? 3 : 1);
      }
      return auditArm(row[arm], trials, arm, price, items);
    });
    const savings = before.perSuccess && after.perSuccess !== null ? 1 - after.perSuccess / before.perSuccess : null;
    close(row.savings, savings);
    for (const key of ['inline', 'file']) {
      assert.equal(row.losses[key], Math.max(0, before[key] - after[key]));
    }
    // Loss of cache continuity affects every workload in this repeat.
    const interrupted = selected.some(b => b.trials.some(t => t.status === 'unmetered'));
    const incomplete = interrupted || savings === null || after.wrong > 0 || !after.guided;
    if (incomplete) assert.equal(row.inconclusive, true);
    const passes = !incomplete && savings >= 0.3 - 8 * Number.EPSILON &&
      after.first >= before.first && after.inline >= before.inline && after.file >= before.file;
    assert.equal(row.meetsTarget, passes && (row !== group || all));
    all &&= passes;
  }
  if (all) assert.equal(group.inconclusive, false);
  return all;
}

test('288 guided study attempts reconcile independently to charges, activations and the 80-request veto', async () => {
  const study = await protocol();
  const { blocks } = JSON.parse(await source('evidence.json'));
  const { results, qualifies, selection } = await published();
  const audit = await intentGate();
  assert.deepEqual(selection, audit);
  assert.deepEqual(study.selection, audit);
  assert.equal(blocks.length, 12);
  assert.equal(blocks.flatMap(b => b.trials).length, 288);
  for (const item of study.items) assert.equal(item.selected, selectGuide(item.request));
  for (const client of ['codex', 'claude']) {
    let eligible = audit.eligible;
    const clientBlocks = blocks.filter(b => b.agent === client);
    for (const price of ['observed', 'cold']) {
      for (const topic of topics) {
        const items = new Map(study.items.filter(t => t.workload === topic).map(t => [t.id, t]));
        assert.equal(items.size, 6);
        const passed = auditGroup(results[price][client][topic], clientBlocks, price, items);
        if (!passed) eligible = false;
      }
    }
    assert.equal(qualifies[client], eligible);
  }
});
