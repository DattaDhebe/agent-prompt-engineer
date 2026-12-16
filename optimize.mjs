import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { compare, createClient, matches, parseCases, readText, sha256, sum } from './eval/run.mjs';
import { parseUses, projectUsage } from './eval/budget.mjs';

const usage = `Usage: node optimize.mjs --model NAME [--task FILE] [--uses N] [--rates INPUT,OUTPUT] [--json]

Rewrite a system prompt once, then test both versions with a local Ollama model.
--task   JSON file with prompt, optional fixed rules and labeled examples.
         Defaults to examples/logs.json. Data is sent in a separate user message.
--rates  Optional input and output prices per million tokens, e.g. 1,4.
--uses   Require positive savings after setup over this many future requests.
         With --uses, a rejected rewrite exits with status 2.
--json   Include model responses and the candidate, even if rejected.
No files are changed. Review candidates before use.`;

export const skillPath = new URL('./skills/agent-prompt-engineer/SKILL.md', import.meta.url);
const rewrite = 'Minimize this system prompt. Write one short paragraph, no introduction. Keep exact strings and all conditions. Data arrives separately.';

export function parseExamples(examples) {
  if (!Array.isArray(examples) || !examples.length) throw new Error('Expected at least one labeled example.');
  return parseCases(JSON.stringify(examples.map(e => ({
    id: e?.id, request: e?.input, expected: e?.expected,
  }))));
}

export function parseTask(text) {
  const { prompt, fixed = '', examples } = JSON.parse(text) ?? {};
  if (typeof prompt !== 'string' || !prompt.trim() || typeof fixed !== 'string' ||
      !Array.isArray(examples) || !examples.length) {
    throw new Error('Provide a prompt, optional fixed text and at least one example.');
  }
  if (/\{\{.+?\}\}/.test(prompt + fixed)) {
    throw new Error('Pass data as example inputs, without template placeholders.');
  }
  return { prompt, fixed, cases: parseExamples(examples) };
}

export function parseRates(value) {
  if (value === undefined) return null;
  const parts = value.split(',');
  if (parts.length !== 2 || parts.some(p => !/^(?:\d+\.?\d*|\.\d+)$/.test(p) ||
      !Number.isFinite(Number(p))) || !parts.some(p => Number(p) > 0)) {
    throw new Error('Use --rates INPUT,OUTPUT with two nonnegative prices per million, at least one positive.');
  }
  return { input: Number(parts[0]), output: Number(parts[1]) };
}

function balance(setup, baseline, guided, count) {
  if (![setup, baseline, guided].every(Number.isFinite)) throw new Error('Prices are too large.');
  // Ignore representation noise on equal prices and exact whole-use boundaries.
  const epsilon = Number.EPSILON * 8;
  const delta = baseline - guided;
  const savings = Math.abs(delta) <= epsilon * Math.max(baseline, guided) ? 0 : delta;
  const uses = savings > 0 ? setup / savings * count : null;
  if (uses !== null && (!Number.isFinite(uses) || uses > Number.MAX_SAFE_INTEGER)) {
    throw new Error('Break-even is outside the supported numeric range.');
  }
  return {
    setup, baseline, guided,
    savedPerUse: savings / count,
    breakEvenUses: uses === null ? null : Math.ceil(uses - epsilon * uses),
  };
}

// The full experiment is extra work, including the baseline checks and any wrong answers.
export function evaluate(generation, cases, rates = null) {
  const totals = compare(sum(cases, 'baseline'), sum(cases, 'guided'));
  const { baseline, guided } = totals;
  const setup = {};
  for (const key of ['input', 'output', 'total']) {
    setup[key] = generation[key] + baseline[key] + guided[key];
  }
  const tokens = balance(setup.total, baseline.total, guided.total, cases.length);
  const price = row => (rates.input * row.input + rates.output * row.output) / 1e6;
  const cost = rates && balance(price(setup), price(baseline), price(guided), cases.length);
  const failures = cases.filter(row => !row.guided.correct).map(row => row.id);
  const reasons = [];
  if (failures.length) reasons.push('Failed checks: ' + failures.join(', '));
  if (tokens.savedPerUse <= 0) reasons.push('No reduction in total tokens');
  if (cost && cost.savedPerUse <= 0) reasons.push('No cost reduction at these rates');
  return { totals, setup, tokens, rates, cost, reasons, eligible: reasons.length === 0 };
}

