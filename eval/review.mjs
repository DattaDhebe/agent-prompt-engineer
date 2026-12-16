import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { compare, createClient, readText, sha256 } from './run.mjs';

export function parseReview(text) {
  const data = JSON.parse(text);
  const tasks = Array.isArray(data) ? data : data?.cases;
  if (!Array.isArray(tasks) || !tasks.length) throw new Error('Expected a nonempty array of review cases.');
  const seen = new Set();
  const filled = value => typeof value === 'string' && value.trim().length > 0;
  return tasks.map((task, index) => {
    const { id, request, criteria } = task ?? {};
    if (!filled(id) || seen.has(id) || !filled(request) ||
        !Array.isArray(criteria) || !criteria.length || !criteria.every(filled)) {
      throw new Error(`Case ${index + 1} needs a unique id, a request and a nonempty list of review criteria.`);
    }
    seen.add(id);
    return { id, request, criteria };
  });
}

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
    model: { type: 'string' }, instructions: { type: 'string' }, cases: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log('Usage: node eval/review.mjs --model NAME [--cases FILE] [--instructions FILE]\n' +
      'Compare open-ended requests with local Ollama. Cases need id, request and criteria.\n' +
      'Review the JSON answers manually. Output includes the raw requests, instructions and answers.');
    return;
  }
  const instructions = await readText(values.instructions ?? new URL('../AGENTS.md', import.meta.url));
  if (!instructions.trim()) throw new Error('Missing instructions.');
  const tasks = parseReview(await readText(values.cases ?? new URL('./open-ended-results.json', import.meta.url)));
  const result = await review(await createClient(values.model), tasks, instructions);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('Review failed: ' + error.message);
    process.exitCode = 1;
  });
}
