import { screen as previous } from './screen.mjs';
import { panel, topics } from '../checks/train.mjs';
import { counts } from '../dispatch/screen.mjs';
import { evidenceTask } from '../../../profiles/evidence-task.mjs';

export async function screen() {
  const { model, examples } = await previous();
  const holdout = await panel('evidence-intent');
  const all = [...examples, ...holdout];
  if (examples.length !== 1017 || holdout.length !== 128 ||
      holdout.filter(t => t.topic === null).length !== 64 ||
      topics.some(topic => holdout.filter(t => t.topic === topic).length !== 16) ||
      all.some(t => !t.request?.trim()) || new Set(all.map(t => t.request.trim())).size !== all.length) {
    throw new Error('Changed language panel.');
  }
  const predict = request => evidenceTask(model, request);
  const history = counts(examples, predict);
  const fresh = counts(holdout, predict);
  const enabled = topics.filter(key => [history, fresh].every(r => r[key].hits && !r[key].wrong));
  const policies = { small: [], exact: enabled.filter(t => ['extraction', 'classification'].includes(t)), broad: enabled };
  return { model, examples: all, audit: { history, fresh, policies } };
}
