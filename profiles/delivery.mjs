import { jsonObject } from './json-object.mjs';

// Only change delivery for explicit whole-answer contracts. Data or an
// example containing the words "JSON object" isn't permission to unwrap it.
export function wantsObject(request) {
  if (typeof request !== 'string' || !request.trim() || request.length > 16000) return false;
  const prefix = request.trim().split(/(?:\n|\b(?:input|text|data|source|message|note|record|ticket|email|document|passage):)/i)[0];
  const directive = prefix.split(/[`"'“‘]/u)[0].replace(/[ \t]+/g, ' ');
  if (/\b(?:example|sample|template|prompt|script|function|code|tutorial|schema|explain|discuss|compare|translate|demonstrate|instead|never|except|then|afterwards|also|plus|or|rather|unless|if|multiple|two|each|per)\b/i.test(directive)) return false;
  const restrictions = request.replace(/\b(?:no|without|do not (?:use|include)) (?:any )?(?:markdown|code fences?|backticks?|explanations?|commentary|prose|extra text)\b/gi, '');
  if (/```|\b(?:do not|don['’]t|not|never|instead|markdown|fenced?|backticks?|array|jsonl|ndjson|yaml|csv|then|also|plus|explain|explanation|commentary|followed by|as well|additional|separate|outside|wrap|before|after|append|prefix|suffix)\b/i.test(restrictions)) return false;
  const match = /^(?:please )?(?:return|output|give me|send|provide|respond with|reply with|print|emit|produce) ((?:(?:just|only|exactly) )?(?:(?:a|one|a single) )?(?:(?:raw|bare|plain|valid|single) ){0,2}json object(?: only)?)\b/i.exec(directive);
  if (!match || !/\b(?:only|just|exactly|raw|bare|plain)\b/i.test(match[1])) return false;
  return !/\b(?:and|or|then|but|also|plus|with) (?:a |an |the )?(?:include|give|add|provide|show|list|write|return|output|describe|summari[sz]e|summary|paragraph|sentence|note|table|second)\b/i.test(request);
}

export function deliverObject(request, answer) {
  return wantsObject(request) ? jsonObject(answer) : answer;
}
