import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseGuide, projectTurn, topicOf } from '../profiles/context.mjs'

const requests = {
  code: 'Patch the JavaScript method.',
  classification: 'Which queue should receive this ticket?',
  extraction: 'Convert the totals to JSON.',
  writing: 'Draft a letter to the curator.',
}
const enabled = Object.keys(requests)
const end = '## End optional reference'
const references = {
  code: ['## Optional reference (code)', 'Run unit tests.', end].join('\n'),
  classification: ['## Optional reference (classification)', 'Use queue names.', end].join('\n'),
  extraction: ['## Optional reference (extraction)', 'Keep units.', end].join('\n'),
  writing: ['## Optional reference (writing)', 'Use a salutation.', end].join('\n'),
}
const header = '# Workspace\nKeep names verbatim.  \n'
const middle = '### Always required\nPreserve “é” and tabs.\t'
const footer = '\nConfirm before publishing.\n'
const guide = [header, references.code, references.classification, middle,
  references.extraction, references.writing, footer].join('\n')

for (const [topic, request] of Object.entries(requests)) {
  test(`keep all mandatory text and the complete ${topic} reference`, () => {
    const expected = ['code', 'classification'].includes(topic)
      ? [header, references[topic], middle, footer]
      : [header, middle, references[topic], footer]
    assert.equal(topicOf(request), topic)
    assert.deepEqual(chooseGuide(guide, request, [topic]), { guide: expected.join('\n'), topic })
    assert.deepEqual(chooseGuide(guide, request, enabled.filter(t => t !== topic)), { guide, topic: null })
  })
}

test('ambiguous, mixed and guide-related requests keep every reference', () => {
  for (const request of [
    undefined, '', '  ', 'Do it again.', 'Draft it.', 'Extract this.', 'Do not classify this ticket.',
    'Don’t route the item.', 'Never fix that bug.', 'Explain how to fix this bug.',
    'Classify each item and draft a reply.', 'Extract dates. Then fix the code.',
    'Write a note about the previous answer.', 'Debug AGENTS.md.', 'Summarize CLAUDE.md.',
    'Draft a note about the optional reference.', requests.code.padEnd(16001),
  ]) {
    assert.equal(topicOf(request), null, request)
    assert.deepEqual(chooseGuide(guide, request, enabled), { guide, topic: null })
  }
})

test('malformed, repeated, nested or quoted markers invalidate the whole guide', () => {
  const base = [header, references.code, middle, references.writing, footer].join('\n')
  const start = '## Optional reference (classification)'
  for (const extra of [
    end, '## Optional reference (other)', '#' + start,
    ' ' + start, start + '\nunfinished', start + '\n  \n' + end,
    references.code, [start, references.extraction, end].join('\n'),
    '> ' + references.extraction.replaceAll('\n', '\n> '),
    '>> ' + start, '> > ' + start,
    ['```md', references.extraction, '```'].join('\n'), ['~~~', references.extraction, '~~~'].join('\n'),
    '```', '<!-- comment -->',
  ]) {
    const source = base + extra
    assert.deepEqual(chooseGuide(source, requests.code, enabled), { guide: source, topic: null }, extra)
  }
})

test('require a bounded guide with at least two sections including the requested topic', () => {
  for (const source of ['', header, references.code, guide.replace(references.code, ''), guide.padEnd(32769)]) {
    assert.deepEqual(chooseGuide(source, requests.code, enabled), { guide: source, topic: null })
  }
  assert.equal(chooseGuide(guide.padEnd(32768), requests.code.padEnd(16000), enabled).topic, 'code')
})

const prompt = '  Draft a letter to the curator.\r\nInput: “Café”  \n'

function nativePacket(agent, source = guide, request = prompt) {
  const codex = agent === 'codex'
  const type = codex ? 'input_text' : 'text'
  const first = { type, text: `<guide>\n${source}</guide>\n` }
  const document = { type, text: `Unrelated document quoting the guide:\n${guide}` }
  const last = { type, text: request }
  if (codex) return {
    instructions: guide, stream: true,
    input: [
      { role: 'developer', content: [{ type, text: guide }] },
      { role: 'user', content: [first, document] },
      { role: 'user', content: [last] },
    ],
  }
  return {
    system: [{ type, text: guide }], stream: true,
    messages: [{ role: 'user', content: [first, document, last] }],
  }
}

for (const agent of ['codex', 'claude']) {
  test(`${agent} changes only the embedded guide, preserving the request and other copies`, () => {
    const packet = nativePacket(agent)
    const expected = [header, middle, references.writing, footer].join('\n')
    assert.deepEqual(projectTurn(agent, packet, prompt, guide, enabled), { guide: expected, topic: 'writing' })
    assert.deepEqual(packet, nativePacket(agent, expected))
  })

  test(`${agent} leaves a valid turn intact when selection abstains`, () => {
    const request = 'Extract totals and draft a letter.'
    const packet = nativePacket(agent, guide, request)
    assert.deepEqual(projectTurn(agent, packet, request, guide, enabled), { guide, topic: null })
    assert.deepEqual(packet, nativePacket(agent, guide, request))
  })

  test(`${agent} ignores unsupported turns without mutating the packet`, () => {
    function ignored(packet, request = prompt) {
      const before = structuredClone(packet)
      assert.equal(projectTurn(agent, packet, request, guide, enabled), null)
      assert.deepEqual(packet, before)
    }
    ignored({})
    ignored(nativePacket(agent, 'missing'))
    ignored(nativePacket(agent, guide + guide))
    ignored(nativePacket(agent), prompt.trim())
    ignored(nativePacket(agent, guide, prompt + guide), prompt + guide)
    for (const change of [
      messages => messages.push(null),
      messages => messages.push({ role: 'assistant', content: [] }),
      messages => messages.push({ role: 'user', content: [] }),
      messages => { messages.at(-1).content = prompt },
      messages => { messages.at(-1).content.at(-1).type = 'image' },
      messages => { messages.find(m => m.role === 'user').content[0].type = 'file' },
    ]) {
      const packet = nativePacket(agent)
      change(packet.input ?? packet.messages)
      ignored(packet)
    }
  })
}

test('unknown agents cannot project a native packet', () => {
  const packet = nativePacket('codex')
  assert.equal(projectTurn('unknown', packet, prompt, guide, enabled), null)
  assert.deepEqual(packet, nativePacket('codex'))
})
