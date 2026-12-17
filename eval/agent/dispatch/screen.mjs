import { pathToFileURL } from 'node:url';
import { dispatch, tentative } from '../../../profiles/dispatch.mjs';
import { panel, training, topics } from '../checks/train.mjs';

export function counts(cases, select = dispatch) {
  return Object.fromEntries(topics.map(topic => {
    const chosen = cases.filter(t => select(t.request) === topic);
    const eligible = cases.filter(t => t.topic === topic).length;
    const hits = chosen.filter(t => t.topic === topic).length;
    return [topic, { eligible, hits, wrong: chosen.length - hits }];
  }));
}

// The language screen is independent of all model replies. Keep the
// original context for every task family with a wrong activation.
export async function screen() {
  const development = [...(await training()).flat(), ...await panel('constraint-panel')];
  const first = await panel('dispatch-intent');
  const independent = await panel('dispatch-holdout');
  const old = counts([...development, ...first]);
  const initial = counts(first, tentative);
  const fresh = counts(independent);
  const all = [...development, ...first, ...independent];
  if (development.length !== 393 || first.length !== 112 || independent.length !== 128 ||
      independent.filter(t => t.topic === null).length !== 64 ||
      topics.some(t => initial[t].eligible !== 12 || fresh[t].eligible !== 16) ||
      all.some(t => !t.request?.trim()) || new Set(all.map(t => t.request)).size !== all.length) {
    throw new Error('Unexpected language panel.');
  }
  const enabled = topics.filter(t => old[t].hits && fresh[t].hits && !old[t].wrong && !fresh[t].wrong);
  const choose = request => {
    const topic = dispatch(request);
    return enabled.includes(topic) ? topic : null;
  };
  return { choose, audit: { initial, old, fresh, enabled } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log((await screen()).audit);
