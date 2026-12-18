import assert from 'node:assert/strict';
import test from 'node:test';
import { decision } from '../eval/agent/named/audit.mjs';
import { protocol } from '../eval/agent/named/run.mjs';

const study = await protocol();

test('frozen named study has no attachment intervention in any planned client session', () => {
  assert.equal(study.planSha256, '05974b3de985a707508c10cf282580a0eea2db3f13a0e5bc44c3f0974b66ab12');
  const { items, blocks } = study;
  const eligible = items.filter(t => t.workload !== 'code' && !t.inline);
  assert.equal(items.length, 16);
  assert.equal(eligible.length, 6);
  assert.ok(eligible.every(t => Object.hasOwn(t.files, t.source) && t.attachment === null));
  assert.ok(items.every(t => t.attachment === null));
  assert.equal(blocks.reduce((sum, b) => sum + b.schedule.length, 0), 288);
  for (const agent of ['codex', 'claude']) {
    for (const repeat of [1, 2, 3]) {
      const pair = blocks.filter(b => b.agent === agent && b.repeat === repeat);
      const schedule = arm => pair.find(b => b.arm === arm).schedule;
      assert.deepEqual(schedule('short'), schedule('optimized'));
    }
  }
});

test('two unwanted selections veto both attachment comparisons independently of task scoring', () => {
  assert.deepEqual(study.selection, {
    tally: { requested: 32, correct: 18, missed: 14, wrong: 0, controls: 48, unwanted: 2 },
    eligible: false,
  });
  // Exercise the audit veto with hypothetical passes. No model results exist.
  const pass = { qualifies: { codex: true, claude: true } };
  const result = decision(study, { combined: pass, role: pass, attachment: pass });
  for (const comparison of [result.combined, result.attachment]) {
    assert.deepEqual(comparison.qualifies, { codex: false, claude: false });
  }
  assert.deepEqual(result.role.qualifies, { codex: true, claude: true });
});
