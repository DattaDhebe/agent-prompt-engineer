import { select, thresholds } from '../eval/agent/checks/select.mjs';
import { training } from '../eval/agent/checks/train.mjs';
import { readText } from '../eval/run.mjs';
import { trainChecks } from '../profiles/check-router.mjs';
import { checkFor } from '../profiles/verify-task.mjs';

// Train at export time. The page gets the same feature extraction, scoring
// and guards, with only the enabled reminders and no individual requests.
export async function browserChecks() {
  const { enabled } = await select();
  const weights = trainChecks((await training()).flat());
  // Suppress insignificant differences in Math.exp across JS engines.
  const coefficients = Array.from(weights, ([key, vector]) =>
    [key, vector.map(weight => Number(weight.toFixed(10)) || 0)]);
  const hints = Object.fromEntries(enabled.map(id => [id, checkFor(id)]));
  const router = (await readText(new URL('../profiles/check-router.mjs', import.meta.url)))
    .replace(/^(?:\/\/.*\n)*export function trainChecks\([\s\S]*?^}\n/m, '')
    .replace('export function candidate', 'function candidate').trim();
  return `const checkRules = (() => {
${router}
const weights = new Map(${JSON.stringify(coefficients)});
const thresholds = ${JSON.stringify(thresholds)};
const hints = ${JSON.stringify(hints)};
return request => {
  const pick = candidate(weights, request);
  return pick && Object.hasOwn(hints, pick.topic) && pick.score >= thresholds[pick.topic]
    ? { topic: pick.topic, hint: hints[pick.topic] } : null;
};
})();
`;
}
