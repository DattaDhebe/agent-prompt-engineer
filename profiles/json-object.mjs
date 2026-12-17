import { pathToFileURL } from 'node:url';

// Use only when the consumer already requires one raw JSON object. Keep the
// original characters, including number precision, key order and escape sequences.
export function jsonObject(answer) {
  const match = /^[ \t\r\n]*```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t\r\n]*$/i.exec(answer);
  if (!match) return answer;
  const body = match[1];
  try {
    const value = JSON.parse(body);
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) return body;
  } catch {
    // Leave malformed or ambiguous responses available to the original consumer.
  }
  return answer;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const original = Buffer.concat(chunks);
  const text = original.toString('utf8');
  process.stdout.write(original.equals(Buffer.from(text)) ? jsonObject(text) : original);
}
