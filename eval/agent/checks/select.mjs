import { pathToFileURL } from 'node:url';
import { candidate, trainChecks } from '../../../profiles/check-router.mjs';
import { verifyTopic } from '../../../profiles/verify-task.mjs';
import { topics, training, panel, metrics } from './train.mjs';
import { screen } from './screen.mjs';

export const thresholds = Object.fromEntries(topics.map(id => [id, 0.45]));

export async function select() {
  const train = (await training()).flat();
  const weights = trainChecks(train);
  const old = await screen();
  const cases = await panel('constraint-panel');
  if (cases.length !== 108 || new Set([...train, ...cases].map(t => t.request)).size !== train.length + 108 ||
      cases.filter(t => t.topic === null).length !== 60 || cases.some(t => !t.request?.trim()) ||
      !topics.every(id => cases.filter(t => t.topic === id).length === 12)) throw new Error('Unexpected evaluation panel.');
  const original = metrics(cases.map(({ request, topic }) => {
    const first = verifyTopic(request);
    return { topic, pick: old[first]?.enabled ? { topic: first, score: 1 } : null };
  }), thresholds);
  const learned = metrics(cases.map(({ request, topic }) => ({ topic, pick: candidate(weights, request) })), thresholds);
  // These decisions use the independent language panel alone. A task with a
  // wrong selection or no true matches gets no extra instructions. Never
  // select between strategies using a benchmark result or reference answer.
  const enabled = topics.filter(id => !learned[id].wrong && learned[id].hits > 0);
  const choose = request => {
    const pick = candidate(weights, request);
    return enabled.includes(pick?.topic) && pick.score >= thresholds[pick.topic] ? pick.topic : null;
  };
  return { choose, original, learned, enabled };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { original, learned, enabled } = await select();
  console.log({ original, learned, enabled });
}
