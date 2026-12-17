import { pathToFileURL } from 'node:url';
import { independentIntent } from '../../../profiles/independent.mjs';
import { panel, topics, training } from '../checks/train.mjs';
import { counts } from '../dispatch/screen.mjs';
import { transfer } from '../dispatch/transfer.mjs';

export async function screen() {
  const { model, rule, fitted } = await transfer();
  const names = ['constraint-panel', 'dispatch-intent', 'dispatch-holdout', 'intent-transfer'];
  const development = [...(await training()).flat(), ...(await Promise.all(names.map(panel))).flat()];
  const holdout = await panel('intent-generalization');
  const examples = [...development, ...holdout];
  if (development.length !== 761 || holdout.length !== 128 ||
      new Set(examples.map(t => t.request)).size !== examples.length ||
      holdout.filter(t => t.topic === null).length !== 64 ||
      topics.some(topic => holdout.filter(t => t.topic === topic).length !== 16)) {
    throw new Error('Changed language screen.');
  }
  const pick = request => independentIntent(model, request);
  const old = counts(development, pick);
  const fresh = counts(holdout, pick);
  const enabled = topics.filter(t => old[t].hits && fresh[t].hits && !old[t].wrong && !fresh[t].wrong);
  const choose = request => {
    const topic = pick(request);
    return enabled.includes(topic) ? topic : null;
  };
  return { model, examples, choose, audit: { transfer: { rule, fitted }, old, fresh, enabled } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log((await screen()).audit);
