// Cross-model diagnostic only. The study prices the warmup and every trial
// entirely in tokens, so one rate multiplier scales the full cost per success.
export function routeLimit(report, target = 0.30) {
  const unavailable = { status: 'undefined', maxRateMultiplier: null, limitingRepeat: null };
  if (!Number.isFinite(target) || target <= 0 || target >= 1 || report?.repeats !== 3 ||
      !Array.isArray(report.byRepeat) || report.byRepeat.length !== report.repeats) return unavailable;

  const valid = row => row?.extraCost === 0 &&
    Number.isSafeInteger(row.attempts) && Number.isSafeInteger(row.success) && Number.isSafeInteger(row.first) &&
    row.first >= 0 && row.first <= row.success && row.success > 0 && row.success <= row.attempts &&
    Number.isFinite(row.setup) && row.setup >= 0 && Number.isFinite(row.variableCost) && row.variableCost >= 0 &&
    Number.isFinite(row.costPerSuccess) && row.costPerSuccess > 0;
  let maxRateMultiplier = null, limitingRepeat = null, declined = false;
  for (const [index, run] of [report, ...report.byRepeat].entries()) {
    const { baseline, optimized } = run ?? {};
    if (!valid(baseline) || !valid(optimized) || baseline.attempts !== optimized.attempts ||
        (index && (run.repeat !== index || baseline.attempts * report.repeats !== report.baseline.attempts))) {
      return unavailable;
    }
    declined ||= optimized.first < baseline.first;
    const limit = (1 - target) * baseline.costPerSuccess / optimized.costPerSuccess;
    if (!Number.isFinite(limit) || limit <= 0) return unavailable;
    if (maxRateMultiplier === null || limit < maxRateMultiplier) {
      maxRateMultiplier = limit;
      limitingRepeat = index;
    }
  }
  if (declined) return { ...unavailable, status: 'accuracy' };
  // Mirror the scorer's tolerance for an inclusive target at equal prices.
  if (Math.abs(maxRateMultiplier - 1) < 8 * Number.EPSILON) maxRateMultiplier = 1;
  return { status: 'bounded', maxRateMultiplier, limitingRepeat };
}
