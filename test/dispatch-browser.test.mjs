import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { browserDispatch } from '../scripts/export-agent-results.mjs';
import { panel, training } from '../eval/agent/checks/train.mjs';
import { protocol } from '../eval/agent/dispatch/run.mjs';
import { dispatchHint } from '../profiles/dispatch-role.mjs';

test('the offline preview matches the frozen selector for all 633 language and 32 agent cases', async () => {
  const study = await protocol();
  const cases = [...(await training()).flat(), ...await panel('constraint-panel'),
    ...await panel('dispatch-intent'), ...await panel('dispatch-holdout'), ...study.items];
  const choose = runInNewContext(await browserDispatch() + '\nrequest => JSON.stringify(dispatchRule(request))');
  assert.equal(cases.length, 665);
  for (const { request } of cases) {
    const topic = study.choose(request);
    assert.deepEqual(JSON.parse(choose(request)), topic ? { topic, hint: dispatchHint(topic) } : null);
  }
  assert.deepEqual(study.audit.selected, { code: 0, extraction: 1, classification: 1, writing: 2 });
  assert.equal(study.audit.wrong, 0);
  assert.equal(Object.values(study.audit.fresh).reduce((n, t) => n + t.hits, 0), 17);
});

test('the café example explains the three extra passes and hides all model replies', async () => {
  const study = await protocol();
  const selected = study.items.filter(t => study.choose(t.request) === 'extraction');
  assert.equal(selected.length, 1);
  const { request, expected } = selected[0];
  const { ticket, report } = JSON.parse(runInNewContext(await browserDispatch() +
    '\nJSON.stringify({ticket: dispatchTicket, report: dispatchReport.results.observed.claude.extraction})'));
  assert.deepEqual(ticket, { request, expected });
  assert.deepEqual(report.selected, { attempts: 3, before: 0, after: 3 });
  assert.equal(report.gained, 3);
  assert.equal(report.lost, 0);
});
