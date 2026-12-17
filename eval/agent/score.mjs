const tokenKeys = ['input', 'output', 'cacheRead', 'cacheWrite'];
const arms = ['baseline', 'optimized'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const money = n => Number.isFinite(n) && n >= 0;

function validate({ ids, repeats, uses, rates, setup }, rows) {
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id.trim()) ||
      new Set(ids).size !== ids.length) throw new Error('Expected unique task IDs.');
  if (!count(repeats) || !repeats || !count(uses) || !uses) throw new Error('Invalid repeats or uses.');
  if (tokenKeys.some(key => !money(rates?.[key])) || arms.some(arm => !money(setup?.[arm]))) {
    throw new Error('Invalid rates or setup costs.');
  }
  if (!Array.isArray(rows)) throw new Error('Expected trial rows.');
  const known = new Set(ids);
  const seen = new Set();
  let paired = false;
  for (const row of rows) {
    if (!known.has(row?.id) || !arms.includes(row.arm) || !count(row.repeat) ||
        !row.repeat || row.repeat > repeats) throw new Error('Unexpected trial ID, arm or repeat.');
    const key = JSON.stringify([row.arm, row.repeat, row.id]);
    if (seen.has(key)) throw new Error('Duplicate trial ' + key);
    seen.add(key);
    paired ||= row.arm === 'optimized';
    if (typeof row.first !== 'boolean' || typeof row.success !== 'boolean' || (row.first && !row.success)) {
      throw new Error('Invalid first or eventual result for ' + key);
    }
    if (!money(row.extraCost) || tokenKeys.some(k => !count(row[k]))) {
      throw new Error('Invalid usage for ' + key);
    }
  }
  // Given valid unique keys, matching cardinality proves every planned trial is present.
  if (seen.size !== ids.length * repeats * (paired ? 2 : 1)) throw new Error('Missing planned trials.');
  return paired;
}

function summarize(rows, rates, setup, uses) {
  const attempts = rows.length;
  const sum = key => rows.reduce((n, row) => n + Number(row[key]), 0);
  const first = sum('first');
  const success = sum('success');
  const tokens = Object.fromEntries(tokenKeys.map(key => [key, sum(key)]));
  if (!Object.values(tokens).every(count)) throw new Error('Token totals exceed the safe integer range.');
  const extraCost = sum('extraCost');
  const variableCost = tokenKeys.reduce((n, key) => n + tokens[key] * rates[key], 0) / 1e6 + extraCost;
  // Failed tasks still consume resources. Amortize setup over requests, including failures.
  const projectedCost = setup + variableCost * uses / attempts;
  const costPerSuccess = success ? projectedCost / (uses * success / attempts) : null;
  if (!money(projectedCost) || (success && !money(costPerSuccess))) throw new Error('Cost overflow.');
  return {
    attempts, first, success, firstAccuracy: first / attempts, eventualAccuracy: success / attempts,
    ...tokens, extraCost, variableCost, setup, projectedCost, costPerSuccess,
  };
}

function compare(plan, rows, paired) {
  const arm = name => summarize(rows.filter(r => r.arm === name), plan.rates, plan.setup[name], plan.uses);
  const baseline = arm('baseline');
  const optimized = paired ? arm('optimized') : null;
  const reasons = [];
  let savings = null;
  if (!optimized) reasons.push('Baseline only.');
  if (!baseline.success || optimized?.success === 0) reasons.push('Zero successful tasks in an arm.');
  if (baseline.costPerSuccess === 0) reasons.push('Baseline cost is zero.');
  if (!reasons.length) {
    savings = 1 - optimized.costPerSuccess / baseline.costPerSuccess;
    if (!Number.isFinite(savings)) throw new Error('Savings outside the supported numeric range.');
    // Ignore floating point noise at the inclusive 30% boundary.
    if (Math.abs(savings - 0.3) < 8 * Number.EPSILON) savings = 0.3;
    if (savings < 0.3) reasons.push('Savings below 30%.');
  }
  if (optimized && optimized.first < baseline.first) reasons.push('First-attempt accuracy declined.');
  return { baseline, optimized, savings, meetsTarget: !reasons.length, reasons };
}

// One agent, model and workload per scorecard. Each row includes all calls and retries
// for one planned task. Token classes are disjoint and rates are per million tokens.
// These are estimates. Accuracy and relative savings are fractions, not percentages.
export function score(plan, rows) {
  const paired = validate(plan, rows);
  const { uses, repeats, rates } = plan;
  const total = compare(plan, rows, paired);
  const byRepeat = Array.from({ length: repeats }, (_, index) => {
    const repeat = index + 1;
    return { repeat, ...compare(plan, rows.filter(r => r.repeat === repeat), paired) };
  });
  const reasons = [...total.reasons];
  if (repeats < 2) reasons.push('Need repeated trials.');
  const undefinedRepeat = paired && byRepeat.some(run => run.savings === null);
  if (undefinedRepeat) reasons.push('Cost comparison undefined in at least one repeat.');
  const inconsistent = byRepeat.some(run => run.meetsTarget !== total.meetsTarget);
  if (inconsistent) reasons.push('Target decision varies across repeats.');
  const inconclusive = total.savings === null || repeats < 2 || undefinedRepeat || inconsistent;
  return { uses, repeats, rates, ...total, byRepeat, reasons, inconclusive, meetsTarget: !reasons.length };
}
