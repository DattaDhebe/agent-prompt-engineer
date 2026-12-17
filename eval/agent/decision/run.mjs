import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { local } from '../collect.mjs';
import { collect } from '../mixed/run.mjs';
import { prepare } from '../../../profiles/decision.mjs';

const source = path => readText(new URL(path, import.meta.url));
export const file = (agent, arm) => join(local, 'decision-' + agent + '-' + arm + '.jsonl');

export async function protocol() {
  const text = await source('plan.json');
  const { sources, tasksPerWorkload } = JSON.parse(text);
  for (const [path, check] of Object.entries(sources)) {
    if (sha256(await source(path)) !== check) throw new Error('Changed study input ' + path);
  }
  const plan = { ...JSON.parse(await source('../plan.json')), workloads: ['classification'],
    tasksPerWorkload, suiteSha256: sources['tasks.json'] };
  const items = JSON.parse(await source('tasks.json'));
  if (items.length !== tasksPerWorkload || new Set(items.map(t => t.request)).size !== items.length ||
      items.some((t, i) => t.id !== 'decision-' + String(i + 1).padStart(2, '0') || t.workload !== 'classification' ||
        !t.request?.trim() || !t.expected?.trim() || !t.request.includes(t.expected))) {
    throw new Error('Invalid decision suite.');
  }

  const guide = await source('../../../AGENTS.md');
  function arm(name) {
    const schedule = [{ id: 'warmup', request: plan.warmup, repeat: 0 }];
    for (let k = 0; k < plan.repeats; k++) {
      for (let i = 0; i < items.length; i++) {
        const { id, request } = items[(i + k) % items.length];
        const input = name === 'baseline' ? request : prepare(request);
        if (!input.startsWith(request)) throw new Error('Request changed.');
        schedule.push({ id, repeat: k + 1, request: input });
      }
    }
    return { plan, items, guide, schedule, planSha256: sha256(name + '\n' + text) };
  }
  return { planSha256: sha256(text), baseline: arm('baseline'), optimized: arm('optimized') };
}

export async function audit() {
  const probes = JSON.parse(await source('../../../test/fixtures/decision-intent.json'));
  if (probes.length !== 60 || new Set(probes.map(p => p.request)).size !== 60 ||
      probes.some(p => !p.request?.trim() || typeof p.eligible !== 'boolean') ||
      probes.filter(p => p.eligible).length !== 24) throw new Error('Invalid decision probes.');
  let selected = 0, falseSelections = 0;
  for (const { request, eligible } of probes) {
    if (prepare(request) !== request) {
      if (eligible) selected++;
      else falseSelections++;
    }
  }
  return { eligible: 24, selected, falseSelections, unrelated: 36 };
}

async function main() {
  const study = await protocol();
  const [agent, arm] = process.argv.slice(2);
  if (agent === 'audit') return console.log(await audit());
  const order = [['codex', 'baseline'], ['codex', 'optimized'], ['claude', 'optimized'], ['claude', 'baseline']];
  const blocks = agent === 'both' && !arm ? order : order.filter(([a, b]) => a === agent && b === arm);
  if (!blocks.length) throw new Error('Use run.mjs audit|both or run.mjs codex|claude baseline|optimized');
  for (const [client, name] of blocks) {
    console.log(client, name);
    await collect(study[name], client, { destination: file(client, name) });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
