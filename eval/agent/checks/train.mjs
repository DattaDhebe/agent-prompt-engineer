import { pathToFileURL } from 'node:url';
import { readText } from '../../run.mjs';
import { candidate, trainChecks } from '../../../profiles/check-router.mjs';

export const topics = ['code', 'extraction', 'classification', 'writing'];
export const panel = async name => JSON.parse(await readText(new URL('../../../test/fixtures/' + name + '.json', import.meta.url)));

export async function training() {
  const files = ['brief-intent', 'standalone-intent', 'solo-intent', 'repair-screen', 'verify-intent'];
  const groups = await Promise.all(files.map(async name => (await panel(name)).map(t => ({
    request: t.request,
    topic: 'eligible' in t ? t.eligible ? 'code' : null : t.workload ?? t.topic ?? null,
  }))));
  if (new Set(groups.flat().map(t => t.request)).size !== 285 || groups.flat().length !== 285) throw new Error('Changed training set.');
  return groups;
}

export function metrics(scored, thresholds) {
  return Object.fromEntries(topics.map(id => {
    const selected = scored.filter(t => t.pick?.topic === id && t.pick.score >= thresholds[id]);
    const hits = selected.filter(t => t.topic === id).length;
    return [id, { eligible: scored.filter(t => t.topic === id).length, hits, wrong: selected.length - hits }];
  }));
}

export async function crossValidate() {
  const groups = await training();
  const scored = groups.flatMap((test, i) => {
    const weights = trainChecks(groups.filter((_, n) => n !== i).flat());
    return test.map(({ request, topic }) => ({ topic, pick: candidate(weights, request) }));
  });
  return scored;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const examples = await crossValidate();
  for (const n of [0.45, 0.6, 0.75, 0.85, 0.90, 0.95]) {
    console.log(n, metrics(examples, Object.fromEntries(topics.map(id => [id, n]))));
  }
}
