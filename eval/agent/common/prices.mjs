import { source, protocol } from './run.mjs';
import { verify } from './report.mjs';

// Keep the original measurements and the two qualification prices immutable.
// A user can reprice warmups only if we retain their separate token counts.
export async function comparison() {
  const data = JSON.parse(await source('results.json'));
  return withWarmups(verify(await protocol(), data), data);
}

export function withWarmups(report, data) {
  const warmups = {};
  for (const { agent, arm, repeat, setup } of data.blocks) {
    const byArm = warmups[agent] ??= { baseline: [], optimized: [] };
    byArm[arm][repeat - 1] = setup;
  }
  return { ...report, warmups };
}

// This function is also bundled for the browser. Use only for these verified
// runs with one attempt per task and no writes. Missing prices never mean free.
export function reprice(report, warmups, rates) {
  const { input, cacheRead, output } = rates;
  if (![input, cacheRead, output].every(n => Number.isFinite(n) && n >= 0 && n <= 1e6) ||
      !input || !output) return null;
  const spend = r => {
    if (r.cacheWrite) throw new Error('A cache write rate would be required.');
    return r.extraCost + (r.input * input + r.cacheRead * cacheRead + r.output * output) / 1e6;
  };
  const price = (run, arm) => {
    const row = run[arm];
    if (!row.success) return null;
    const setup = warmups[arm];
    const cost = run.repeat ? spend(setup[run.repeat - 1]) :
      setup.reduce((sum, r) => sum + spend(r), 0) / setup.length;
    return (spend(row) + cost * row.attempts / report.uses) / row.success;
  };
  const runs = [report, ...report.byRepeat].map(run => {
    const baseline = price(run, 'baseline');
    const optimized = price(run, 'optimized');
    return { baseline, optimized, savings: baseline && optimized !== null ? 1 - optimized / baseline : null,
      declined: run.optimized.first < run.baseline.first };
  });
  const undefinedCost = runs.some(r => r.savings === null);
  const lostAccuracy = runs.some(r => r.declined);
  const meets = !undefinedCost && !lostAccuracy && runs.every(r => r.savings >= 0.3 - 8 * Number.EPSILON);
  return { runs, undefinedCost, lostAccuracy, meets };
}
