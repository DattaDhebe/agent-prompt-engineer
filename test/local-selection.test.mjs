import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import { panel } from '../eval/agent/checks/train.mjs';
import { screen as generalScreen } from '../eval/agent/general/screen.mjs';
import { screen as localScreen } from '../eval/agent/local/screen.mjs';
import { screen as evidenceScreen } from '../eval/agent/local/evidence.mjs';
import { localTask } from '../profiles/local-task.mjs';
import { evidenceTask } from '../profiles/evidence-task.mjs';

const general = await generalScreen();
const local = await localScreen();
const evidence = await evidenceScreen();
const development = local.examples.slice(general.examples.length);

test('both selectors fail every family on fresh requests despite clean histories', () => {
  assert.deepEqual(local.audit, {
    history: {
      code: { eligible: 125, hits: 99, wrong: 0 },
      extraction: { eligible: 94, hits: 68, wrong: 0 },
      classification: { eligible: 94, hits: 48, wrong: 0 },
      writing: { eligible: 94, hits: 79, wrong: 0 },
    },
    fresh: {
      code: { eligible: 16, hits: 12, wrong: 2 },
      extraction: { eligible: 16, hits: 13, wrong: 2 },
      classification: { eligible: 16, hits: 5, wrong: 2 },
      writing: { eligible: 16, hits: 9, wrong: 3 },
    },
    policies: { small: [], exact: [], broad: [] },
  });
  assert.deepEqual(evidence.audit, {
    history: {
      code: { eligible: 141, hits: 44, wrong: 0 },
      extraction: { eligible: 110, hits: 60, wrong: 0 },
      classification: { eligible: 110, hits: 23, wrong: 0 },
      writing: { eligible: 110, hits: 27, wrong: 0 },
    },
    fresh: {
      code: { eligible: 16, hits: 10, wrong: 1 },
      extraction: { eligible: 16, hits: 11, wrong: 2 },
      classification: { eligible: 16, hits: 3, wrong: 1 },
      writing: { eligible: 16, hits: 2, wrong: 1 },
    },
    policies: { small: [], exact: [], broad: [] },
  });
});

for (const [name, screen, prior, current, size] of [
  ['intent-local', localScreen, general, local, 889],
  ['evidence-intent', evidenceScreen, local, evidence, 1017],
]) {
  test(name + ' adds 128 independent requests without refitting', async () => {
    const fresh = await panel(name);
    assert.equal(prior.examples.length, size);
    assert.equal(fresh.length, 128);
    assert.equal(fresh.filter(t => t.topic === null).length, 64);
    assert.deepEqual(current.examples, [...prior.examples, ...fresh]);
    assert.deepEqual(current.model, prior.model);
    const requests = new Set(current.examples.map(t => t.request.trim()));
    assert.equal(requests.has(''), false);
    assert.equal(requests.size, size + 128);
  });

  test(name + ' rejects malformed panels and padded repeats of historical requests', async t => {
    const fresh = await panel(name);
    const read = fs.readFile;
    const url = new URL('./fixtures/' + name + '.json', import.meta.url);
    // Swap only the requested panel in memory, including for named readFile imports.
    const stub = t.mock.method(fs, 'readFile', (path, ...args) =>
      path.href === url.href ? Promise.resolve(JSON.stringify(fresh)) : read(path, ...args));
    syncBuiltinESMExports();
    try {
      const index = fresh.findIndex(t => t.topic === 'code');
      const original = fresh[index];
      for (const change of [
        { topic: 'writing' },
        { request: '  ' },
        { request: ' ' + prior.examples.at(-1).request + '\n' },
      ]) {
        fresh[index] = { ...original, ...change };
        await assert.rejects(screen(), /Changed language panel/);
      }
      fresh[index] = original;
      fresh.push({ request: 'Extra entry', topic: 'other' });
      await assert.rejects(screen(), /Changed language panel/);
    } finally {
      stub.mock.restore();
      syncBuiltinESMExports();
    }
  });
}

test('evidence keeps supported examples and rejects earlier false selections', () => {
  for (const [phrase, topic, initial = topic] of [
    ['film catalog', 'code'], ['ticket stub', 'extraction'],
    ['tense of the capitalized verb', 'classification'], ['floating bakery', 'writing'],
    ['Include a table comparing', null, 'code'], ['paragraph on runtime', null, 'code'],
    ['nesting from your last answer', null, 'extraction'], ["I don't want a JSON object", null, 'extraction'],
    ['Junior covers anyone', null, 'classification'], ["carrier's weight policy", null, 'classification'],
    ['shorter than 15 words', null, 'writing'], ['request specifies a word limit', null, 'writing'],
    ['specific contribution Alex made', null, 'writing'],
    ['mixed-material sculpture', null], ['{{crate_limit}}', null], ['entire output must also be a CSV', null],
  ]) {
    const row = development.find(t => t.request.includes(phrase));
    assert.ok(row, phrase);
    assert.equal(row.topic, topic, phrase);
    assert.equal(localTask(local.model, row.request), initial, phrase);
    assert.equal(evidenceTask(evidence.model, row.request), topic, phrase);
  }
});

test('both selectors reject invalid inputs, invisible controls and oversized requests', () => {
  const { request } = development.find(t => t.request.includes('floating bakery'));
  for (const value of [null, {}, '', request + '\u200b', request.padEnd(8193)]) {
    assert.equal(localTask(local.model, value), null);
    assert.equal(evidenceTask(evidence.model, value), null);
  }
});
