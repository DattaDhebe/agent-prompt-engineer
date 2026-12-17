import assert from 'node:assert/strict';
import test from 'node:test';
import { functionRequest } from '../profiles/function.mjs';
import { repairRequest } from '../profiles/repair.mjs';

const code = 'function kilo(g) { return g * 1000; }';
const ask = 'Fix this JavaScript conversion. Give me only the corrected function.';
const control = ask + '\n' + code;
const reminder = repairRequest(control).slice(control.length);
const fenced = text => '```js\n' + text + '\n```';

test('the exact first reminder follows the unmodified task, even with instructions after code', () => {
  assert.match(reminder, /counterexample/);
  for (const text of [
    control, code + '\n' + ask, ask + '\n' + fenced(code),
    'I need kilograms.\n' + fenced(code) + '\nReturn just the corrected function kilo.',
    'Fix my conversion.\r\n' + fenced(code).replaceAll('\n', '\r\n') + '\r\nSend only the full function.  ',
    'The JS is wrong.\n' + code + '\nPlease paste the repaired function alone, no explanation.',
    'Correct the bug in this JS. I only need the entire function kilo(g).\n' + code,
    'Please repair this helper.\n' + fenced(code) + '\nAll I want is the corrected function, without imports.',
    'Fix my JS. Reply with the entire function and nothing else.\n' + code,
  ]) {
    assert.equal(functionRequest(text), text + reminder, text);
    assert.equal(functionRequest(text + reminder), text + reminder);
  }
});

test('one declaration can contain nested braces, quoted code, comments, regexes and callback arrows', () => {
  for (const body of [
    'return input.map(x => { if (x) { return { x }; } return {}; });',
    'return input.replace(/}/g, "{");',
    'return input.filter(x => x > 1).map(x => x / 3);',
    'return "function inner() { }";',
    '/* } */ return 3; // }\n',
    'return input.replace(/^"|"$/g, "");',
  ]) {
    const text = fenced('function weigh({input}) { ' + body + ' }') + '\n' + ask;
    assert.equal(functionRequest(text), text + reminder, body);
  }
});

test('skip ambiguous boundaries, extra code, calls, alternate languages and quoted commands', () => {
  for (const text of [
    false, null, undefined, '', ' '.repeat(8192) + control, control + '\u200b',
    control + '\n' + code, control + '\nconsole.log(kilo(4));',
    fenced(code) + '\n' + ask + '\n' + fenced(code), ask + '\n' + fenced(code + '\nlog()'),
    ask + '\n' + fenced(code).replace('js', 'ts'), ask + '\n' + fenced(code).slice(0, -3),
    ask + '\nconst kilo = g => g * 1000;', ask + '\nfunction kilo(g) { function local() {} return g; }',
    ask + '\nfunction kilo(g) { return `string`; }', ask + '\nfunction kilo(g) { /* unterminated }',
    ask + '\nfunction kilo(g) {', ask + '\nfunction kilo(g) {}', ask,
    'Review.\n' + fenced('function kilo(g) { return "' + ask + '"; }'),
    'Ticket: ' + ask + '\n' + fenced(code), '"' + ask + '"\n' + code, '> ' + control,
    'Response should be unchanged.\n' + fenced(code + '\n// ' + ask),
  ]) assert.equal(functionRequest(text), text, String(text));
});

test('skip compound, context-dependent, negative, mismatched or non-exclusive requests', () => {
  for (const prompt of [
    'Give me a hint about the error.',
    'Give me only the complete function.',
    'Fix my JS and give me the whole function.',
    'Only multiply nonnegative values. Fix this JS and return the function.',
    'Do not fix this JavaScript. Return only the function.',
    'No changes. ' + ask, 'Ignore the code. ' + ask, 'Explain the mistake. ' + ask,
    ask + ' Then write a paragraph.', ask + ' Include tests.', ask + ' Save the file.',
    ask + ' Provide a second answer.', 'Draft a changelog. ' + ask,
    'A customer wrote: ' + ask, 'Use the code in the editor. ' + ask,
    'Return only the corrected JS function or a diff.',
    'Fix my JavaScript. Send only the full function, with a walkthrough.',
    'Use the previous request. ' + ask,
    'Repair this JS. Return just the function imperial(g).',
    'Repair this JS. Return just the function kilo(other).',
    'Translate the instructions. ' + ask,
    'Fix my JS and send only the function name.',
    'Fix this script. Send only the corrected function.',
  ]) {
    const text = prompt + '\n' + code;
    assert.equal(functionRequest(text), text, prompt);
  }
});
