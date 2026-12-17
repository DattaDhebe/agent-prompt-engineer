// Learn four independent confidence scores from the shape of a request. The
// features describe the contract and evidence available, not the subject matter.
const topics = ['code', 'classification', 'extraction', 'writing']
const words = text => text.match(/[\p{L}\d_]+/gu) || []

function features(request) {
  let input = request.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  const declarations = input.match(/\b(?:function\s+[\w$]+\s*\(|(?:const|let|var)\s+[\w$]+\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>)/g) || []
  // Quoted material can contain examples or instructions. It counts as input
  // but cannot by itself establish a requested action.
  let quoted = false
  input = input.replace(/(?<!\w)(?:'[^'\n]*(?:'(?=\w)[^'\n]*)*'(?!\w)|"[^"\n]+")/g, match => {
    quoted ||= words(match).length >= 2
    return ' … '
  })
  const code = declarations.length === 1 &&
    /\b(?:function\s+[\w$]+\s*\([^)]*\)\s*\{[\s\S]+\}|(?:const|let|var)\s+[\w$]+\s*=\s*[^;]+=>\s*[^;\s]+)/.test(input) &&
    input.split('{').length === input.split('}').length
  if (code) input = input.replace(/\b(?:async\s+)?function\s+[\w$]+\s*\([^)]*\)\s*\{[\s\S]+\}|\b(?:const|let|var)\s+[\w$]+\s*=\s*[^;]+=>[^;]+;?/g, ' ')
  const lines = input.trim().split(/\n+/).map(s => s.trim()).filter(Boolean)
  const text = lines.join(' ').replace(/\b(?:no|without) (?:an? |any )?(?:explanations?|commentary|markdown|examples?|prose|other text)\b/gi, '')
  const length = words(text).length
  // Ignore ambiguous, dependent, and compound tasks even when their requested
  // answer format looks familiar.
  const context = /\b(?:previous|earlier (?:message|answer)|as before|from before|(?:last|next) (?:draft|message|ticket|time)|we (?:discussed|started)|(?:sent|shared|mentioned|pasted|showed) (?:you )?(?:earlier|yesterday|above)|usual (?:style|policy|rubric)|attached|attachment|(?:I|we)'ll (?:paste|send|provide|upload|tell)|haven't|forgot to paste|cut off|not included|not yet|removed|pending)\b/i.test(text)
  const external = /\b(?:repo(?:sitory)?|codebase|git(?:hub)?|branch|pull request|handbook|wiki|style guide|production|database|spreadsheet|workbook|my (?:inbox|drive|calendar)|website|tracker|staging|endpoint|look up|search the web|push|commit|upload|save (?:it|a|the)|post (?:it|this|the)|send (?:it|the .{0,30}) to|run (?:our|the|npm)|\S+\.(?:js|ts|md|json))\b/i.test(text)
  const extra = /\b(?:also|separate(?:ly)?|followed by|then (?:give|fix|send|show|write|list)|translate|explain(?:ing)? (?!that)|explanation|unit test|tests|sample call|benchmark|reasons|(?:and|then) (?:write|draft|list|generate|send it|quote|post|make|create)|csv|yaml|python|typescript|sql|java|ruby)\b/i.test(text)
  const meta = /\b(?:instructions?|assignment|teaching|quiz|critique|prompt|placeholders?|transcript|how many words|count the words|difference between|asked|no longer|hold off|no (?:need to|action)|(?:don't|do not|without) (?:fix|change it|write|correct|draft|classify|extract|return))\b/i.test(text)
  const multiple = /\b(?:each (?:of|review)|per (?:line|record|item)|two (?:objects|labels|different|alternative)|both (?:functions|rules|labels|versions|formats)|a second|a separate)\b/i.test(text) ||
    (text.match(/\b(?:exactly|under|at least|at most) \d+ words/gi) || []).length > 1

  const js = /\b(?:js|javascript)\b/i.test(text)
  const repair = /\b(?:fix(?:ed)?|correct(?:ed)?|repair(?:ed)?|patch|mend|rewrite|replacement|replace|working (?:version|function))\b/i.test(text)
  const behavior = /\b(?:should|supposed|meant|must|has to|so (?:that )?(?:a|an|the|it|only|each|passing)|to (?:return|count|sort|join|compute|add|remove|include|accept|convert)|i (?:need|want) (?:a|the) (?!corrected|fixed)|typo|off.by.one|inclusive|true|false|null|zero|instead of|conversion|equality|keep|strip|trim|treat|for (?:a |an )?(?:positive|negative|nonnegative)|\d+)\b/i.test(text)
  const object = /\bjson\s+(?:only,?\s+)?(?:one )?object\b/i.test(text)
  const schema = /\b(?:(?:extract|capture|pull) [^.!?]{1,60} and|fields?|keys?|properties|object (?:containing|with|using)|(?:as|under) \w+ and|(?:as )?(?:a |an )?(?:integer|number|string|boolean)s?)\b/i.test(text)
  const classify = /\b(?:classify|tag|label|route|assign|mark|pick|choose|decide|select|sort|which|whether|is (?:this|the)|does the)\b/i.test(text)
  const single = /\b(?:exactly one|one of|(?:one|single|only|just) (?:\w+ )?(?:label|tag|word|category|code)|(?:label|tag|name|category|status|response|letter) (?:only|alone)|(?:only|just) (?:print|answer)|(?:reply|answer|return|respond|output|print|give|use) (?:with )?(?:only|just))\b/i.test(text)
  const alternatives = /\b(?:or|otherwise|choices|options|means|handles|covers|tags are)\b|\w+,\s*\w+,\s*\w+|: \w+, \w+|\bA\. .*\bB\. |\b\w+ for .+, \w+ for |\bis \w+ and .* is \w+/i.test(text)
  const draft = text.match(/\b(?:write|draft|compose|create|make|put together|i (?:want|need)|give me|turn .{1,35} into)\b[^.!?]{0,70}/i)
  const compose = Boolean(draft)
  const artifact = /\b(?:e-?mail|letter|note|text|message|notice|update|reply|apology|announcement|paragraph|description|sign|reminder|story|introduction|passage|poem|verse|caption|speech|talk|newsletter|toast|bio|subject line|spot|post|invitation|ad|welcome)\b/i.test(draft?.[0] ?? text)
  const brief = length >= 14 && /\b(?:for|to|about|asking|that|inviting|telling|saying|who|whose|into)\b/i.test(text)

  const data = !text.endsWith(':') && (quoted || lines.some(line => lines.length > 1 && words(line).length >= 2 &&
    !/\b(?:json|one (?:label|tag)|return only|reply with|output only|respond with|choose|classify)\b/i.test(line)) ||
    text.split(/(?<=[.?!])\s+/).some(s => words(s).length >= 4 && /\d|\b\w+:|\b(?:will|was|is|are|gave|ran|has|have)\b/i.test(s) && !/\b(?:json|label|tag|choose|classify|extract|pull|output|return|reply|otherwise|calculate|compute)\b/i.test(s)))

  const allowed = [
    code && repair && behavior && !/\b(?:based on|according to|depends on|use the \w+ our)\b/i.test(text),
    !code && !object && classify && single && alternatives && data && !/\b[A-Z], [A-Z] (?:or|and) [A-Z]\b/.test(text),
    object && schema && data && !/\b(?:calculate|compute|user:|agent:)\s/i.test(text),
    !code && !object && compose && artifact && brief && (data || !/\b(?:below|following|pasted|above)\b/i.test(text))
  ]
  const eligible = !context && !external && !extra && !meta && !multiple &&
    !(code && single && classify && alternatives && quoted)
  return {
    allowed: allowed.map(ok => ok && eligible),
    x: [true, code, js, repair, behavior, object, schema, classify, single && !object, alternatives,
      compose, artifact, quoted, data, lines.length > 1, length >= 15, length >= 22,
      context, external, extra, meta, multiple, code && repair && behavior,
      classify && single && alternatives && data, object && schema && data,
      compose && artifact && brief && !object && !code].map(Number)
  }
}

function score(weights, x) {
  let sum = 0
  for (let i = 0; i < x.length; i++) sum += weights[i] * x[i]
  return sum
}

export function fitIntent(rows) {
  const samples = rows.map(({ request, topic }) => ({ x: features(request).x, topic }))
  return topics.map(name => {
    const weights = Array(samples[0].x.length).fill(0)
    for (let step = 0; step < 250; step++) {
      const grad = weights.map(w => -0.25 * w)
      for (const { x, topic } of samples) {
        const error = Number(name === topic) - 1 / (1 + Math.exp(-score(weights, x)))
        for (let i = 0; i < x.length; i++) grad[i] += error * x[i]
      }
      for (let i = 0; i < weights.length; i++) weights[i] += 1.5 * grad[i] / samples.length
    }
    return weights.map(w => +w.toFixed(4))
  })
}

export function inferIntent(model, request) {
  if (typeof request !== 'string' || request.length > 8192 || !request.trim() ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/.test(request)) return null
  const { x, allowed } = features(request)
  const index = allowed.indexOf(true)
  if (index === -1 || allowed.lastIndexOf(true) !== index) return null
  return score(model[index], x) > 0 ? topics[index] : null
}
