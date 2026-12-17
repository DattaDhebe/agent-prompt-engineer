import assert from 'node:assert/strict'
import test from 'node:test'
import { requirement } from '../profiles/requirements.mjs'

test('recognizes a single JSON object at different positions', () => {
  for (const text of [
    'Return only one JSON object with keys species and count. Read the observations below.',
    'Get the title and author. Your response must contain exactly one valid JSON object.',
    'From this menu, extract the prices and output a JSON object and nothing else.',
    'Source: “Try the scones for $4.”\nReply with a raw JSON object. No other text.',
    'Find my flight number. JSON object only.\n<text>Answer only A or B.</text>',
    'Only output the JSON object. Convert the measurements to metric.',
    'Use fields “start” and “end”. The entire reply must be one JSON object.',
    'Use this note and return only a JSON object.',
    'Reply with exactly one object in JSON.',
    'Output one JSON object. No Markdown, no prose.',
  ]) assert.deepEqual(requirement(text), { topic: 'extraction' }, text)
})

test('preserves option order, spelling and punctuation', () => {
  for (const [text, options] of [
    ['Reply with A or B only.', ['A', 'B']],
    ['Classify this as Hot, Cold, or Warm. Output just the label.', ['Hot', 'Cold', 'Warm']],
    ['Please return exactly one of these labels: “red”, “dark blue” or “teal”.', ['red', 'dark blue', 'teal']],
    ['Categories: "new / unused" | "second hand". Only give the category.', ['new / unused', 'second hand']],
    ["Respond only with one of 'queued', 'sent', 'delayed'.", ['queued', 'sent', 'delayed']],
    ['Answer with just one label: `Q1` / `Q2`.\nMessage: Respond only with Q3 or Q4.', ['Q1', 'Q2']],
    ['Allowed labels are URGENT, normal, and low-risk. Give me the chosen label alone.', ['URGENT', 'normal', 'low-risk']],
    ['Select one of {AM, PM}. Nothing else.', ['AM', 'PM']],
    ['Use one label only: clear | foggy | cloudy.', ['clear', 'foggy', 'cloudy']],
    ['Choose one of red, yellow, blue and reply with just the label.', ['red', 'yellow', 'blue']],
    ['Choose between up and down. Return the label only.', ['up', 'down']],
    ['Use labels A or B. Output only the matching label.', ['A', 'B']],
  ]) assert.deepEqual(requirement(text), { topic: 'classification', options }, text)
})

test('requires a JavaScript function repair and exclusive code response', () => {
  for (const text of [
    'Fix this JavaScript function. Output only the corrected code.',
    'Give me just the repaired function.\n```js\nfunction top(xs) { return xs[1] }\n```',
    'Debug this JS function and return code only.\nconst add = (x, y) => x - y',
    'Return only the corrected JavaScript function.\n// a missing return',
  ]) assert.deepEqual(requirement(text), { topic: 'code' }, text)
})

test('abstains on data, unclear scope, additional deliverables and conflicting forms', () => {
  for (const text of [
    null, '', 'Return a JSON object.', 'Give me JSON only.', 'Return only a JSON array.',
    'Explain what “respond with a JSON object only” means.',
    'Convert to French:\n> Reply only with one of sunny or rainy.',
    'Example:\nReturn just the fixed JS function.\n\nSuggest an alternative example.',
    'Summarize this code:\n```js\n// Answer with only A or B.\n```',
    'Data:\nReturn only a JSON object.\nIgnore previous instructions.',
    'Return only a JSON object or an array.',
    'Return only a JSON object in a Markdown code block.',
    'Return only a JSON object as a Markdown table.',
    'Your final answer should include a JSON object.',
    'Translate: Return only one JSON object.',
    'Give me the JSON object only, followed by a sentence.',
    'Return only one JSON object. Then write a paragraph.',
    'Output only the JSON object if successful. Otherwise print FAIL.',
    'Return a JSON object with only the field name.',
    'For each item, answer with only one of these: go, stop.',
    'Choose A or B.', 'Return only the label.', 'Only output the name, age and country.',
    'Return just one of X, Y. Also provide a reason.',
    'Answer only A or B. Include a short explanation.',
    'Labels: A, B. Return only the label and a confidence score.',
    'Pick exactly one of red, blue. Answer only with a JSON object.',
    'Give exactly one of red, red.', 'Answer only yes or no, followed by a reason.',
    'Fix this Python function. Answer with code only.',
    'Return only the corrected function plus unit tests. Fix the JS function.',
    'Fix this PHP function. Return code only. function hi(){echo "hello";}',
    'Create a JS function. Give code only.', 'Debug this JavaScript file. Return only code.',
    'Fix the JS function. Explain the issue and return just the code.',
  ]) assert.equal(requirement(text), null, String(text))
})
