import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { protocol, source } from '../eval/agent/checks/run.mjs';
import { panel, training } from '../eval/agent/checks/train.mjs';
import { commonRole } from '../eval/agent/common/role.mjs';
import { readText } from '../eval/run.mjs';
import { checkFor } from '../profiles/verify-task.mjs';
import { browserChecks } from '../scripts/export-check-preview.mjs';

const [script, study, groups, cases] = await Promise.all([
  browserChecks(), protocol(), training(), panel('constraint-panel'),
]);
const requests = [...groups.flat(), ...cases, ...study.items].map(t => t.request);
const browser = runInNewContext(script + 'checkRules');
const read = file => readText(new URL('../docs/agents/' + file, import.meta.url));

test('rounded weights preserve all 285 training choices, 108 language cases, 24 benchmark tasks and the warmup', () => {
  assert.equal(cases.length, 108);
  assert.equal(study.items.length, 24);
  assert.equal(requests.length, 285 + 108 + 24);
  assert.equal(browser(study.plan.warmup), null);
  for (const request of requests) {
    const topic = study.choose(request);
    assert.deepEqual(structuredClone(browser(request)), topic && { topic, hint: checkFor(topic) });
  }
  const code = study.items.find(t => study.choices[t.id] === 'code').request;
  assert.equal(browser(code.padEnd(8192)).topic, 'code');
  for (const request of [null, {}, '', code.padEnd(8193), code + '\u202e']) {
    assert.equal(browser(request), null);
  }
});

test('the public selector omits example requests and disabled reminders', async () => {
  const preview = script + await read('checks.js');
  for (const request of requests) {
    assert.ok(!preview.includes(request) && !preview.includes(JSON.stringify(request)));
  }
  assert.ok(!preview.includes(checkFor('extraction')));
  assert.doesNotMatch(script, /trainChecks/);
});

test('local preview shows only the fixed reminder or the shared rule for each mock request', async () => {
  const html = await read('index.html');
  assert.match(html, /<script src="checks.js" defer><\/script>/);
  const elements = new Map();
  for (const [, id] of html.matchAll(/id="(checks-[\w-]+)"/g)) {
    elements.set(id, Object.assign(new EventTarget(), {
      setAttribute(name, value) { this[name] = value; },
      focus() { this.focused = true; },
    }));
  }
  const get = id => elements.get('checks-' + id);
  const click = id => get(id).dispatchEvent(new Event('click'));
  runInNewContext(script + await read('checks.js'), {
    document: { getElementById: id => elements.get(id) }, commonReport: { role: commonRole },
  });
  const input = get('request');
  const client = await source('client.mjs');
  assert.equal(get('hint').textContent, checkFor('code'));
  for (const id of ['classification', 'writing', 'extraction', 'ambiguous', 'code']) {
    click(id);
    const topic = study.choose(input.value);
    assert.ok(client.includes(JSON.stringify(input.value).slice(1, -1)));
    assert.equal(topic, ['extraction', 'ambiguous'].includes(id) ? null : id);
    assert.equal(get(id)['aria-current'], 'true');
    assert.equal(get('base').textContent, commonRole);
    assert.equal(get('hint').textContent, checkFor(topic));
    if (!topic) assert.equal(get('match').textContent, 'No extra check');
  }
  input.value += ' Use the attached log.';
  input.dispatchEvent(new Event('input'));
  assert.equal(get('code')['aria-current'], 'false');
  assert.equal(get('hint').textContent, '');
  click('clear');
  assert.equal(input.value, '');
  assert.ok(input.focused);
  assert.equal(get('hint').textContent, '');
});
