import { score } from './score.mjs';

const result = (status, reason, maxRateMultiplier = null) => ({ status, reason, maxRateMultiplier });

function limit({ baseline, optimized: secondary }, uses, rates) {
  if (!baseline.success || !secondary.success) {
    return result('inconclusive', 'Both models need successful tasks to compare cost per success.');
  }
  if (!baseline.costPerSuccess) return result('inconclusive', 'Baseline cost is zero.');
  if (secondary.first < baseline.first) return result('blocked', 'First-attempt accuracy declined.');

  // Express the budget in units of one successful task. Only token charges vary.
  const budget = 0.7 * baseline.costPerSuccess;
  const successes = uses * secondary.success / secondary.attempts;
  const fixed = (secondary.setup + secondary.extraCost * uses / secondary.attempts) / successes;
  const tokenCost = ['input', 'output', 'cacheRead', 'cacheWrite']
    .reduce((sum, key) => sum + secondary[key] * rates[key], 0) / 1e6 / secondary.success;
  const room = Math.abs(fixed / baseline.costPerSuccess - 0.7) < 8 * Number.EPSILON ? 0 : budget - fixed;
  if (room < 0) return result('blocked', 'Setup and extra charges exceed the budget even with free tokens.');
  if (!tokenCost) return result('unbounded', 'No priced secondary tokens. The multiplier has no effect.');
  if (!room) return result('bounded', 'Only free secondary tokens meet the target.', 0);
  const multiple = room / tokenCost;
  if (!Number.isFinite(multiple) || !multiple) throw new Error('Rate multiplier outside the supported numeric range.');
  if (Math.abs(multiple - 1) < 8 * Number.EPSILON) {
    return result('bounded', 'Baseline token rates are the limit (0% premium).', 1);
  }
  return result('bounded', 'Maximum multiple of baseline token rates for the 30% target.', multiple);
}

// One workload, with measured baseline and secondary arms. Use score's plan and
// row format with "secondary" in place of "optimized" for both setup and trials.
// A single multiplier applies to all four token rates. Setup and extras stay fixed.
export function routing(plan, rows) {
  if (!Array.isArray(rows) || !rows.some(row => row?.arm === 'secondary')) {
    throw new Error('Need measured secondary trials.');
  }
  const paired = rows.map(row => {
    if (row?.arm === 'baseline') return row;
    if (row?.arm !== 'secondary') throw new Error('Expected baseline or secondary trials.');
    return { ...row, arm: 'optimized' };
  });
  const setup = { baseline: plan.setup?.baseline, optimized: plan.setup?.secondary };
  const report = score({ ...plan, setup }, paired);
  const cap = run => limit(run, report.uses, report.rates);
  const aggregate = cap(report);
  const byRepeat = report.byRepeat.map(run => ({ repeat: run.repeat, ...cap(run) }));
  const checks = [aggregate, ...byRepeat];
  // Equal-price decisions may differ. Intersect the feasible rate ranges instead.
  let decision = checks.find(check => check.status === 'inconclusive');
  if (report.repeats < 2) decision = result('inconclusive', 'Need repeated trials.');
  if (!decision) {
    const blocked = checks.filter(check => check.status === 'blocked');
    if (blocked.length === checks.length) decision = aggregate;
    else if (blocked.length) decision = result('inconclusive', 'Route feasibility varies across repeats.');
    else decision = checks.reduce((a, b) =>
      (a.maxRateMultiplier ?? Infinity) <= (b.maxRateMultiplier ?? Infinity) ? a : b);
  }
  const { status, reason, maxRateMultiplier } = decision;
  return { status, reason, maxRateMultiplier, aggregate, byRepeat };
}
