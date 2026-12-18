import { rejectionMonitor, repeatNote } from './rejection.mjs';

// Illustrative USD per million tokens, matching eval/agent/plan.json.
// The local server charges no API fees. Count each reported token once.
export const rates = Object.freeze({ input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 });
const money = n => n === null ? 'unavailable' : '$' + n.toFixed(8);
export const prices = 'Illustrative USD per million tokens · fresh $1 · output $4 · cache read $0.10 · cache write $1.25';

export function estimate(usage) {
  if (!Number.isFinite(usage?.extraCost) || usage.extraCost < 0) return null;
  let cost = 0;
  for (const [key, rate] of Object.entries(rates)) {
    if (!Number.isSafeInteger(usage[key]) || usage[key] < 0) return null;
    cost += usage[key] * rate;
  }
  if (!usage.output || !(usage.input || usage.cacheRead || usage.cacheWrite)) return null;
  return cost / 1e6 + usage.extraCost;
}

export const turnCost = usage => 'Estimated turn cost · ' + money(estimate(usage));

// Retain totals, the pending request and one in-memory answer fingerprint.
// A failed call without usage invalidates the price for the whole session.
export async function trackedSession({ lines, ask, log, prompt, advise = true }) {
  let tasks = 0, attempts = 0, first = 0, passed = 0, spend = 0;
  let pending = '', retry = false;
  let observe;
  function summary() {
    const complete = !pending && spend !== null;
    return { tasks, attempts, first, passed, unrated: Number(!!pending), spend,
      costPerSuccess: complete && passed ? spend / passed : null };
  }
  function report() {
    const { costPerSuccess, unrated } = summary();
    const firstRated = tasks - (retry ? 0 : unrated);
    const rate = (n, total) => total ? n + '/' + total : 'unrated';
    log('Tasks ' + tasks + ' · calls ' + attempts + ' · first pass ' + rate(first, firstRated) +
      ' · eventual pass ' + rate(passed, tasks - unrated) + (unrated ? ' · 1 unrated' : ''));
    log('Estimated total ' + money(spend) + ' · per success ' + money(costPerSuccess));
  }
  log(prices);
  log('Check each answer. /retry counts a failed attempt and repeats this task. /exit ends the session.');
  const next = () => prompt(pending ? '/pass · /fail · /retry > ' : 'Task > ');
  async function* read() {
    next();
    for await (const line of lines) {
      yield line;
      next();
    }
  }
  try {
    for await (const line of read()) {
      const cmd = line.trim();
      if (cmd === '/exit') break;
      if (!cmd) continue;
      if (pending) {
        if (cmd === '/pass' || cmd === '/fail') {
          if (cmd === '/pass') {
            if (!retry) first++;
            passed++;
          }
          pending = '';
          retry = false;
          observe = undefined;
          report();
          continue;
        }
        if (cmd !== '/retry') {
          log('Use /pass, /fail, /retry or /exit. No new request sent.');
          continue;
        }
        retry = true;
      } else {
        if (['/pass', '/fail', '/retry'].includes(cmd)) {
          log('Enter a task first.');
          continue;
        }
        tasks++;
        pending = line;
        observe = advise ? rejectionMonitor() : undefined;
      }
      attempts++;
      let usage;
      try {
        usage = await ask(pending);
      } catch (error) {
        spend = null;
        pending = '';
        throw error;
      }
      const cost = estimate(usage);
      spend = spend === null || cost === null ? null : spend + cost;
      log(turnCost(usage));
      if (observe?.(usage?.delivered)) log(repeatNote);
    }
  } finally {
    if (pending || spend === null) report();
  }
  return summary();
}
