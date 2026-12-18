// One tick is 1/20 of a microdollar. The two published rate cards are
// exact in these units, including cache reads ($0.10) and writes ($1.25).
const perDollar = 20_000_000n;
const prices = {
  observed: { input: 20n, output: 80n, cacheRead: 2n, cacheWrite: 25n },
  cold: { input: 20n, output: 80n, cacheRead: 20n, cacheWrite: 20n },
};
const count = n => Number.isSafeInteger(n) && n >= 0;
const ratio = (n, d) => Number(n) / Number(d);

function spend(arm, rates) {
  // Only the frozen zero-fee, zero-setup study has this cost model.
  if (arm.setup !== 0 || arm.extraCost !== 0 || !count(arm.success) || !arm.success) return null;
  let total = 0n;
  for (const [key, rate] of Object.entries(rates)) {
    if (!count(arm[key])) return null;
    total += BigInt(arm[key]) * rate;
  }
  return total;
}

function bound({ baseline: a, optimized: b }, rates) {
  if (!a || !b || a.unknownCalls !== 0 || a.variableCostIsMinimum ||
      !count(b.unknownCalls) || !b.unknownCalls) return null;
  const baseline = spend(a, rates);
  const known = spend(b, rates);
  if (!baseline || known === null) return null;

  // A nonnegative missing charge can only decrease savings. Compare the
  // known bill to 70% of the baseline cost per pass times short passes.
  // Round only the display values, never the inclusive target comparison.
  const reference = baseline * BigInt(b.success);
  const passes = BigInt(a.success);
  const allowance = 7n * reference;
  const denominator = 10n * passes;
  const remaining = allowance - known * denominator;
  return {
    maxSavings: ratio(reference - known * passes, reference),
    allowance: ratio(allowance, denominator * perDollar),
    known: ratio(known, perDollar),
    remaining: ratio(remaining, denominator * perDollar),
    ruledOut: remaining < 0n,
  };
}

// Diagnostic for the paired sample only. No unknown charge is assigned
// a price, and a nonnegative allowance cannot establish qualification.
export function limits({ results }) {
  const output = {};
  for (const [band, agents] of Object.entries(results)) {
    const rates = prices[band];
    const target = output[band] = {};
    for (const [agent, groups] of Object.entries(agents)) {
      target[agent] = {};
      for (const [name, group] of Object.entries(groups)) {
        const pinned = rates && Object.entries(rates).every(([key, value]) =>
          group.rates?.[key] === Number(value) / 20);
        const limit = row => pinned ? bound(row, rates) : null;
        target[agent][name] = { pooled: limit(group), byRepeat: group.byRepeat.map(limit) };
      }
    }
  }
  return output;
}
