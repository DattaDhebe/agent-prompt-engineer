import { pathToFileURL } from 'node:url';
import { training, panel, topics } from '../checks/train.mjs';
import { dispatch } from '../../../profiles/dispatch.mjs';
import { fitIntent, inferIntent } from '../../../profiles/intent-model.mjs';
import { counts } from './screen.mjs';

// Only the 633 labeled language cases can affect model fitting. Never include
// the third panel, graded tasks, stored replies or local project examples.
export async function transfer() {
  const groups = [...await training(), ...await Promise.all(
    ['constraint-panel', 'dispatch-intent', 'dispatch-holdout'].map(panel))];
  const rows = groups.flat();
  const model = fitIntent(rows);
  const unseen = await panel('intent-transfer');
  if (rows.length !== 633 || unseen.length !== 128 ||
      new Set([...rows, ...unseen].map(t => t.request)).size !== rows.length + unseen.length ||
      unseen.filter(t => t.topic === null).length !== 64 ||
      topics.some(topic => unseen.filter(t => t.topic === topic).length !== 16)) {
    throw new Error('Changed independent language examples.');
  }
  return { model, rule: counts(unseen, dispatch), fitted: counts(unseen, request => inferIntent(model, request)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { rule, fitted } = await transfer();
  console.log({ rule, fitted });
}
