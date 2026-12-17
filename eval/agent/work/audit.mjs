import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { createLoopGuard } from '../loops.mjs';
import { commandTopic, stallMonitor } from '../../../profiles/work.mjs';

const read = name => readText(new URL(name, import.meta.url));
const valid = n => Number.isSafeInteger(n) && n >= 0;
export const keyFor = ({ command, message }) => sha256(JSON.stringify([command, message]));

// All three monitors get the same observation at each step, never the label
// or a look ahead. A warning in a productive trace is always a false alarm.
export function analyzeTrace(events) {
  const exact = createLoopGuard();
  const alternating = createLoopGuard({ alternating: true });
  const monitor = stallMonitor();
  let previous = 0;
  const warned = { exact: 0, alternating: 0, diagnostic: 0 };
  let period = null;
  for (const [index, e] of events.entries()) {
    const { revision, turn, command, status, message } = e;
    if (!valid(revision) || !valid(turn) || turn < previous || !command?.trim() ||
        typeof message !== 'string' || !['ok', 'failed', 'interrupted', 'unknown'].includes(status)) {
      throw new Error('Unexpected event.');
    }
    previous = turn;
    const common = { turn, history: revision, operation: 'c' + sha256(command).slice(0, 31),
      failure: 'f' + sha256(message).slice(0, 31), outcome: status === 'failed' ? 'failure' : status };
    if (exact(common)) warned.exact ||= index + 1;
    if (alternating(common)) warned.alternating ||= index + 1;
    const result = monitor.observe({ status, revision, turn, message, key: keyFor(e) });
    if (result) { warned.diagnostic ||= index + 1; period ??= result.period; }
  }
  return { warned, period };
}

export async function audit() {
  const plan = JSON.parse(await read('plan.json'));
  const fixtures = {};
  for (const [name, expected] of Object.entries(plan.sources)) {
    const content = await read(name);
    if (sha256(content) !== expected) throw new Error('Changed study input ' + name);
    if (name.endsWith('.json')) fixtures[name.split('/').at(-1)] = JSON.parse(content);
  }
  const prompts = fixtures['project-command-intent.json'];
  const traces = fixtures['tool-stalls.json'];
  if (prompts.length !== 96 || new Set(prompts.map(t => t.request)).size !== 96 ||
      prompts.some(t => !t.request?.trim() || !['test', 'build', null].includes(t.topic)) ||
      prompts.filter(t => t.topic === 'test').length !== 18 || prompts.filter(t => t.topic === 'build').length !== 18 ||
      traces.length !== 40 || new Set(traces.map(t => JSON.stringify(t.events))).size !== 40 ||
      new Set(traces.map(t => t.id)).size !== 40 || traces.some(t => typeof t.stalled !== 'boolean' || !t.events?.length) ||
      traces.filter(t => t.stalled).length !== 16) throw new Error('Unexpected task panel.');
  const requests = prompts.map(({ request, topic }) => ({ topic, selected: commandTopic(request) }));
  const commands = Object.fromEntries(['test', 'build'].map(kind => [kind, {
    eligible: requests.filter(t => t.topic === kind).length,
    hits: requests.filter(t => t.topic === kind && t.selected === kind).length,
    wrong: requests.filter(t => t.topic !== kind && t.selected === kind).length,
  }]));
  const observations = traces.map(({ id, stalled, events }) => ({ id, stalled, ...analyzeTrace(events) }));
  const monitors = Object.fromEntries(['exact', 'alternating', 'diagnostic'].map(rule => [rule, {
    stalled: observations.filter(t => t.stalled).length,
    detected: observations.filter(t => t.stalled && t.warned[rule]).length,
    controls: observations.filter(t => !t.stalled).length,
    falseAlarms: observations.filter(t => !t.stalled && t.warned[rule]).length,
  }]));
  return { commands, untouchedControls: requests.filter(t => t.topic === null && t.selected === null).length,
    monitors, observations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { observations, ...summary } = await audit();
  console.log(JSON.stringify(process.argv[2] === '--details' ? { ...summary, observations } : summary, null, 2));
}
