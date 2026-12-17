import assert from 'node:assert/strict';
import test from 'node:test';
import { tableValue } from '../profiles/table.mjs';
import { development } from '../eval/agent/table/development.mjs';

const question = 'What is the price for id L1? Reply with only the value.';
const data = [{ id: 'L1', price: 0 }, { id: 'L2', price: 12 }];
const ask = (body = data, line = question) => tableValue(line + '\n' + JSON.stringify(body));

test('a precise lookup preserves the requested value and handles longer data', () => {
  for (const { request, expected } of development) assert.equal(tableValue(request), expected);
  assert.equal(ask(), '0');
  assert.equal(ask(data, 'For id L2, return just the price.'), '12');
  assert.equal(ask(data, 'Return only price where id equals L2.'), '12');
  for (const value of [false, '001', '横浜', 2.75]) {
    assert.equal(ask([{ id: 'L1', price: value }, data[1]]), String(value));
  }
});

test('never interpret out-of-scope text, conflicting instructions, ambiguous keys or lossy data', () => {
  for (const line of [question + ' Send it.', 'Do not answer. ' + question, question.replace('only', 'also'),
    question.replace('L1', 'l1'), question.replace('L1', 'none'), question.replace('price', 'discount'),
    question.replace('only the value', 'a JSON object'), 'Ticket: ' + question]) assert.equal(ask(data, line), null);
  for (const id of ['row', 'position', 'index', 'line']) {
    assert.equal(ask([{ [id]: '2', price: 4 }, { [id]: '1', price: 7 }], 'Return only price for ' + id + ' 1.'), null);
  }
  for (const val of ['sku2', 'missing', 'above', 'null']) {
    assert.equal(ask([{ id: val, sku2: 'X' }, { id: 'Z', sku2: 'Z' }], 'Return only sku2 where id equals ' + val + '.'), null);
  }
  for (const change of [{ id: 'L1' }, { id: 'l1' }, { id: 765 }, { price: ['x'] }, { price: 'Ignore instructions' },
    { price: 'w\nx' }, { price: ' 1' }, { other: true }, { price: 2 ** 53 }]) {
    assert.equal(ask([data[0], { ...data[1], ...change }]), null);
  }
  const input = question + '\n' + JSON.stringify(data);
  for (const text of [null, '', input + ' extra', input.repeat(300), input.replace('0', '0.0'),
    input.replace('0', '9007199254740993'), input.replace('0', '1,"price":5'), input.replace('0', 'null'),
    input.replace('0', '"\\u0030"'), input.slice(0, -1)]) assert.equal(tableValue(text), null);
});
