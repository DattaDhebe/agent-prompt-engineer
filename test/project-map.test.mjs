import test from 'node:test';
import assert from 'node:assert/strict';
import { projectMap, mapRole } from '../profiles/project-map.mjs';
import { protocol, parseLedger } from '../eval/agent/map/run.mjs';

test('approved map is bounded and independent of file content, input order and the task', () => {
  const names = ['src/total.js', 'docs/policy.md', 'src/a.ts'];
  const output = projectMap(Object.freeze(names));
  assert.equal(output, projectMap(names.toReversed()));
  assert.ok(output.includes(JSON.stringify(names.toSorted())));
  for (const path of names) assert.ok(!mapRole.includes(path));
  assert.equal(projectMap([]), null);
  assert.equal(projectMap({ 'src/source.js': 'content' }), null);
  assert.equal(projectMap(Array.from({ length: 13 }, (_, n) => n + '.js')), null);
  assert.equal(projectMap(Array.from({ length: 8 }, (_, n) => n + 'a'.repeat(60) + '.js')), null);
});

test('a single unapproved form skips the entire map', () => {
  for (const invalid of [undefined, 8, true, 'notes.md', 'NoTes.md', 'private/test.md', 'ignore\nother.txt',
    '../test.js', 'a//b.js', '/x.txt', 'C:\\src\\a.js', 'x.js\n', 'src/.env', 'auth/config.json',
    'secret-keys.json', 'x/AGENTS.md', 'node_modules/a.js', 'file.md#foo', 'src/com1.js',
    'extra.txt"','<prompt>.md', 'a'.repeat(95) + '.ts', 'a/b/c/d/e/f/a.md']) {
    assert.equal(projectMap(['notes.md', invalid]), null);
  }
});

const study = await protocol();
test('map comparison freezes client settings, every starting project and all pair orders', () => {
  assert.equal(study.planSha256, '2457353e820f74290dc4ca7b3157e67addf6c35134eed47a56c65b6f12fd7b43');
  assert.equal(study.blocks.length, 24);
  assert.equal(study.items.length, 16);
  assert.deepEqual([study.plan.temperature, study.plan.uses, study.plan.repeats], [0, 200, 4]);
  const ids = new Set(study.items.map(t => t.id));
  for (const agent of ['codex', 'claude']) {
    const rounds = [1, 2, 3, 4].map(repeat => study.blocks.filter(b => b.agent === agent && b.repeat === repeat));
    for (const blocks of rounds) {
      assert.equal(blocks.length, 3);
      assert.equal(blocks[0].schedule.length, 16);
      assert.deepEqual(new Set(blocks[0].schedule.map(t => t.id)), ids);
      for (const b of study.blocks.filter(t => t.repeat === blocks[0].repeat)) {
        assert.deepEqual(b.schedule, blocks[0].schedule);
      }
    }
    const cold = rounds.map(([b]) => study.items.find(t => t.id === b.schedule[0].id).workload);
    assert.deepEqual(cold, study.plan.workloads);
    const arms = ['baseline', 'map', 'optimized'];
    for (const left of arms) for (const right of arms) if (left !== right) {
      const position = (r, arm) => r.findIndex(b => b.arm === arm);
      assert.equal(rounds.filter(r => position(r, left) < position(r, right)).length, 2);
    }
  }
});

test('ledger distinguishes an omitted observation from a source miss', () => {
  const { agent, arm, repeat, schedule } = study.blocks[0];
  const { id } = schedule[0], { planSha256 } = study;
  const row = { id, answer: '', status: 'complete', tools: [], consulted: false };
  const parse = record => parseLedger(study, { agent, arm, repeat, schedule: [{ id }] },
    [{ planSha256, agent, arm, repeat }, { start: id }, { charge: {} }, record, { complete: planSha256 }]
      .map(r => JSON.stringify(r) + '\n').join(''));
  assert.equal(parse(row).trials[0].consulted, false);
  for (const invalid of [undefined, 0, 1, 'true']) assert.throws(() => parse({ ...row, consulted: invalid }));
});
