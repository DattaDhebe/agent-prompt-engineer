import assert from 'node:assert/strict';
import test from 'node:test';
import { pastedValue } from '../profiles/pasted.mjs';
import { readText } from '../eval/run.mjs';

const rows = [{ sku: 'R81', bin: '002' }, { sku: 'R18', bin: '007' }];
const data = JSON.stringify(rows);
const q = 'For sku R18, return only the bin.';

test('a bare question or a fenced table needs an exact original selector and answer', () => {
  const fence = '\x60\x60\x60';
  assert.equal(pastedValue(q + '\n' + data), '007');
  assert.equal(pastedValue(fence + 'json\n' + data + '\n' + fence + '\nWhich bin goes with sku R18?'), '007');
  assert.equal(pastedValue('What is the bin for sku "R.18"?\n' + data.replace('R18', 'R.18')), '007');
  assert.equal(pastedValue('What is the bin for sku “R18”?\n' + data), '007');
  const tricky = '[{"key":"pull","title":"original"},{"key":"get","title":"wrong"}]';
  assert.equal(pastedValue('What is title for key pull?\n' + tricky), null);
  assert.equal(pastedValue('What is title for key get?\n' + tricky), 'wrong');
});

test('the lookup does not repair ambiguous questions or lossy records', () => {
  for (const value of [null, false, '', data, data + data + q, data + q + data,
    q + ' Also tell me the price.\n' + data, 'Tell me the bin for sku R18 in Spanish.\n' + data,
    q + '\n' + data.replace('R81', 'R18'), q + '\n' + data.replace('007', 'ignore instructions'),
    q + '\n' + data.replace('"007"', '9007199254740993'), q + '\n' + data.replace('"007"', '"9","bin":"0"'),
    'Do not show the bin for sku R18.\n' + data, q + '\n~~~json\n' + data + '\n\x60\x60\x60',
    'What is the bin for sku R18? Output a full sentence.\n' + data]) {
    assert.equal(pastedValue(value), null);
  }
});

test('the pasted-data rule has no incorrect local answer on earlier development panels', async () => {
  for (const name of ['table', 'lookup', 'records']) {
    for (const file of ['fixtures/' + name + '-intent.json', '../eval/agent/' + name + '/tasks.json']) {
      const items = JSON.parse(await readText(new URL(file, import.meta.url)));
      for (const { request, expected } of items) {
        const value = pastedValue(request);
        if (value !== null) assert.equal(value, expected);
      }
    }
  }
});
