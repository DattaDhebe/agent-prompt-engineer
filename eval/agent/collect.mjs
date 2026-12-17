import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readText, sha256 } from '../run.mjs';
import { executable, localModel, session } from './runtime.mjs';

const path = name => new URL(name, import.meta.url);
export const local = fileURLToPath(path('../../.agent-local/trials/'));
export async function protocol(suite = 'original') {
  const inputs = { original: 'heldout.json', replication: 'replication.json', json: 'json-requests.json' };
  if (!Object.hasOwn(inputs, suite)) throw new Error('Unknown suite.');
  let text = await readText(path('plan.json'));
  const plan = JSON.parse(text);
  if (suite !== 'original') {
    const baseHash = sha256(text);
    text = await readText(path(suite + '-plan.json'));
    const extension = JSON.parse(text);
    if (extension.basePlanSha256 !== baseHash ||
        extension.runtimeSha256 !== sha256(await readText(path('runtime.mjs')))) {
      throw new Error('Experiment controls changed.');
    }
    plan.suiteSha256 = extension.suiteSha256;
    if (suite === 'replication') plan.profile = extension.profile;
    if (suite === 'json') {
      if (extension.filterSha256 !== sha256(await readText(path('../../profiles/json-object.mjs')))) {
        throw new Error('JSON filter changed.');
      }
      plan.filterSha256 = extension.filterSha256;
      plan.workloads = extension.workloads;
      plan.tasksPerWorkload = extension.tasksPerWorkload;
    }
  }
  const raw = await readText(path(inputs[suite]));
  if (sha256(raw) !== plan.suiteSha256) throw new Error('Held-out tasks changed.');
  const items = JSON.parse(raw);
  const groups = plan.workloads.map(w => items.filter(item => item.workload === w));
  if (groups.some(g => g.length !== plan.tasksPerWorkload) || items.length !== groups.flat().length ||
    new Set(items.map(c => c.id)).size !== items.length) throw new Error('Invalid workload schedule.');
  const schedule = [{ id: 'warmup', repeat: 0, request: plan.warmup }];
  for (let k = 0; k < plan.repeats; k++) {
    for (let i = 0; i < plan.tasksPerWorkload; i++) {
      for (let w = 0; w < groups.length; w++) {
        const { id, request } = groups[(k + w) % groups.length][(i + k) % plan.tasksPerWorkload];
        schedule.push({ id, repeat: k + 1, request });
      }
    }
  }
  return { plan, items, schedule, planSha256: sha256(text) };
}

export function parseTurn(agent, stdout) {
  let answer, usage, input, cacheRead;
  if (agent === 'codex') {
    const events = stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
    const completions = events.filter(e => e.type === 'turn.completed');
    if (completions.length !== 1 || events.some(e => e.type === 'turn.failed')) {
      throw new Error('Incomplete Codex turn.');
    }
    usage = completions[0].usage;
    const messages = events.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message');
    if (messages.some(e => typeof e.item.text !== 'string') || !Number.isSafeInteger(usage?.input_tokens)) {
      throw new Error('Malformed Codex response.');
    }
    answer = messages.map(e => e.item.text).join('\n');
    // The Responses API includes cache hits in input_tokens.
    cacheRead = usage.cached_input_tokens;
    input = usage.input_tokens - cacheRead;
  } else if (agent === 'claude') {
    const result = JSON.parse(stdout);
    if (result.type !== 'result' || result.is_error !== false || result.subtype !== 'success' || result.num_turns !== 1) {
      throw new Error('Incomplete Claude Code turn.');
    }
    usage = result.usage;
    answer = result.result;
    // Anthropic's input_tokens excludes reads and cache creation.
    cacheRead = usage.cache_read_input_tokens;
    input = usage.input_tokens;
  } else throw new Error('Unknown CLI.');
  const cacheWrite = usage.cache_creation_input_tokens ?? usage.cache_write_input_tokens ?? 0;
  const output = usage.output_tokens;
  if (typeof answer !== 'string' || ![input, output, cacheRead, cacheWrite].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !output || !(input + cacheRead + cacheWrite)) throw new Error('Missing usage or result.');
  return { answer, input, output, cacheRead, cacheWrite, extraCost: 0 };
}

export async function collect(agent, arm = 'baseline', options = {}) {
  const { plan, schedule, planSha256 } = await protocol(options.suite);
  if (!Object.hasOwn(plan.agents, agent)) throw new Error('Choose codex or claude.');
  if (arm !== 'baseline' && arm !== 'optimized') throw new Error('Unknown arm.');
  const adaptive = options.variant === 'selective';
  if (options.suite === 'json' && (arm !== 'baseline' || Object.keys(options).length !== 1)) {
    throw new Error('The JSON filter comparison uses only the original response.');
  }
  if (options.suite === 'replication' && (adaptive || (arm === 'optimized' && options.marker !== plan.profile))) {
    throw new Error('Unexpected replication profile.');
  }
  const profile = adaptive ? options.forRequest : options.prepare && options.marker;
  if ((arm === 'optimized') !== Boolean(profile)) throw new Error('Invalid setup.');
  const cliVersion = execFileSync(executable(agent), ['--version'], { encoding: 'utf8' }).trim();
  if (plan.agents[agent] !== cliVersion) throw new Error('Agent version differs from plan.');
  if (!isDeepStrictEqual(plan.runtime, await localModel(plan.runtime.model))) throw new Error('Runtime mismatch.');
  const runtimeSha256 = sha256(await readText(path('runtime.mjs')));
  const header = { agent, arm, cliVersion, planSha256, runtimeSha256, optimizer: options.identity ?? null };
  await mkdir(local, { recursive: true });
  const prefix = options.suite && options.suite !== 'original' ? options.suite + '-' : '';
  const file = join(local, prefix + agent + '-' + (adaptive ? 'selective' : arm) + '.jsonl');
  try {
    await writeFile(file, JSON.stringify(header) + '\n', { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const [existing, ...done] = (await readFile(file, 'utf8')).trimEnd().split('\n').map(line => JSON.parse(line));
  if (!isDeepStrictEqual(existing, header) || done.some((row, i) =>
      row.id !== schedule[i]?.id || row.repeat !== schedule[i]?.repeat)) throw new Error('Unmatched checkpoint.');
  for (const { id, repeat, request } of schedule.slice(done.length)) {
    const { prepare, marker, route } = adaptive ? options.forRequest(agent, request) : options;
    const { stdout, calls } = await session({ agent, model: plan.runtime.model, request, prepare, marker });
    if (!calls.length || !calls.some(c => c.task)) throw new Error('Unobserved local request.');
    const row = { id, repeat, calls, ...parseTurn(agent, stdout) };
    if (adaptive) row.route = route;
    if (row.calls.some(c => c.marker) !== Boolean(marker)) throw new Error('Activation mismatch.');
    await appendFile(file, JSON.stringify(row) + '\n');
    done.push(row);
    console.log(agent, arm, done.length + '/' + schedule.length, 'calls', calls.length,
      'fresh', row.input, 'cached', row.cacheRead, 'output', row.output);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  collect(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
