import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { audit, analyzeTrace } from './audit.mjs';

// The first fixture increments turn per command, so it only tests whether
// advice leaks across requests. Leave those counts and thresholds intact.
export async function within() {
  const previous = await audit();
  const file = name => readText(new URL(name, import.meta.url));
  const plan = JSON.parse(await file('within.json'));
  for (const [name, expected] of Object.entries(plan.sources)) {
    if (sha256(await file(name)) !== expected) throw new Error('Changed source ' + name);
  }
  const read = async name => JSON.parse(await file('../../../test/fixtures/' + name + '.json'));
  const traces = await read('within-request');
  const first = await read('tool-stalls');
  const turns = t => new Set(t.events.map(e => e.turn)).size;
  const distinct = new Set([...first, ...traces].map(t => JSON.stringify(t.events)));
  if (distinct.size !== first.length + 48 || first.some(t => turns(t) !== t.events.length) ||
      traces.length !== 48 || new Set(traces.map(t => t.id)).size !== 48 ||
      traces.some(t => typeof t.stalled !== 'boolean' || !t.events.length || (t.stalled && turns(t) > 1)) ||
      traces.filter(t => t.stalled).length !== 20 || traces.filter(t => turns(t) === 1).length !== 42) {
    throw new Error('Unexpected panel.');
  }
  const observations = traces.map(t => ({ id: t.id, stalled: t.stalled, ...analyzeTrace(t.events) }));
  const monitors = Object.fromEntries(Object.keys(previous.monitors).map(rule => {
    const detected = observations.filter(t => t.stalled && t.warned[rule]).length;
    const falseAlarms = observations.filter(t => !t.stalled && t.warned[rule]).length;
    return [rule, { detected, missed: 20 - detected, falseAlarms, quiet: 28 - falseAlarms,
      passedScreen: detected >= 10 && falseAlarms === 0 }];
  }));
  return { monitors, observations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await within();
  console.log(JSON.stringify(process.argv[2] === '--details' ? result : result.monitors, null, 2));
}
