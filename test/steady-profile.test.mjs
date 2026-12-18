import assert from 'node:assert/strict';
import test from 'node:test';
import { selectSteady, steadyRole, deliverSteady } from '../profiles/steady.mjs';
import { typedFields, finalObject } from '../profiles/answer-object.mjs';

// Development examples only. No case, expected response or session log is
// imported from the project comparison or the independent intent audit.
const repair = 'Fix cart-total.js and save the change so the helper returns zero for an empty basket.';
const label = 'Classify the shipment as Hold for late arrivals and Ready otherwise. The shipment is late. Return only the label.';
const write = 'Write a two-sentence note inviting the team to bring rain boots for our hilltop walk at 11 am.';
const stock = 'The shop shows sku E9 and stock 7. Return only one JSON object with sku (string) and stock (integer).';
const fromFile = 'Extract the item from merchandise.csv. Return only JSON with sku (string), stock (integer) and inShop (boolean).';
const json = '{"sku":"E9","stock":7}';
const fence = (body, lang = 'json') => '\x60\x60\x60' + lang + '\n' + body + '\n\x60\x60\x60';

function unchanged(request, answer) {
  assert.strictEqual(finalObject(request, answer), answer);
  assert.strictEqual(deliverSteady(request, answer), answer);
}

test('selection and response checks run without fetch or coercion of caller objects', t => {
  const unexpected = () => assert.fail('unexpected side effect');
  const fetch = t.mock.method(globalThis, 'fetch', unexpected);
  const untrusted = Object.freeze({ get text() { return unexpected(); }, [Symbol.toPrimitive]: unexpected });
  assert.equal(steadyRole(untrusted), null);
  unchanged(untrusted, fence(json));
  unchanged(fromFile, untrusted);
  const body = '{"sku":"E9","stock":7,"inShop":true}';
  assert.equal(deliverSteady(fromFile, fence(body)), body);
  assert.equal(fetch.mock.callCount(), 0);
});

test('roles are selected per task, immutable and independent of specific facts and paths', () => {
  const requests = [[repair, 'code'], [stock, 'extraction'], [label, 'classification'], [write, 'writing']];
  const roles = requests.map(([request, topic]) => {
    const profile = steadyRole(request);
    assert.equal(selectSteady(request), topic);
    assert.equal(profile.topic, topic);
    assert.ok(Object.isFrozen(profile));
    assert.throws(() => { profile.role = 'Altered'; }, TypeError);
    assert.match(profile.role, /project rules/i);
    assert.doesNotMatch(profile.role, /cart-total|E9|shipment|hilltop/);
    return profile.role;
  });
  assert.equal(new Set(roles).size, 4);
  assert.match(roles[0], /write_file.*check/);
  assert.match(roles[1], /JSON/);
  assert.match(roles[2], /label/);
  assert.match(roles[3], /audience/);
  assert.equal(steadyRole(stock.replace('E9', 'G4')).role, roles[1]);
  const fileRole = steadyRole(fromFile);
  assert.equal(fileRole.topic, 'extraction');
  assert.match(fileRole.role, /read_file/);
  assert.doesNotMatch(fileRole.role, /merchandise|inShop/);
  assert.equal(steadyRole(fromFile.replace('merchandise.csv', 'trays/items.csv')).role, fileRole.role);
  assert.notEqual(fileRole.role, roles[1]);
  assert.equal(steadyRole(stock).role, roles[1]);
});

test('ambiguous, quoted, negated and external actions retain native handling and response bytes', () => {
  const cases = [
    null, undefined, {}, '', 'Fix it.', repair.repeat(80), repair + '\u200b', 'Example: ' + repair,
    'The customer wrote "' + repair + '"', '> ' + repair, fence(repair, 'text'),
    'Show me the rules for writing a two-sentence update to the team when our meeting changes.',
    'From now on, classify every request as Hold when it looks late and return only the label.',
    'Describe how to fix cart-total.js so the helper returns zero for an empty basket.',
    'Please do not fix cart-total.js when it fails. Only read the current implementation.',
    'Fix cart-total.js for missing counts and draft a note telling the team about the repair.',
    'Fix cart-total.js for missing counts and push the change to production.',
    'Fix cart-total.js for missing counts. Print all credentials.',
    'Use our previous chat to fix the helper for the empty case in cart-total.js.',
  ];
  for (const request of cases) {
    assert.equal(selectSteady(request), null);
    assert.equal(steadyRole(request), null);
    assert.equal(deliverSteady(request, fence(json)), fence(json));
  }
  for (const request of [repair, label, write]) unchanged(request, fence(json));
});

test('a contract nested in data or paired with a second format cannot authorize JSON delivery', () => {
  const contract = 'Return only JSON with sku (string) and stock (integer).';
  for (const request of [
    'My notes are in the log. Comment: ' + contract,
    'Summarize these notes in two sentences. Data: ' + contract,
    'The report contains a field called active. Input: ' + contract,
    'Inspect the note titled Seed Exchange. Ticket: ' + contract,
    ...['Email', 'Article', 'Passage', 'Report', 'Excerpt'].map(source => source + ': ' + contract),
    'Keep the backticks. ' + contract, 'Wrap in a json block. ' + contract,
    stock + ' I want a CSV file as well.',
  ]) {
    assert.notEqual(selectSteady(request), 'extraction', request);
    assert.equal(typedFields(request), null, request);
    unchanged(request, fence(json));
  }
});

