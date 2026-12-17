import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from './eval/run.mjs';
import { collect, scheduleStudy, sections } from './eval/agent/context/run.mjs';
import { report } from './eval/agent/context/report.mjs';
import { intentAudit } from './eval/agent/context/intent.mjs';
import { chooseGuide } from './profiles/context.mjs';
import { identity, implementation, project, projectGuide, topics } from './profiles/verified.mjs';

const help = `Run from your trusted project root with the path to this checkout.
  node calibrate.mjs collect codex|claude CASES.local.json USES
  node calibrate.mjs blind   codex|claude
  node calibrate.mjs score   codex|claude
  node calibrate.mjs disable codex|claude

Collect uses local Ollama and synthetic examples only. Choose three fresh cases
per workload. USES is the expected number of future requests in one workload.
Blind creates a writing review. Score runs any synthetic code in a restricted
Node process and enables only passing topics. Never score untrusted code.
See eval/agent/context/README.md for the format and privacy limits.`;

const json = value => JSON.stringify(value, null, 2) + '\n';

export async function privateStudy(agent, guide, items, uses) {
  if (!Number.isSafeInteger(uses) || uses < 1 || !Array.isArray(items) || !items.length) {
    throw new Error('Expected a positive reuse count and an array of cases.');
  }
  const base = JSON.parse(await readText(new URL('./eval/agent/plan.json', import.meta.url)));
  if (!Object.hasOwn(base.agents, agent)) throw new Error('Unsupported agent.');
  const requests = new Set();
  for (const [i, item] of items.entries()) {
    const { id, request, workload, expected, tests, rubric } = item ?? {};
    const valid = {
      code: Array.isArray(tests) && tests.length > 0 && tests.length <= 100 &&
        tests.every(t => t && Object.hasOwn(t, 'input') && Object.hasOwn(t, 'expected') &&
          (t.preserveInput === undefined || typeof t.preserveInput === 'boolean')),
      extraction: !!expected && typeof expected === 'object' && !Array.isArray(expected),
      classification: typeof expected === 'string' && !!expected.trim(),
      writing: Array.isArray(rubric) && rubric.length === 4 && rubric.every(t => typeof t === 'string' && t.trim()),
    };
    if (!topics.includes(workload) || !valid[workload] || typeof id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || id === 'warmup' || typeof request !== 'string' ||
        !request.trim() || request.length > 16000 || requests.has(request.trim())) {
      throw new Error('Invalid or repeated calibration case ' + (i + 1));
    }
    requests.add(request.trim());
  }
  const workloads = topics.filter(t => items.some(item => item.workload === t));
  const plan = { ...base, private: true, uses, workloads, agents: { [agent]: base.agents[agent] },
    suiteSha256: sha256(json(items)) };
  const hash = sha256(json([await implementation(), plan, sha256(guide)]));
  return scheduleStudy(plan, guide, items, hash);
}

async function main() {
  const [action, agent, file, count, ...other] = process.argv.slice(2);
  if (!action || action === '--help') return console.log(help);
  if (!['collect', 'blind', 'score', 'disable'].includes(action) ||
      (action === 'collect' ? (!file?.endsWith('.local.json') || !count || other.length) : file)) {
    throw new Error(help);
  }
  const { root, directory, id } = await project(agent, process.cwd());
  const active = join(directory, 'enabled.local.json');
  const current = join(directory, 'current.local.json');
  if (action === 'disable') {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(active, json({ topics: [] }), { mode: 0o600 });
    return console.log('Disabled for this project and agent.');
  }
  const guide = await projectGuide(agent, root);
  if (action === 'collect') {
    const items = JSON.parse(await readText(file));
    const frozen = await privateStudy(agent, guide, items, Number(count));
    const { unsafe } = await intentAudit();
    const useful = items.some(({ request, workload }) => !unsafe.includes(workload) &&
      chooseGuide(guide.trimEnd(), request, sections(frozen.plan, 'optimized', request)).topic === workload);
    if (!useful) throw new Error('No eligible sections matched. Kept the original guide without calling a model.');
    const data = json({ plan: frozen.planSha256, items, uses: frozen.plan.uses });
    const attempt = join(directory, frozen.planSha256);
    await mkdir(attempt, { recursive: true, mode: 0o700 });
    const spec = join(attempt, 'cases.local.json');
    try {
      await writeFile(spec, data, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (await readText(spec) !== data) throw new Error('Different existing calibration. Keep the frozen inputs.');
    }
    await writeFile(active, json({ topics: [] }), { mode: 0o600 });
    await writeFile(current, json(frozen.planSha256), { mode: 0o600 });
    console.log('Planned local calls including warmups', frozen.schedule.length);
    await collect(frozen, attempt);
    console.log(frozen.plan.workloads.includes('writing') ? 'Run blind before score.' : 'Ready to score.');
    return;
  }
  const key = JSON.parse(await readText(current));
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid calibration ID.');
  const attempt = join(directory, key);
  const saved = JSON.parse(await readText(join(attempt, 'cases.local.json')));
  const frozen = await privateStudy(agent, guide, saved.items, saved.uses);
  if (key !== frozen.planSha256 || frozen.planSha256 !== saved.plan) throw new Error('Calibration inputs changed.');
  if (action === 'blind') {
    await report('blind', frozen, attempt);
    console.log('Review only the checks fields in', join(attempt, 'context-review.local.json'));
    return;
  }
  await writeFile(active, json({ topics: [] }), { mode: 0o600 });
  const results = await report('score', frozen, attempt);
  const { unsafe } = await intentAudit();
  const eligible = frozen.plan.workloads.filter(t => results[agent][t].meetsTarget && !unsafe.includes(t));
  for (const topic of frozen.plan.workloads.filter(t => unsafe.includes(t))) {
    console.log(topic, 'kept off after a false match on independent intent checks.');
  }
  const binding = await identity(id, agent, guide, frozen.plan.agents[agent], frozen.plan.runtime);
  const records = JSON.parse(await readText(join(attempt, 'context-measurements.local.json')));
  const toolsHash = records.agents[agent].toolsHash;
  await writeFile(active, json({ identity: binding, toolsHash, topics: eligible }), { mode: 0o600 });
  console.log(eligible.length ? 'Enabled for ' + eligible.join(', ') : 'Kept the original guide.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
