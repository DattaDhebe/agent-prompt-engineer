import { readText } from '../../run.mjs';
import { protocol } from './run.mjs';
import { verify } from './report.mjs';

// A what-if calculation only. Hold spending fixed, keep every original pass,
// and credit the selector at most one new pass per reached baseline failure.
// Test the repeat thresholds AND the pooled threshold before taking a minimum.
export function accuracyBudget(report, percent, chargeDevelopment = false) {
  if (!Number.isInteger(percent) || percent < 0 || percent > 50) throw new Error('Use a target from 0 to 50%.');
  const extra = chargeDevelopment ? report.developmentCost : 0;
  function minimum({ baseline: a, optimized: b }) {
    if (!a.first || !a.projectedCost) return null;
    const threshold = (b.projectedCost + extra) * a.first / (a.projectedCost * (1 - percent / 100));
    const required = Math.ceil(threshold - 8 * Number.EPSILON * Math.max(1, threshold));
    return Math.max(0, required - a.first);
  }
  const total = minimum(report);
  const rounds = report.byRepeat.map(minimum);
  const reachable = report.byRepeat.map(r => r.reachedFailures);
  const atMost = reachable.reduce((sum, n) => sum + n, 0);
  const need = total === null || rounds.includes(null) ? null :
    Math.max(total, rounds.reduce((sum, n) => sum + n, 0));
  const possible = need !== null && need <= atMost && rounds.every((n, i) => n <= reachable[i]);
  const beyondPerfect = need !== null && (need > report.baseline.attempts - report.baseline.first ||
    report.byRepeat.some(({ baseline }, i) => rounds[i] > baseline.attempts - baseline.first));
  const recoveries = report.baseline.first + atMost;
  const projected = report.optimized.projectedCost + extra;
  const best = recoveries && report.baseline.costPerSuccess
    ? 1 - projected * report.baseline.attempts / (report.uses * recoveries * report.baseline.costPerSuccess) : null;
  return { atMost, need, possible, beyondPerfect, best };
}

export async function verifiedDecision() {
  const read = async path => JSON.parse(await readText(new URL(path, import.meta.url)));
  const study = await protocol();
  const data = await read('results.json');
  const development = await read('development.json');
  const verified = await verify(study, data);
  for (const view of Object.values(verified.results)) {
    for (const [agent, { classification: report }] of Object.entries(view)) {
      const runs = data.agents[agent];
      const selected = runs.baseline.trials.map((_, i) =>
        study.baseline.schedule[i + 1].request !== study.optimized.schedule[i + 1].request);
      for (const round of report.byRepeat) {
        round.reachedFailures = runs.baseline.trials.filter((row, i) =>
          selected[i] && row.repeat === round.repeat && !row.first).length;
      }
      const keys = Object.keys(report.rates);
      const pilots = development[agent];
      if (Object.keys(pilots).length !== 4) throw new Error('Missing pilot usage.');
      report.developmentCost = [19, 19, 13, 13].reduce((sum, count, i) => {
        const pilot = pilots['pilot' + (i + 1)];
        if (pilot.calls !== count || pilot.extraCost !== 0 || pilot.cacheWrite !== 0 ||
            Object.keys(pilot).length !== keys.length + 2 || !pilot.input || !pilot.output ||
            keys.some(k => !Number.isSafeInteger(pilot[k]) || pilot[k] < 0)) throw new Error('Invalid pilot usage.');
        return sum + keys.reduce((cost, k) => cost + pilot[k] * report.rates[k], 0) / 1e6;
      }, 0);
    }
  }
  return verified;
}
