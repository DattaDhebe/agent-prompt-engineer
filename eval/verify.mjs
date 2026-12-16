import { isDeepStrictEqual, parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { assessUsage, comparePrompts, evaluate, formatOptimization, parseExamples, parseRates, parseTask } from '../optimize.mjs';
import { compare, createClient, matches, readText, sha256 } from './run.mjs';
import { parseUses } from './budget.mjs';

const help = `Usage: node eval/verify.mjs --uses N [--task FILE --report FILE] [--rates INPUT,OUTPUT]
                            [--holdout FILE (--model NAME | --replay FILE)] [--json]

Check a saved optimizer report offline. Defaults to the revised ticket example.
--uses     Number of future requests. Net savings must be positive after all setup.
--rates    Override the saved prices per million input and output tokens.
--holdout  Supply a separate JSON array of {id, input, expected}.
--model    Test both saved prompts on the holdout using the same local Ollama model.
--replay   Recheck saved holdout responses offline without any model calls.
--json     Include the candidate and raw responses, even on rejection.
Exit codes: 0 passed, 2 rejected, 1 invalid data or incomplete run.`;

function checkCounts(entry) {
  if (typeof entry?.response !== 'string' ||
      ![entry.input, entry.output, entry.total].every(n => Number.isSafeInteger(n) && n > 0) ||
      entry.total !== entry.input + entry.output) {
    throw new Error('Missing response or inconsistent token counts in the report.');
  }
}

function checkCases(rows, inputs) {
  if (!Array.isArray(rows) || rows.length !== inputs.length) {
    throw new Error('The report must contain one result per example.');
  }
  for (const [index, item] of inputs.entries()) {
    const row = rows[index];
    if (row?.id !== item.id) throw new Error('Unexpected example at position ' + (index + 1));
    for (const side of [row.baseline, row.guided]) {
      checkCounts(side);
      if (side.correct !== matches(side.response, item.expected)) {
        throw new Error('Incorrect saved score for ' + item.id);
      }
    }
    const { savedTokens, savedPercent } = compare(row.baseline, row.guided);
    if (savedTokens !== row.savedTokens || savedPercent !== row.savedPercent) {
      throw new Error('Inconsistent savings for ' + item.id);
    }
  }
}

function checkPrices(rates) {
  if (rates !== null && (![rates?.input, rates?.output].every(n => Number.isFinite(n) && n >= 0) ||
      !(rates.input || rates.output))) throw new Error('Invalid recorded prices.');
}

function checkSummary(saved, computed) {
  for (const key of ['totals', 'setup']) {
    if (!isDeepStrictEqual(computed[key], saved[key])) throw new Error('Inconsistent ' + key + ' in report.');
  }
}

// Recompute the decision from the responses, not from the saved eligibility flag.
function validate(task, text, saved) {
  if (saved?.taskSha256 !== sha256(text)) throw new Error('The report belongs to a different task.');
  if (![saved.model, saved.digest, saved.ollamaVersion].every(s => typeof s === 'string' && s.trim()) ||
      !Number.isSafeInteger(saved.settings?.options?.num_ctx) || saved.settings.options.num_ctx < 1) {
    throw new Error('Missing model metadata in the report.');
  }
  checkCounts(saved.generation);
  const rewrite = saved.generation.response.trim();
  const system = prompt => task.fixed ? prompt + '\n\n' + task.fixed : prompt;
  if (!rewrite || /\{\{.+?\}\}/.test(rewrite) || saved.candidate !== system(rewrite)) {
    throw new Error('The recorded rewrite or fixed instructions have changed.');
  }
  checkCases(saved.cases, task.cases);
  checkPrices(saved.rates);
  return system(task.prompt);
}

export function parseHoldout(text, development) {
  const cases = parseExamples(JSON.parse(text));
  const ids = new Set(development.map(c => c.id.trim()));
  const canonical = input => input.normalize('NFC').trim().replace(/\s+/gu, ' ');
  const seen = new Set(development.map(c => canonical(c.request)));
  for (const item of cases) {
    const key = canonical(item.request);
    if (ids.has(item.id.trim()) || seen.has(key)) throw new Error('Repeated holdout ID or input at ' + item.id);
    ids.add(item.id.trim());
    seen.add(key);
  }
  return cases;
}

export async function verify({ taskText, reportText, uses, rates, holdoutText, model, replayText }, connect = createClient) {
  if (uses === undefined) throw new Error('Provide --uses N for your expected workload.');
  const sources = Number(model !== undefined) + Number(replayText !== undefined);
  if (sources !== Number(holdoutText !== undefined)) {
    throw new Error('Supply --holdout with exactly one of --model or --replay.');
  }
  const task = parseTask(taskText);
  const saved = JSON.parse(reportText);
  const original = validate(task, taskText, saved);
  const replay = replayText === undefined ? undefined : JSON.parse(replayText);
  if (replayText !== undefined) checkPrices(replay?.rates);
  const prices = rates ?? replay?.rates ?? saved.rates;
  const development = evaluate(saved.generation, saved.cases, prices);
  checkSummary(saved, development);
  const forecast = assessUsage(development, saved.cases.length, uses);
  const base = {
    model: saved.model, digest: saved.digest, settings: saved.settings, ollamaVersion: saved.ollamaVersion,
    taskSha256: saved.taskSha256, reportSha256: sha256(reportText), candidate: saved.candidate,
  };
  if (holdoutText === undefined) return { ...base, source: 'saved', cases: saved.cases, ...forecast };

  const fresh = parseHoldout(holdoutText, task.cases);
  const identity = { ...base, source: 'holdout', holdoutSha256: sha256(holdoutText), priorSetup: development.setup };
  let cases;
  if (replayText !== undefined) {
    for (const [key, value] of Object.entries(identity)) {
      if (!isDeepStrictEqual(replay?.[key], value)) throw new Error('Replay mismatch for ' + key);
    }
    cases = replay.cases;
    checkCases(cases, fresh);
  } else {
    if (saved.model !== model) throw new Error('Choose the exact model recorded in the report.');
    if (!development.eligible) {
      return { ...base, source: 'saved', holdoutSkipped: true, cases: saved.cases, ...forecast };
    }
    const client = await connect(model);
    for (const key of ['model', 'digest', 'settings', 'ollamaVersion']) {
      if (!isDeepStrictEqual(client[key], saved[key])) throw new Error('Local ' + key + ' differs from report.');
    }
    cases = await comparePrompts(client.chat, original, saved.candidate, fresh);
  }
  // All earlier work is a setup expense. Estimate future volume from the new sample alone.
  const assessment = evaluate(development.setup, cases, prices);
  if (replay) checkSummary(replay, assessment);
  if (!development.eligible) {
    assessment.reasons.unshift(...development.reasons.map(reason => 'Original checks: ' + reason));
  }
  return { ...identity, cases, ...assessUsage(assessment, cases.length, uses) };
}

async function main() {
  const { values } = parseArgs({ options: {
    uses: { type: 'string' }, report: { type: 'string' }, task: { type: 'string' },
    model: { type: 'string' }, holdout: { type: 'string' }, rates: { type: 'string' }, replay: { type: 'string' },
    json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) return console.log(help);
  if ((values.task === undefined) !== (values.report === undefined)) throw new Error('Use --task and --report together.');
  const result = await verify({
    uses: parseUses(values.uses), rates: parseRates(values.rates), model: values.model,
    taskText: await readText(values.task ?? new URL('../examples/triage-revised.json', import.meta.url)),
    reportText: await readText(values.report ?? new URL('./triage-revised-results.json', import.meta.url)),
    holdoutText: values.holdout === undefined ? undefined : await readText(values.holdout),
    replayText: values.replay === undefined ? undefined : await readText(values.replay),
  });
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(result.source === 'saved' ? 'Saved examples · offline' :
      values.replay ? 'Saved holdout · offline' : 'Fresh examples with saved prompts');
    if (result.holdoutSkipped) console.log('Skipped new tests because the existing examples already reject the rewrite.');
    console.log(formatOptimization(result));
  }
  if (!result.eligible) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('Verification failed: ' + error.message);
    process.exitCode = 1;
  });
}
