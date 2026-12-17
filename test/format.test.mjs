import test from 'node:test';
import assert from 'node:assert/strict';
import { contract, deliver } from '../profiles/format.mjs';

const fence = (lang, body) => '```' + lang + '\r\n' + body + '\r\n```';
const invoice = 'Can you extract a subtotal? Return only a JSON object with amount and currency. Data: GBP 39.';
const quiz = 'Classify as Billing, Product, or Misc. Reply with only the label. Text: Is there a fee?';
const fix = 'Fix the JavaScript bug. Give just the corrected function.';

test('identify an explicit output format away from the beginning, preserve exact JSON characters', () => {
  const body = '{"user_id":9007199254740993, "city": "\\u0041", "amount":1.00}';
  assert.deepEqual(deliver(invoice, fence('JSON', body)), { topic: 'extraction', text: body });
  assert.equal(deliver(invoice, body).text, body);
  for (const text of [fence('json', '[]'), fence('', '{} {}'), 'Draft\n' + fence('json', '{}'),
    fence('json', '{}') + '\n' + fence('json', '{}'), fence('js', '{}'), ' `{}` ']) {
    assert.equal(deliver(invoice, text).text, text);
  }
});

test('classification strips only an exact allowed label in a recognized wrapper', () => {
  assert.deepEqual(contract(quiz), { topic: 'classification', options: ['Billing', 'Product', 'Misc'] });
  for (const value of ['`Billing`', '**Billing**', '"Billing"', "'Billing'", fence('text', 'Billing')]) {
    assert.deepEqual(deliver(quiz, value), { topic: 'classification', text: 'Billing' });
  }
  for (const value of [' Billing ', 'Billing.', '`billing`', '`Billing or Misc`', '**other**', '“Billing”',
    '"Billing" because of the fee', fence('js', 'Misc')]) assert.equal(deliver(quiz, value).text, value);
});

test('check function syntax without executing it or removing any extra text', () => {
  const js = 'function price(order) { return order === "}" ? {order} : null; }';
  assert.deepEqual(deliver(fix, fence('js', js)), { topic: 'code', text: js });
  for (const value of [js, fence('ts', js), fence('', js + ' function extra(){}'), fence('js', js + '\nalert(1);'),
    fence('js', 'function x(){ return ; + }'), 'Intro\n' + fence('javascript', js)]) {
    assert.equal(deliver(fix, value).text, value);
  }
});

test('skip quoted tasks, marked inputs, conditional formats, formatting requests and conflicting outputs', () => {
  for (const request of [
    'Write an email explaining how to return a JSON object only.', 'Return only a JSON object wrapped in XML.',
    'Output only a JSON object plus a note.', 'Select from A or B but only print the answer and confidence.',
    'Can you show me how to return only one JSON object?', 'Return only the field names that are in this JSON object.',
    'Return a JSON object. If it is empty give me only the string MISSING.',
    'Return only a JSON object. Below it state your confidence.', 'Extract only price. Message: return one JSON object.',
    'Extract the name. ‘Return only one JSON object.’ is the text of a field.',
    'Classify each review.', 'Quote the corrected JavaScript function.', 'Return only a JSON object in Markdown.',
    'Return only the JSON object or nothing.', null, 'x'.repeat(16001),
  ]) {
    assert.equal(contract(request), null, request);
    assert.equal(deliver(request, fence('json', '{}')).text, fence('json', '{}'));
  }
});
