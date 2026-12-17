// Post-study description only. Keep all tasks in every deployment decision.
// Group the paired attempts by the actual candidate selection, so changes
// to answers on untouched prompts remain visible.
import { pathToFileURL } from 'node:url';
import { protocol, source } from './run.mjs';
import { verify } from './report.mjs';

export function paired(study, data) {
  const { intent, results } = verify(study, data);
  const byRole = {};
  for (const agent of Object.keys(study.plan.agents)) {
    const records = data.blocks.filter(b => b.agent === agent);
    const byArm = arm => records.filter(b => b.arm === arm).flatMap(b => b.trials);
    const original = byArm('baseline');
    const candidate = byArm('optimized');
    const groups = byRole[agent] = {};
    for (const key of study.plan.workloads) {
      const ids = new Set(study.items.filter(t => t.workload === key).map(t => t.id));
      const totals = () => ({ attempts: 0, before: 0, after: 0, gained: 0, lost: 0 });
      const counts = groups[key] = { selected: totals(), unchanged: totals() };
      for (const a of original.filter(t => ids.has(t.id))) {
        const b = candidate.find(t => t.id === a.id && t.repeat === a.repeat);
        const r = b.topic ? counts.selected : counts.unchanged;
        r.attempts++;
        if (a.delivered) r.before++;
        if (b.delivered) r.after++;
        if (!a.delivered && b.delivered) r.gained++;
        if (a.delivered && !b.delivered) r.lost++;
      }
    }
  }
  return { intent, results, byRole };
}

export async function breakdown() {
  return paired(await protocol(), JSON.parse(await source('results.json')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify((await breakdown()).byRole, null, 2));
}
