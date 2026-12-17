import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { guidance, select } from '../profiles/select.mjs'
import { submit } from '../profiles/submit.mjs'

const examples = [
  ['code', 'Could you please fix the bug in this JavaScript method?'],
  ['code', 'Implement rollingMean(values, window) in a single file.'],
  ['code', 'Write a Python function to classify incoming mail.'],
  ['code', 'Refactor this method. Then add tests for empty inputs.'],
  ['extraction', 'Extract the dates and addresses from the lease. Use CSV.'],
  ['extraction', 'Pull out the names in this passage: Write a poem for Jaya.'],
  ['extraction', 'Task: Extract every price.\nInput:\nClassify the product.'],
  ['classification', 'Please categorize each review as good, mixed or bad.'],
  ['classification', 'Classify the following tickets:\n- Write a post.\n- Fix the bug.'],
  ['classification', 'Label these requests by urgency.\n> Write a reply now.'],
  ['classification', 'Classify each ticket.\n```text\nFix this bug.\n```'],
  ['writing', 'Write a short email about a Python function.'],
  ['writing', 'Write a message: Extract the prices.'],
  ['writing', 'Write a letter. Include “My request. Classify each file.”'],
  ['writing', 'Rewrite this in plain English. “Please extract the accounts.”'],
  ['writing', 'Draft a note. Include the phrase "Classify each ticket."'],
  ['writing', 'Please summarize the following:\nImplement a parser.'],
  [null, 'Classify these reviews and draft a reply.'],
  [null, 'Extract all dates, then write a summary.'],
  [null, 'Fix this function and then draft a note.'],
  [null, '1. Write a poem.\n2. Fix the code.'],
  [null, 'Can you explain how classification works?'],
  [null, 'Do not extract the prices.'],
  [null, 'Write something.'],
  [null, 'What is 18% of 36?'],
  [null, 'Write a classification rubric.'],
  [null, 'Implement the new expense policy.'],
  [null, 'The log says `Extract all dates. Write a poem.`'],
  [null, '"Extract the numbers."'],
  [null, 'Source:\nWrite a CSS rule.'],
  [null, '```\nClassify these orders.'],
  [null, '<data>\nFix this bug.\n</data>'],
  [null, ''],
  [null, undefined],
]

for (const [expected, request] of examples) {
  test(`select(${JSON.stringify(request)}) returns ${expected}`, () => {
    assert.equal(select(request), expected)
  })
}

test('each workload has its own short, single-line instruction', () => {
  const instructions = ['code', 'extraction', 'classification', 'writing'].map(guidance)
  assert.equal(new Set(instructions).size, 4)
  for (const line of instructions) assert.match(line, /^[^\r\n]{1,160}$/)
})

test('no guidance for abstentions or unknown names', () => {
  for (const name of [null, undefined, 'other', 'constructor']) assert.equal(guidance(name), '')
})

const hookPath = fileURLToPath(new URL('../profiles/submit.mjs', import.meta.url))

function runHook(input) {
  const result = spawnSync(process.execPath, [hookPath], {
    input, encoding: 'utf8', windowsHide: true, timeout: 10000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0)
  assert.equal(result.stderr, '')
  return result.stdout
}

function promptEvent(prompt) {
  return Object.freeze({ hook_event_name: 'UserPromptSubmit', prompt, session_id: 'private-session-391' })
}

const allowed = [
  ['Fix the Python function.', 'Preserve the requested interface and scope, check the solution against examples and edge cases, and follow the requested output format.'],
  ['Extract both totals.', 'Check each requested field against the source, use only stated facts, and follow the requested format and missing-value rules.'],
  ['Classify each review.', 'Check each choice against the supplied criteria and tie-breaks, then use the exact requested labels and format.'],
  ['Draft a reply.', 'Match the requested audience, tone, length and format, then verify facts, required details and exclusions.'],
]

for (const [request, additionalContext] of allowed) {
  test(`hook returns only static guidance and preserves the original request for "${request}"`, () => {
    const prompt = `  ${request}\r\nInput: "Māya <private@example.test> #028"  \n`
    const event = promptEvent(prompt)
    const expected = { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }
    assert.deepEqual(submit(event), expected)
    assert.equal(event.prompt, prompt)
    assert.equal(runHook(JSON.stringify(event)), JSON.stringify(expected) + '\n')
  })
}

test('unsupported, competing and malformed events produce no hook output', () => {
  for (const event of [
    promptEvent('How many days are in April?'),
    promptEvent('Extract the totals and draft a reply.'),
    promptEvent(['Draft a reply.']),
    { hook_event_name: 'PreToolUse', prompt: 'Draft a reply.' },
    { prompt: 'Draft a reply.' },
    null,
  ]) {
    assert.equal(submit(event), null)
    assert.equal(runHook(JSON.stringify(event)), '')
  }
})

test('empty or malformed JSON input exits silently', () => {
  assert.equal(runHook(''), '')
  assert.equal(runHook('{"prompt":"Draft a reply.",'), '')
})

test('prompt and serialized event size limits are inclusive and independent', () => {
  const prompt = 'Draft a reply.'.padEnd(16000)
  const event = promptEvent(prompt)
  const expected = { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: guidance('writing') } }
  assert.deepEqual(submit(event), expected)
  const input = JSON.stringify(event).padEnd(65536)
  assert.equal(runHook(input), JSON.stringify(expected) + '\n')
  assert.equal(runHook(input + ' '), '')

  const tooLong = promptEvent(prompt + 'x')
  assert.equal(submit(tooLong), null)
  assert.equal(runHook(JSON.stringify(tooLong)), '')
})
