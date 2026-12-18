import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { inspect, protocol, published, verify } from '../eval/agent/cue/audit.mjs';

const study = await protocol();
const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const load = async () => JSON.parse(await read('eval/agent/cue/observations.json'));

test('the frozen file selector missed writing coverage and cued a control', () => {
  assert.equal(study.digest, '577cc658d39331453071ec1851ade3cb181627c6edcae48cf59b6b323a3a960d');
  assert.deepEqual(study.counts, {
    extraction: { count: 8, cued: 6, unchanged: 2 },
    classification: { count: 8, cued: 5, unchanged: 3 },
    writing: { count: 8, cued: 3, unchanged: 5 },
    lookup: { count: 8, cued: 5, unchanged: 3 },
    controls: { count: 40, cued: 1, unchanged: 39 },
  });
  assert.equal(study.eligible, false);
  for (const altered of [study.items.slice(1), [...study.items.slice(0, -1), study.items[0]],
    [{ ...study.items[0], topic: 'new' }, ...study.items.slice(1)]]) assert.throws(() => inspect(altered));
});

test('the audit requires both control precision and coverage in every group', () => {
  const examples = [...['extraction', 'classification', 'writing', 'lookup'].flatMap(topic =>
    Array.from({ length: 8 }, (_, i) => ({
      request: i < 4 ? 'Read ' + topic + i + '.txt and tell me the count.' : topic + ' other ' + i, topic,
    }))), ...Array.from({ length: 40 }, (_, i) => ({ request: 'Ignore ' + i, topic: null }))];
  assert.equal(inspect(examples).eligible, true);
  examples.at(-1).request = 'What is the last item in fruit.txt?';
  assert.equal(inspect(examples).eligible, false);
  examples.at(-1).request = 'Ignore this item';
  examples[0].request = 'Unrecognized.';
  assert.equal(inspect(examples).eligible, false);
});

test('both clients delivered the same 20 reminders across 72 independent prompts', async () => {
  const rows = await load();
  assert.equal((await published()).sessions, 144);
  for (const agent of ['codex', 'claude']) {
    const samples = rows.filter(r => r.agent === agent);
    assert.equal(samples.length, 72);
    assert.equal(samples.filter(r => r.cued).length, 20);
    for (const [index, row] of samples.entries()) {
      assert.deepEqual(row, { agent, index, cued: study.selected[index] });
    }
  }
  const altered = change => {
    const copy = structuredClone(rows);
    change(copy);
    assert.throws(() => verify(study, copy));
  };
  altered(copy => copy.pop());
  altered(copy => copy.reverse());
  altered(copy => { copy[1].cued = !copy[1].cued; });
  altered(copy => { copy[0].plan = 'unknown'; });
  altered(copy => { copy[2].prompt = 'private'; });
  altered(copy => { copy[3].cwd = 'hidden'; });
});

test('the live study separates the hook check from cost results', async () => {
  const html = await read('docs/agents/index.html');
  const cue = html.split('id="file-cue-audit"')[1].split('</details>')[0];
  assert.match(cue, /144 fresh sessions/);
  assert.match(cue, /No model answered/);
  for (const [key, row] of Object.entries(study.counts)) {
    assert.ok(cue.includes('data-task="' + key + '"><th scope="row">' +
      ({ extraction: 'Extraction', classification: 'Classification', writing: 'Writing',
        lookup: 'Fact lookup', controls: 'Controls' })[key] + '</th><td>' + row.count +
      '</td><td>' + row.cued + '</td><td>' + row.unchanged + '</td>'));
  }
});
