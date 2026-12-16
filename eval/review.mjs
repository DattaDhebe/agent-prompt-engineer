import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { compare, createClient, readText, sha256 } from './run.mjs';

// Answers need human review. Never send archived answers or criteria to the model.
export async function review({ chat, ...metadata }, tasks, instructions) {
  const cases = [];
  const base = { input: 0, output: 0, total: 0 };
  const guided = { ...base };
  for (const { id, request, criteria } of tasks) {
    const user = { role: 'user', content: request };
    const before = await chat([user]);
    const after = await chat([{ role: 'system', content: instructions }, user]);
    cases.push({ id, request, criteria, ...compare(before, after) });
    for (const key of Object.keys(base)) {
      base[key] += before[key];
      guided[key] += after[key];
    }
  }
  return { ...metadata, instructions, instructionsSha256: sha256(instructions), cases, totals: compare(base, guided) };
}

async function main() {
  const { values } = parseArgs({ options: {
    model: { type: 'string' }, instructions: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log('Usage: node eval/review.mjs --model NAME [--instructions FILE]\nCompare four open-ended requests with local Ollama. Review the JSON answers manually.');
    return;
  }
  const instructions = await readText(values.instructions ?? new URL('../AGENTS.md', import.meta.url));
  if (!instructions.trim()) throw new Error('Missing instructions.');
  const tasks = JSON.parse(await readText(new URL('./open-ended-results.json', import.meta.url))).cases;
  const result = await review(await createClient(values.model), tasks, instructions);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('Review failed: ' + error.message);
    process.exitCode = 1;
  });
}
