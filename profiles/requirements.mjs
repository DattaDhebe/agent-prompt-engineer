// Keep quoted labels available to the list parser without interpreting their contents.
function instructions(request, literals) {
  const hide = (_, a, b, c, d) => '§' + (literals.push(a ?? b ?? c ?? d) - 1) + '§'
  return request
    .replace(/§/g, ' ')
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, '\n')
    .replace(/<(data|input|source|text|document|example)\b[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(/^[ \t]*>.*$/gm, '')
    .replace(/^[ \t]*(?:input|source|data|text|document|message|review|email|example|sample)(?: text)? *: *(?:(?:\r?\n[^\r\n]+)+|.*)/gim, '')
    .replace(/"((?:\\.|[^"\\])*)"|“([^”]*)”|`([^`\n]*)`|(?<!\w)['‘]([^'’\n]*)['’](?!\w)/g,
      hide)
    .replace(/\*\*/g, '')
    .replace(/[\t ]+/g, ' ')
    .split(/(?:[.!?;](?=\s|$)|\n)+/)
    .flatMap(line => line.split(nextCommand))
    .map(s => s.trim().replace(/^[-*#]+\s*/, ''))
    .filter(Boolean)
}

function choices(list, literals, direct = false) {
  const items = list.trim().replace(/^[([{]\s*|\s*[)\]}]$/g, '')
    .split(/\s*(?:[,/|](?:\s*(?:or|and)\b)?| +or +)\s*/i)
  if (items.length < 2) return null
  const options = items.map(item => {
    const quoted = /^§(\d+)§$/.exec(item)
    if (quoted) return literals[quoted[1]]
    if (direct && item.includes(' ')) return
    if (/^[\p{L}\p{N}_+.-]+(?: [\p{L}\p{N}_+.-]+){0,2}$/u.test(item)) return item
  })
  if (options.some(x => !x || x !== x.trim() || /[\r\n]/.test(x))) return null
  return new Set(options).size === options.length ? options : null
}

const actions = 'return|reply|respond|answer|output|print|emit|provide|produce|give(?: me)?|send(?: back)?|say|write|format|choose|pick|select|use|I need|I want'
const nextCommand = new RegExp(',? (?:and |then )(?=(?:only |just |solely )?(?:' + actions + ')\\b)', 'i')
const command = new RegExp('(?:^|, |\\bplease )(?:(only|just|solely) )?(?:' + actions + ')(?: format)?\\b *:? *', 'i')
const reply = /^(?:(?:your|the) )?(?:(entire|whole|only|sole) |final )?(?:response|answer|reply|output) (?:must|should|can only) (?:be|contain|consist of|include) /i
const prefix = /^(?:(?:with|as|in|using|only|just|solely|exactly|strictly|nothing but|a(?! or\b)|an|the|one(?! of\b)|single|raw|plain|valid|bare|unformatted|result as) )+/i
const exclusive = /\b(?:only|just|solely|exactly|strictly|nothing but)\b/i
const suffix = /,? (?:only|alone|and nothing else|nothing else|without (?:any )?(?:other |extra )?(?:text|prose|commentary|explanation))(?=$|[:,]|\s+with\b)/i
const noExtra = /(?:^|, )(?:nothing else|no (?:other|additional|extra|surrounding|explanatory) (?:text|output|prose)|no (?:prose|commentary|explanations?)\b)/i
const label = /^(?:chosen |selected |correct |matching |class |classification )?(?:label|category|class|tag|option|choice|word|token|value|answer|verdict)\b/i
const listIntro = /\b(?:one of|(?:label|category|class|tag|option|choice|value) (?:from|among)|(?:classify|categorize|label) .+? (?:as|into))\b/i
const listHeader = /\b(?:labels|categories|classes|choices|options|tags|values) *(?:are\b|[:=]|(?=[([{]))/i
const listPrefix = /^ *(?:the |these )?(?:following )?(?:(?:labels|categories|classes|choices|options|values|tags)\b)? *:? */i

function optionsIn(target, verb, literals) {
  const intro = listHeader.exec(target) ?? listIntro.exec(target)
  if (intro) {
    const list = target.slice(intro.index + intro[0].length)
    return choices(list.replace(listPrefix, ''), literals)
  }
  if (label.test(target)) return choices(target.replace(label, '').replace(/^ *[:=] */, ''), literals)
  if (!verb) return
  if (/^between /i.test(target)) return choices(target.slice(8).replace(/ and /i, ' or '), literals)
  if (/ or |[|/]/i.test(target)) return choices(target.replace(/^labels? /i, ''), literals, true)
}

const objectForm = /^(?:json object|object in json|json(?= with (?:the )?(?:keys|fields)))\b/i
const codeForm = /^(?:(?:fixed|repaired|corrected|patched|updated|working|revised) )?(?:(?:javascript|js) )?(?:function|code)\b/i
const continuation = /^(?:$|[,:({]| (?:with|including|that|having|containing|using|matching|from|for|of|like|below|where|whose)\b)/i

// Check for extra deliverables at clause boundaries so "no explanation" stays valid.
const additionalAction = /^(?:explain|justify|describe|summarize|show (?:your|the) work)\b/i
const additionalOutput = /^(?:(?:include|add|give|provide|write|print|return) )?(?:a |an |your )?(?:short |brief |separate |unit )?(?:explanation|rationale|reason|summary|confidence|sentence|tests?|paragraph)\b/i
const conflict = /\b(?:for each|one per|one for every|per (?:row|item|line|record)|otherwise|followed by|(?:in|inside|using|as) (?:a )?(?:markdown )?(?:code blocks?|fences?|markdown))\b/i

function competingOutput(line) {
  if (conflict.test(line)) return true
  return line.split(/\b(?:and|then|plus|also) /i).some(part =>
    additionalAction.test(part) || additionalOutput.test(part))
}

export function requirement(request) {
  if (typeof request !== 'string') return null
  const literals = []
  const lines = instructions(request, literals)
  const plain = lines.some(line => noExtra.test(line))
  const topics = new Set()
  const sets = new Map()

  for (const line of lines) {
    if (competingOutput(line)) return null

    const verb = reply.exec(line) ?? command.exec(line)
    const tail = verb ? line.slice(verb.index + verb[0].length) : line
    const modifiers = prefix.exec(tail)?.[0] ?? ''
    const body = tail.slice(modifiers.length)
    const target = body.replace(suffix, '')
    const alone = verb?.[1] || exclusive.test(modifiers) || body !== target || (verb && plain)
    const object = objectForm.exec(target)
    const code = codeForm.exec(target)
    if (alone && (object || code)) {
      if (!continuation.test(target.slice((object || code)[0].length))) return null
      topics.add(object ? 'extraction' : 'code')
    }

    const options = !object && !code && optionsIn(target, verb, literals)
    if (options) sets.set(JSON.stringify(options), options)
    if (alone && (label.test(target) || options)) topics.add('classification')
  }

  if (topics.size !== 1) return null
  const [topic] = topics
  if (topic === 'classification') {
    if (sets.size !== 1) return null
    return { topic, options: sets.values().next().value }
  }
  if (topic === 'code') {
    const task = lines.join(' ')
    const syntax = /\bfunction\s*\w*\s*\([^)]*\)\s*\{|\b(?:const|let|var) +\w+ *= *[^\n;]+=>/.test(request)
    if (!/\b(?:fix|repair|correct|debug|patch)(?:ed|ing)?\b/i.test(task)) return null
    if (!syntax && !/\bfunction\b/i.test(task)) return null
    if (!/\b(?:javascript|js)\b/i.test(request)) return null
  }
  return { topic }
}
