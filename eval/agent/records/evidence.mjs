import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { pending, protocol, verify } from './run.mjs';
import { validateUsage } from '../delivery/run.mjs';
import { recordValue } from '../../../profiles/records.mjs';
import { literalValue } from '../../../profiles/literal.mjs';

const source = path => readText(new URL(path, import.meta.url));
const guardHash = 'cd5dffb0f36f217658ff2c505fd48d29ce432f7dea25e9127d0c03a13f06876e';
const checksHash = '8dd573c8b54ebd61c03d7db76f71fdc9df9eebdcb5c3f13eb26647f2b55986fc';
const partialHash = 'cbee6cc26e3047e166cfb7928eae736afb5d7fe5d5d5d23726a720ac0cad10fb';

// The later guard is eligible only if every measured answer and deferral
// is identical to the frozen rule and the independent negatives all defer.
export async function safety(study) {
  const guard = await source('../../../profiles/literal.mjs');
  const checks = await source('../../../test/fixtures/lookup-transformations.json');
  if (sha256(guard) !== guardHash || sha256(checks) !== checksHash) throw new Error('Changed guard or safety checks.');
  const negatives = JSON.parse(checks);
  const panel = JSON.parse(await source('../../../test/fixtures/records-intent.json'));
  const earlier = [...study.items, ...panel];
  if (negatives.length !== 50 || new Set(negatives).size !== negatives.length ||
      negatives.some(text => !text.trim() || earlier.some(t => t.request === text))) throw new Error('Invalid safety checks.');
  const changed = earlier.filter(t => recordValue(t.request) !== literalValue(t.request)).length;
  const unsafe = fn => negatives.filter(t => fn(t) !== null).length;
  return { total: negatives.length, original: unsafe(recordValue), guarded: unsafe(literalValue), checked: earlier.length, changed };
}

export async function interruption(study) {
  const raw = await source('interruption.json');
  if (sha256(raw) !== partialHash) throw new Error('Missing or changed interruption.');
  const record = JSON.parse(raw);
  const run = pending(study, 'optimized');
  if (record.agent !== 'codex' || record.planSha256 !== run.planSha256 ||
      record.version !== study.plan.agents.codex || !/^[a-f0-9]{64}$/.test(record.toolsHash) ||
      record.calls.length !== 10 || record.interruption.usage !== null) throw new Error('Invalid partial run.');
  validateUsage('codex', record.setup, true);
  for (const [i, call] of [...record.calls, record.interruption].entries()) {
    const task = run.schedule[i + 1];
    if (task.id !== call.id || task.repeat !== call.repeat) throw new Error('Unmatched partial call.');
    if (i < record.calls.length) validateUsage('codex', call, false);
  }
  return record;
}

export function interruptionCost(partial, rates) {
  const measured = [partial.setup, ...partial.calls];
  const amount = measured.reduce((sum, row) => sum + row.extraCost +
    Object.entries(rates).reduce((n, [kind, price]) => n + row[kind] * price, 0) / 1e6, 0);
  return { amount, metered: partial.calls.length, passed: partial.calls.filter(t => t.pass).length, unmetered: 1 };
}

// Never upgrade the original comparison. The interrupted attempt cannot be
// assigned zero cost, even after a new block finishes without interruption.
export async function assess(study, data) {
  const report = await verify(study, data);
  const partial = await interruption(study);
  const guard = await safety(study);
  for (const view of Object.values(report.results)) {
    for (const [agent, { extraction: r }] of Object.entries(view)) {
      if (agent === 'codex') {
        if (partial.toolsHash !== data.agents[agent].toolsHash) throw new Error('Different tools after interruption.');
        r.interruption = interruptionCost(partial, r.rates);
        r.inconclusive = true;
        r.reasons.push('The earlier attempt has an unmetered failure. Total cost is unknown.');
      }
      if (guard.changed || guard.guarded) r.reasons.push('The additional safety check failed.');
      if (r.reasons.length) r.meetsTarget = false;
    }
  }
  return { ...report, guard };
}

export async function published() {
  return assess(await protocol(), JSON.parse(await source('results.json')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await published(), null, 2));
}