export function assessUsage(assessment, count, uses) {
  if (uses === undefined) return assessment;
  const projection = projectUsage(assessment, count, uses);
  const reasons = [...assessment.reasons, ...projection.reasons];
  return { ...assessment, projection, reasons, eligible: reasons.length === 0 };
}

export async function comparePrompts(chat, original, candidate, cases) {
  async function check(content, item) {
    const result = await chat([
      { role: 'system', content },
      { role: 'user', content: item.request },
    ]);
    return { ...result, correct: matches(result.response, item.expected) };
  }
  const rows = [];
  for (const item of cases) {
    const baseline = await check(original, item);
    const guided = await check(candidate, item);
    rows.push({ id: item.id, ...compare(baseline, guided) });
  }
  return rows;
}

export async function optimize(client, taskText, skillText, rates = null, uses) {
  const { chat, ...metadata } = client;
  const { prompt, fixed, cases } = parseTask(taskText);
  const instructions = skillText.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  if (!instructions) throw new Error('Missing prompt engineering skill.');
  const generation = await chat([
    { role: 'system', content: instructions },
    { role: 'user', content: rewrite + '\n\n<draft>\n' + prompt + '\n</draft>' },
  ]);
  const candidate = generation.response.trim();
  if (!candidate || /\{\{.+?\}\}/.test(candidate)) {
    throw new Error('Unusable rewrite. Empty instructions or unexpected placeholders. Keep the original.');
  }

  const system = text => fixed ? text + '\n\n' + fixed : text;
  const rows = await comparePrompts(chat, system(prompt), system(candidate), cases);
  return {
    ...metadata, taskSha256: sha256(taskText), skillSha256: sha256(skillText),
    generation, candidate: system(candidate), cases: rows,
    ...assessUsage(evaluate(generation, rows, rates), rows.length, uses),
  };
}

export function formatOptimization(r) {
  const row = d => d.correct + '/' + r.cases.length + ' correct, ' + d.total + ' tokens';
  const count = uses => uses === null ? 'never' : uses + ' future uses';
  const showBreakEven = r.eligible || r.reasons.length === r.projection?.reasons.length;
  return [
    r.model,
    'Original   ' + row(r.totals.baseline),
    'Candidate  ' + row(r.totals.guided),
    'Token savings per use (mean)  ' + r.tokens.savedPerUse.toFixed(2),
    'Rewrite + all tests  ' + r.setup.total + ' tokens',
    ...(r.projection ? [
      'Projected net token savings after ' + r.projection.uses + ' uses  ' + r.projection.netTokens.toLocaleString('en-US', { maximumFractionDigits: 4 }),
      ...(r.projection.netCost === null ? [] : ['Projected net cost savings  ' + r.projection.netCost.toPrecision(6)]),
    ] : []),
    ...(showBreakEven ? ['Estimated token break-even  ' + count(r.tokens.breakEvenUses)] : []),
    ...(r.cost && showBreakEven ? [
      'Estimated cost saved per use  ' + r.cost.savedPerUse.toPrecision(5),
      'Estimated cost break-even  ' + count(r.cost.breakEvenUses),
    ] : []),
    ...(r.eligible ? ['\nPassed these examples. Review before reuse.\n', r.candidate] :
      ['\nReject this rewrite. ' + r.reasons.join('. ') + '.']),
  ].join('\n');
}

async function main() {
  const { values } = parseArgs({ options: {
    model: { type: 'string' }, task: { type: 'string' }, rates: { type: 'string' }, uses: { type: 'string' },
    json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) return console.log(usage);
  const text = await readText(values.task ?? new URL('./examples/logs.json', import.meta.url));
  const rates = parseRates(values.rates);
  const uses = values.uses === undefined ? undefined : parseUses(values.uses);
  const report = await optimize(await createClient(values.model), text, await readText(skillPath), rates, uses);
  console.log(values.json ? JSON.stringify(report, null, 2) : formatOptimization(report));
  if (uses !== undefined && !report.eligible) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('Optimization failed: ' + error.message);
    if (error.message.includes('fetch failed')) console.error('Check that Ollama is running on 127.0.0.1:11434.');
    process.exitCode = 1;
  });
}
