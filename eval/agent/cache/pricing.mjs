// Reprice the observed cache reads in this study only. Warmups here have
// no reads or writes, so their charges do not depend on the chosen rate.
export function atReadRate(report, fraction) {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) throw new Error('Invalid rate fraction.');
  function cost(row) {
    if (!row.success) return null;
    const { input, output, cacheWrite } = report.rates;
    const variable = row.extraCost + (row.input * input + row.output * output +
      row.cacheRead * fraction * input + row.cacheWrite * cacheWrite) / 1e6;
    return (row.setup * row.attempts / report.uses + variable) / row.success;
  }
  const comparisons = [report, ...report.byRepeat].map(({ baseline, optimized }) => {
    const a = cost(baseline), b = cost(optimized);
    return { original: a, stable: b, savings: a && b !== null ? 1 - b / a : null,
      declined: optimized.first < baseline.first };
  });
  const undefinedRun = comparisons.some(r => r.savings === null);
  const lostAccuracy = comparisons.some(r => r.declined);
  const moreReads = report.optimized.cacheRead > report.baseline.cacheRead;
  const meets = !undefinedRun && !lostAccuracy && moreReads &&
    comparisons.every(r => r.savings >= 0.3 - 8 * Number.EPSILON);
  return { ...comparisons[0], undefinedRun, lostAccuracy, moreReads, meets };
}
