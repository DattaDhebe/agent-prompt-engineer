import { pathToFileURL } from 'node:url';
import { score } from './score.mjs';

// Screen a frozen selector on development or previously scored baseline
// attempts before paying for candidate calls. No candidate answers or task
// text are required. This can rule out accuracy-only gains at fixed spend.
export function preflight(plan, rows) {
  if (!Array.isArray(rows) || rows.some(row => row?.arm !== 'baseline' ||
      typeof row.selected !== 'boolean' || row.first !== row.success)) {
    throw new Error('Expected single-attempt baseline rows with a boolean selected field.');
  }
  const setup = plan?.setup?.baseline;
  const report = score({ ...plan, setup: { baseline: setup, optimized: setup } }, [
    ...rows,
    ...rows.map(row => ({ ...row, arm: 'optimized',
      first: row.first || row.selected, success: row.success || row.selected })),
  ]);
  function limit({ baseline, optimized, savings }) {
    const failed = baseline.attempts - baseline.first;
    const reachable = optimized.first - baseline.first;
    // 1 - 0.7 * (passes + reachable) / passes, with exact integer numerator.
    const requiredSpendReduction = baseline.first && baseline.projectedCost
      ? Math.max(0, 3 * baseline.first - 7 * reachable) / (10 * baseline.first) : null;
    return { failed, reachable, bestSavingsAtEqualSpend: savings, requiredSpendReduction };
  }
  const aggregate = limit(report);
  const byRepeat = report.byRepeat.map(limit);
  const limits = [aggregate, ...byRepeat].map(item => item.requiredSpendReduction);
  const unknown = limits.includes(null) || report.repeats < 2;
  const reduction = unknown ? null : limits.reduce((a, b) => Math.max(a, b));
  return {
    status: unknown ? 'inconclusive' : reduction > 0 ? 'needs lower spend' : 'worth testing',
    minimumUniformSpendReduction: reduction, aggregate, byRepeat,
  };
}

async function main() {
  if (process.argv[2] === '--help') {
    console.log('node eval/agent/preflight.mjs [--stdin]\n' +
      'Default: replay classification baselines. With --stdin supply {plan, rows} as JSON.\n' +
      'Provide selected on each baseline row. Assumes one attempt per task and unchanged spend.\n' +
      'Output fractions are optimistic limits, never measured candidate savings.');
    return;
  }
  if (process.argv[2] === '--stdin') {
    let json = '';
    for await (const part of process.stdin.setEncoding('utf8')) json += part;
    const { plan, rows } = JSON.parse(json);
    console.log(JSON.stringify(preflight(plan, rows), null, 2));
    return;
  }
  if (process.argv.length > 2) throw new Error('Use --help for options.');
  const { protocol } = await import('./decision/run.mjs');
  const { readText } = await import('../run.mjs');
  const { baseline, optimized, planSha256 } = await protocol();
  const data = JSON.parse(await readText(new URL('decision/results.json', import.meta.url)));
  if (data.planSha256 !== planSha256) throw new Error('Different study.');
  const { repeats, rates, uses } = baseline.plan;
  for (const agent of Object.keys(baseline.plan.agents)) {
    const { setup, trials } = data.agents[agent].baseline;
    const warmup = Object.keys(rates).reduce((s, k) => s + rates[k] * setup[k], 0) / 1e6 + setup.extraCost;
    const plan = { ids: baseline.items.map(t => t.id), repeats, uses, rates, setup: { baseline: warmup } };
    const rows = trials.map((row, i) => {
      const original = baseline.schedule[i + 1];
      if (row.id !== original.id || row.repeat !== original.repeat) throw new Error('Unmatched trial.');
      return { ...row, arm: 'baseline', selected: original.request !== optimized.schedule[i + 1].request };
    });
    console.log(agent, preflight(plan, rows));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error('Invalid preflight inputs. See eval/agent/README.md.'); process.exitCode = 1; });
}
