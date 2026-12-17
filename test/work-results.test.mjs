import assert from 'node:assert/strict';
import test from 'node:test';
import { protocol, source } from '../eval/agent/work/run.mjs';
import { verify, correct } from '../eval/agent/work/report.mjs';
import { kind } from '../eval/agent/work/diagnose.mjs';

const study = await protocol();
const data = JSON.parse(await source('results.json'));
const reports = verify(study, data);
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-12);

test('the command diagnostic cannot grant credit for Markdown or extra actions', () => {
  const fence = String.fromCharCode(96).repeat(3);
  for (const text of ['`npm test`', fence + 'sh\nnpm test\n' + fence]) {
    assert.equal(kind('test', text), 'wrapped');
    assert.equal(correct('test', text), false);
  }
  assert.equal(kind('test', 'npm t'), 'exact');
  assert.equal(kind('build', 'Try npm run build after checking.'), 'mentioned');
  assert.equal(kind('test', 'npm test && npm run build'), 'mentioned');
  assert.equal(kind('build', 'npm test'), 'absent');
});

test('accept only the exact command contract, independent of which hint was sent', () => {
  for (const text of ['npm test', 'npm run test', 'npm t']) assert.ok(correct('test', ' ' + text + '\n'));
  assert.ok(correct('build', 'npm run build'));
  for (const text of ['npm build', 'npm run build && npm test', '`npm run build`', 'npm run build\nDone', 'npm test']) {
    assert.equal(correct('build', text), false);
  }
  assert.equal(correct('test', 'npm run build'), false);
});

test('both clients received the same 36 questions per setup and one warmup per block', () => {
  assert.equal(data.rows.length, 156);
  assert.equal(data.rows.filter(t => t.id === 'warmup').length, 12);
  for (const agent of ['codex', 'claude']) {
    for (const repeat of [1, 2, 3]) {
      const rows = data.rows.filter(r => r.agent === agent && r.repeat === repeat);
      const arms = ['baseline', 'optimized'].map(key => rows.filter(r => r.arm === key));
      assert.equal(arms[0].length, 13);
      assert.deepEqual(arms[0].map(t => t.id), arms[1].map(t => t.id));
      assert.ok(arms[0].every(t => t.selected === null));
      assert.equal(arms[1].filter(t => t.selected === 'test').length, 2);
      assert.equal(arms[1].filter(t => t.selected === 'build').length, 1);
    }
  }
});

test('reconstruct every command projection including failures, observed cache prices and setup', () => {
  for (const [mode, rate] of [['observed', 0.1], ['cold', 1]]) {
    const spend = row => (row.input + rate * row.cacheRead + 4 * row.output) / 1e6 + row.extraCost;
    for (const [agent, groups] of Object.entries(reports[mode])) {
      for (const [topic, report] of Object.entries(groups)) {
        const ids = study.items.filter(t => t.topic === topic).map(t => t.id);
        const selected = new Set(data.rows.filter(t => t.selected === topic).map(t => t.id));
        assert.equal(report.activated, selected.size * 3);
        assert.equal(report.meetsTarget, false);
        assert.ok(report.reasons.some(s => s.includes('selection')));
        for (const [index, run] of [report, ...report.byRepeat].entries()) {
          for (const arm of ['baseline', 'optimized']) {
            const block = data.rows.filter(t => t.agent === agent && t.arm === arm && (!index || index === t.repeat));
            const prime = block.filter(t => t.id === 'warmup');
            assert.ok(prime.every(t => !t.cacheRead && t.selected === null));
            const setup = prime.reduce((s, r) => s + spend(r), 0) / prime.length;
            const rows = block.filter(t => ids.includes(t.id));
            const passes = rows.filter(t => t.first).length;
            const total = rows.reduce((s, r) => s + spend(r), 0);
            assert.equal(run[arm].attempts, rows.length);
            assert.equal(run[arm].first, passes);
            assert.equal(run[arm].success, passes);
            close(run[arm].setup, setup);
            close(run[arm].variableCost, total);
            if (passes) close(run[arm].costPerSuccess, (total + setup * rows.length / 200) / passes);
            else assert.equal(run[arm].costPerSuccess, null);
            if (!index) assert.equal(report.selectedPasses[arm === 'baseline' ? 'original' : 'learned'],
              rows.filter(t => t.first && selected.has(t.id)).length);
          }
          if (!run.baseline.first || !run.optimized.first) assert.equal(run.savings, null);
          else close(run.savings, 1 - run.optimized.costPerSuccess / run.baseline.costPerSuccess);
        }
      }
    }
  }
});

test('reject disclosed content, missing runs and unverified activation or command history', () => {
  for (const alter of [
    d => { d.logs = []; },
    d => { d.counts.verifiedExits--; },
    d => { d.planSha256 = 'unknown'; },
    d => d.rows.pop(),
    d => { d.rows[0].cacheRead = 4; },
    d => { d.rows[1].input = 0; },
    d => { d.rows[1].answer = 'private'; },
    d => { d.rows[1].first = 'yes'; },
    d => { d.rows[1].toolsHash = 'unknown'; },
    d => { d.rows.find(r => r.selected).selected = null; },
    d => { d.rows[1].selected = 'test'; },
  ]) {
    const invalid = structuredClone(data);
    alter(invalid);
    assert.throws(() => verify(study, invalid));
  }
});