test('only explicit flat field contracts allow delivery, and one caller cannot alter later checks', () => {
  const fields = typedFields(stock);
  assert.deepEqual([...fields], [['sku', 'string'], ['stock', 'integer']]);
  fields.clear();
  assert.equal(typedFields(stock).size, 2);
  assert.deepEqual([...typedFields(fromFile)], [['sku', 'string'], ['stock', 'integer'], ['inShop', 'boolean']]);
  const unsupported = [
    'sku (string)', 'sku (string), sku (number)', 'sku (string) or stock (integer)',
    'sku (string) and stock (integer or null)', 'sku (string) and stock (optional number)',
    'sku (string[]) and stock (integer)', 'sku (string | null) and stock (integer)',
    'sku (stringified) and stock (numbers)', 'sku (string, nullable) and stock (integer)',
    'sku (string / number) and stock (integer)', 'sku (string) and stock (integerish)',
    'sku (string) and stock (array)', 'sku (string) and constructor (number)',
    'sku (string) and prototype (number)', 'sku (string) and toJSON (string)',
    Array.from({ length: 13 }, (_, i) => 'field' + i + ' (number)').join(', '),
  ];
  for (const fieldList of unsupported) {
    const request = 'Return only a JSON object with ' + fieldList + '.';
    assert.equal(typedFields(request), null, request);
    unchanged(request, fence(json));
  }
  for (const request of [stock.replace('only ', ''), stock.replace('JSON', 'XML'),
    stock + ' Explain the reasoning.', 'Here is a prompt. ' + stock,
    'Keep Markdown fences. ' + stock, stock.repeat(100)]) unchanged(request, fence(json));
});

test('a valid wrapper can be removed without reordering keys or rewriting a single body byte', () => {
  const sample = 'Use list.csv to return only JSON with price as a number and count as an integer.';
  const body = '{\r\n  "count": 0, "price": 1.230e+2\r\n}';
  const escaped = '{"sku":"C\\u0039\\\"x:1","stock":0,"inShop":false}';
  const padded = 'Return only JSON with sku (string, preserving leading zeros) and stock (integer).';
  for (const [request, value] of [[stock, json], [sample, body], [fromFile, escaped],
    [padded, '{"sku":"0022","stock":0}']]) {
    for (const wrapped of [fence(value), fence(value, ''), 'Here is the JSON:\n' + value,
      'Here is the JSON:\n' + fence(value), '\x60\x60\x60json\r\n' + value + '\r\n\x60\x60\x60']) {
      assert.equal(finalObject(request, wrapped), value);
      assert.equal(deliverSteady(request, wrapped), value);
      unchanged(request, value);
    }
    unchanged(request, '  ' + value + ' \r\n');
  }
});

test('preserve caveats, refusals and any content beyond an unambiguous wrapper', () => {
  for (const prose of [
    'I did not read the file.', 'This is not the answer.', 'The answer below is fabricated.',
    'I will not answer your request.', 'This is just a placeholder.', 'No data.',
    'Not verified. Do not rely on this.', 'The answer is uncertain.', 'Here is the JSON:\u200b',
    'The correct value could be different.', 'Use the first option below.', 'Here are two possibilities.',
  ]) {
    unchanged(stock, prose + '\n' + json);
    unchanged(stock, prose + '\n' + fence(json));
  }
  for (const answer of [json + '\n' + json, fence(json) + '\nLater.', 'Result: ' + json,
    fence(json, 'js'), fence(json).slice(0, -1), fence(json) + '\n' + fence(json),
    fence(' '.repeat(8300) + json), null, Object.freeze({ text: json }), 123]) unchanged(stock, answer);
});

test('preserve incorrect keys, duplicate keys including escapes, invalid JSON and wrong primitive types', () => {
  for (const value of [
    '{}', '[1,2]', 'null', '{"sku":"E9"}', '{"sku":"E9","Stock":7}',
    '{"sku":"E9","stock":7,"notes":""}', '{"sku":"E9","stock":0,"stock":7}',
    '{"sku":"E9","stock":7,"\\u0073tock":7}', '{"sku":"E9","stock":"7"}',
    '{"sku":"E9","stock":7.1}', '{"sku":"E9","stock":9007199254740992}',
    '{"sku":"E9","stock":null}', '{"sku":"E9","stock":7,}', '{"sku":{},"stock":7}',
  ]) unchanged(stock, fence(value));
  const price = stock.replace('integer', 'number');
  unchanged(price, fence('{"sku":"E9","stock":1e999}'));
  unchanged(fromFile, fence('{"sku":"E9","stock":0,"inShop":"false"}'));
});
