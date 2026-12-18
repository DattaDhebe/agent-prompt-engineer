'use strict';

const taskBills = (() => {
  const scale = 1000000000n;

  function count(value, label, min = 0) {
    if (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) < min || Number(value) > 1000000) {
      throw new Error(label + ' must be a whole number from ' + min + ' to 1,000,000.');
    }
    return Number(value);
  }

  function dollars(value, label) {
    if (typeof value !== 'string' || !/^(?:\d+|\d*\.\d{1,9})$/.test(value)) {
      throw new Error('Enter ' + label + ' in USD with up to nine decimal places.');
    }
    const [whole, fraction = ''] = value.split('.');
    if (whole.length > 308) throw new Error('The dollar amount is too large.');
    return BigInt(whole + fraction.padEnd(9, '0'));
  }

  function ratio(a, b) {
    const value = Number(a) / Number(b);
    if (!Number.isFinite(value) || !Number.isFinite(Number(b))) {
      throw new Error('The dollar amounts are too large to compare.');
    }
    return value;
  }

  function entry(data, label) {
    const tasks = count(data?.tasks, label + ' tasks', 1);
    const first = count(data.first, label + ' first passes');
    const success = count(data.success, label + ' eventual passes');
    const attempts = count(data.attempts, label + ' attempts');
    const spend = dollars(data.spend, label + ' spend');
    if (success > tasks) throw new Error(label + ' eventual passes cannot exceed tasks.');
    if (first > success) throw new Error(label + ' first passes cannot exceed eventual passes.');
    if (attempts < tasks + success - first) {
      throw new Error(label + ' needs at least one attempt per task and one retry per later pass.');
    }
    return { tasks, first, success, attempts, spend };
  }

  function compare(input) {
    const { matched, rounds, setup } = input ?? {};
    if (typeof matched !== 'boolean') throw new Error('Indicate whether the comparisons match.');
    if (!Array.isArray(rounds) || rounds.length < 1 || rounds.length > 8) {
      throw new Error('Enter one to eight repeats.');
    }
    const volume = BigInt(count(input.volume, 'Expected use', 1));
    const fees = {
      baseline: dollars(setup?.baseline, 'baseline setup'),
      optimized: dollars(setup?.optimized, 'optimized setup'),
    };
    const pairs = Array.from(rounds, (round, i) => ({
      baseline: entry(round?.baseline, 'Repeat ' + (i + 1) + ' baseline'),
      optimized: entry(round?.optimized, 'Repeat ' + (i + 1) + ' optimized'),
    }));
    if (pairs.some(p => p.baseline.tasks !== p.optimized.tasks || p.baseline.tasks !== pairs[0].baseline.tasks)) {
      throw new Error('Use the same task count for both setups and every repeat.');
    }

    function summarize(rows, arm) {
      const sum = (key, zero = 0) => rows.reduce((n, row) => n + row[arm][key], zero);
      const tasks = sum('tasks');
      const success = sum('success');
      const spend = sum('spend', 0n);
      // The exact bill is in billionths of a dollar times the reuse volume.
      // Allocate setup once per task, including failures and excluding retries.
      const bill = spend * volume + fees[arm] * BigInt(tasks);
      return { bill, stats: {
        tasks, first: sum('first'), success, attempts: sum('attempts'),
        spend: ratio(spend, scale), total: ratio(bill, volume * scale),
        costPerSuccess: success ? ratio(bill, volume * scale * BigInt(success)) : null,
      } };
    }

    const reasons = new Set();
    if (!matched) reasons.add('Confirm that tasks and conditions match.');
    if (pairs.length < 2) reasons.add('Run at least two repeats.');
    let inconclusive = reasons.size > 0;
    let stretch = true;
    function score(rows) {
      const { bill: a, stats: baseline } = summarize(rows, 'baseline');
      const { bill: b, stats: optimized } = summarize(rows, 'optimized');
      const result = { baseline, optimized, savings: null, meetsTarget: false };
      if (!matched) return result;
      if (!baseline.success || !optimized.success) {
        reasons.add('Each setup needs a correct result in every repeat to compare costs.');
        inconclusive = true;
      } else if (!a) {
        reasons.add('Baseline cost is zero in at least one repeat.');
        inconclusive = true;
      } else {
        // Cross-multiply before dividing so inclusive targets survive rounding.
        const before = a * BigInt(optimized.success);
        const saved = before - b * BigInt(baseline.success);
        result.savings = ratio(saved, before);
        result.meetsTarget = saved * 10n >= before * 3n && optimized.first >= baseline.first;
        if (saved * 10n < before * 3n) reasons.add('Savings must reach 30% overall and in each repeat.');
        if (saved * 2n < before) stretch = false;
      }
      if (optimized.first < baseline.first) reasons.add('First-attempt accuracy fell in at least one repeat.');
      return result;
    }

    const pooled = score(pairs);
    const byRepeat = pairs.map(pair => score([pair]));
    const meetsTarget = !inconclusive && pooled.meetsTarget && byRepeat.every(r => r.meetsTarget);
    return { ...pooled, byRepeat, meetsTarget, stretch: meetsTarget && stretch, inconclusive, reasons: [...reasons] };
  }

  return { compare };
})();

if (typeof module !== 'undefined') module.exports = taskBills;
