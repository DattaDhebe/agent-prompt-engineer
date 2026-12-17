// Reprice only the public model-switch diagnostic. All series include a
// metered token-only warmup. No extra calls, fees or retries were observed.
export function switchPrice(report, percent) {
  if (!Number.isInteger(percent) || percent < 1 || percent > 200 || !report.limit || !report.stretch) {
    throw new Error('Choose a relative token price from 1% to 200% for a switch comparison.');
  }
  const multiplier = percent / 100;
  const scale = ({ baseline, optimized, repeat }) => {
    const priced = { ...optimized };
    if (priced.extraCost !== 0 || baseline.extraCost !== 0) throw new Error('Unexpected fixed charge.');
    for (const key of ['variableCost', 'setup', 'projectedCost', 'costPerSuccess']) {
      if (priced[key] !== null) priced[key] *= multiplier;
    }
    const savings = !baseline.costPerSuccess || !priced.costPerSuccess ? null :
      1 - priced.costPerSuccess / baseline.costPerSuccess;
    return { baseline, optimized: priced, savings, repeat };
  };
  const clears = bound => bound.status === 'bounded' && multiplier <= bound.maxRateMultiplier;
  return { ...scale(report), byRepeat: report.byRepeat.map(scale),
    gained: report.gained, lost: report.lost, limit: report.limit, stretch: report.stretch,
    clears30: clears(report.limit), clears50: clears(report.stretch) };
}
