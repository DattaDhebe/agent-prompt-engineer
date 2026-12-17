const checks = new Map([
  ['code', 'Preserve the requested interface and scope, check the solution against examples and edge cases, and follow the requested output format.'],
  ['extraction', 'Check each requested field against the source, use only stated facts, and follow the requested format and missing-value rules.'],
  ['classification', 'Check each choice against the supplied criteria and tie-breaks, then use the exact requested labels and format.'],
  ['writing', 'Match the requested audience, tone, length and format, then verify facts, required details and exclusions.'],
])

export function guidance(workload) {
  return checks.get(workload) ?? ''
}

function instructions(request) {
  // Ignore examples and stop at the start of an explicitly marked payload.
  return request.toLowerCase()
    .replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, ' ')
    .replace(/^[ \t]*>.*$/gm, ' ')
    .replace(/`[^`\n]*`|"[^"]*"|“[^”]*”|\B'[^'\n]*'\B|‘[^’]*’/g, ' ')
    .replace(/^(?:task|instructions?|request)\s*:\s*/gm, '')
    .replace(/(?:(\b(?:input|source|data|text|message|document|passage|following|example|code|ticket|review)s?)\s*:|^---\s*$|<\w+\b[^>]*>)[\s\S]*/m, '$1')
    .replace(/[^\S\n]+/g, ' ')
    .split(/[.!?;\n]+|,? (?:and |or |then |also )+/)
}

const code = /\b(?:code|function|method|class|bug|tests?|regex|sql|python|javascript|js|typescript|java|bash|rust|golang|html|css|api)\b|\b\w+\(/
const prose = /\b(?:e-?mail|reply|response|letter|note|memo|message|post|article|paragraph|sentence|announcement|summary|description|story|poem|essay|blurb|headline|caption)\b/

function intent(part) {
  const task = part.trim()
    .replace(/^(?:[-*]|\d+\))\s+/, '')
    .replace(/^(?:(?:can|could|would|will) you |i (?:need|want) you to )?(?:please[ ,]+)?/, '')
  if (/^(?:extract|pull out)\b/.test(task)) return 'extraction'
  if (/^(?:classify|categorize|categorise|label|assign (?:a |the )?labels?)\b/.test(task)) return 'classification'
  if (/^(?:debug|refactor)\b/.test(task)) return 'code'
  if (/^(?:draft|compose|summarize|summarise|proofread|rephrase|paraphrase|polish)\b/.test(task)) return 'writing'
  if (!/^(?:write|rewrite|create|build|make|provide|generate|fix|repair|complete|update|add|implement)\b/.test(task)) return null

  // The first named deliverable wins, e.g. an email about a Python function.
  const target = task.split(/\s+/).slice(1, 8).join(' ')
  const software = target.search(code)
  const writing = target.search(prose)
  if (software >= 0 && (writing < 0 || software < writing)) return 'code'
  if (writing >= 0 || task.startsWith('rewrite ')) return 'writing'
  return null
}

export function select(request) {
  if (typeof request !== 'string') return null
  const matches = new Set(instructions(request).map(intent).filter(Boolean))
  return matches.size === 1 ? [...matches][0] : null
}
