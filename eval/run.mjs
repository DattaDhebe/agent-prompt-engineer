import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const usage = `Usage: node eval/run.mjs --model NAME [--cases FILE] [--instructions FILE] [--json]

Compare a request alone with the same request plus system instructions.
Use a model already installed in Ollama on 127.0.0.1:11434 (see ollama list).
Defaults: eval/cases.json and AGENTS.md, resolved relative to the repository.
--json includes raw model answers. Review them before sharing the report.
Positive savings mean fewer total tokens. Always compare correctness too.`;

const settings = {
  stream: false, think: false, truncate: false, shift: false,
  options: { temperature: 0, seed: 42, num_ctx: 4096, num_predict: -1 },
};

export const sha256 = text => createHash('sha256').update(text).digest('hex');
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

export async function readText(path) {
  // Send and hash the same text on Windows and Unix checkouts.
  return (await readFile(path, 'utf8')).replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
}

export function parseCases(text) {
  const cases = JSON.parse(text);
  if (!Array.isArray(cases) || !cases.length) throw new Error('Expected a nonempty JSON array of cases.');
  const ids = new Set();
  for (const [index, item] of cases.entries()) {
    const { id, request, expected } = item ?? {};
    const validExpected = typeof expected === 'string' ||
      (expected !== null && typeof expected === 'object' && !Array.isArray(expected));
    if (!nonempty(id) || ids.has(id) || !nonempty(request) || !validExpected) {
      throw new Error(`Case ${index + 1} requires a unique id, a request and a string or object expected value.`);
    }
    ids.add(id);
  }
  return cases;
}

export function matches(response, expected) {
  if (typeof expected === 'string') return response.trim() === expected.trim();
  try {
    return isDeepStrictEqual(JSON.parse(response), expected);
  } catch {
    return false;
  }
}

async function ollama(endpoint, body) {
  const url = 'http://127.0.0.1:11434/api/' + endpoint;
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(300_000),
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

async function chat(model, messages) {
  const data = await ollama('chat', { model, messages, ...settings });
  const { message, prompt_eval_count: input, eval_count: output } = data;
  if (data.done !== true || data.done_reason !== 'stop' || typeof message?.content !== 'string') {
    throw new Error(`Incomplete generation (${data.done_reason ?? 'unknown reason'}).`);
  }
  if (![input, output].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Error('Missing or invalid Ollama token counts.');
  }
  if (input + output > settings.options.num_ctx) throw new Error('Context length exceeded.');
  return { response: message.content, input, output, total: input + output };
}

export async function createClient(model) {
  if (!nonempty(model)) throw new Error('Specify --model NAME. See --help for usage.');
  // Only select installed local models. A cloud model can also appear in the tags list.
  const { models } = await ollama('tags');
  const local = models.find(m => m.name === model || m.name === `${model}:latest`);
  if (!local || local.remote_model || local.remote_host || /[:-]cloud$|-cloud:latest$/i.test(local.name)) {
    throw new Error('Choose an installed local model from ollama list.');
  }
  const { version } = await ollama('version');
  return {
    model: local.name, digest: local.digest, ollamaVersion: version, settings,
    chat: messages => chat(local.name, messages),
  };
}

async function answer(send, item, instructions) {
  const messages = [{ role: 'user', content: item.request }];
  if (instructions) messages.unshift({ role: 'system', content: instructions });
  const result = await send(messages);
  return { ...result, correct: matches(result.response, item.expected) };
}

export function compare(baseline, guided) {
  const savedTokens = baseline.total - guided.total;
  const savedPercent = Number((100 * savedTokens / baseline.total).toFixed(2));
  return { baseline, guided, savedTokens, savedPercent };
}

export function sum(rows, side) {
  const totals = { correct: 0, input: 0, output: 0, total: 0 };
  for (const row of rows) {
    for (const key of Object.keys(totals)) totals[key] += Number(row[side][key]);
  }
  return totals;
}

export async function benchmark(model, casesText, instructions) {
  if (!nonempty(instructions)) throw new Error('Missing instructions.');
  const cases = parseCases(casesText);
  const { chat: send, ...metadata } = await createClient(model);
  const rows = [];
  for (const item of cases) {
    try {
      const baseline = await answer(send, item);
      const guided = await answer(send, item, instructions);
      rows.push({ id: item.id, ...compare(baseline, guided) });
    } catch (error) {
      throw new Error(`Case ${item.id}: ${error.message}`, { cause: error });
    }
  }
  return {
    ...metadata,
    instructionsSha256: sha256(instructions), casesSha256: sha256(casesText),
    cases: rows, totals: compare(sum(rows, 'baseline'), sum(rows, 'guided')),
  };
}

export function formatReport({ model, cases, totals }) {
  const describe = side => `${side.input}+${side.output}=${side.total} (${Number(side.correct)})`;
  return [
    `${model} | input+output=total (correct) | negative savings mean overhead`,
    'Case | Baseline | Guided | Tokens saved',
    ...[...cases, { id: `Total for ${cases.length}`, ...totals }].map(row =>
      `${row.id} | ${describe(row.baseline)} | ${describe(row.guided)} | ${row.savedTokens} (${row.savedPercent}%)`),
  ].join('\n');
}

async function main() {
  const { values } = parseArgs({ options: {
    model: { type: 'string' }, cases: { type: 'string' }, instructions: { type: 'string' },
    json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) return console.log(usage);
  if (!values.model) throw new Error('Specify --model NAME. See --help for usage.');
  const cases = await readText(values.cases ?? new URL('./cases.json', import.meta.url));
  const instructions = await readText(values.instructions ?? new URL('../AGENTS.md', import.meta.url));
  const report = await benchmark(values.model, cases, instructions);
  console.log(values.json ? JSON.stringify(report, null, 2) : formatReport(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(`Benchmark failed: ${error.message}`);
    if (error.message.includes('fetch failed')) console.error('Check that Ollama is running on 127.0.0.1:11434.');
    process.exitCode = 1;
  });
}
