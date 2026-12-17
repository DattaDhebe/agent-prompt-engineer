import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { audit, analyzeTrace } from '../eval/agent/work/audit.mjs';
import { within } from '../eval/agent/work/within.mjs';
import { source } from '../eval/agent/work/run.mjs';
import { commandMemory, commandTopic, stallMonitor, pauseAdvice } from '../profiles/work.mjs';
import { browserWork } from '../scripts/export-agent-results.mjs';

const read = async name => JSON.parse(await source('../../../test/fixtures/' + name + '.json'));
const browser = runInNewContext(await browserWork() + '\nworkRules');

test('separate the first command and cross-request tests from the within-request screen', async () => {
  const first = await audit();
  for (const kind of ['test', 'build']) assert.deepEqual(first.commands[kind], { eligible: 18, hits: 5, wrong: 0 });
  assert.equal(first.untouchedControls, 60);
  for (const item of Object.values(first.monitors)) {
    assert.deepEqual(item, { stalled: 16, detected: 0, controls: 24, falseAlarms: 0 });
  }
  const { monitors, observations } = await within();
  assert.deepEqual(Object.values(monitors).map(m => [m.detected, m.falseAlarms, m.passedScreen]),
    [[12, 4, false], [16, 4, false], [8, 0, false]]);
  assert.equal(observations.length, 48);
  assert.deepEqual(new Set(observations.map(t => t.period)), new Set([null, 1, 2, 3]));
  for (const row of await read('project-command-intent')) {
    assert.equal(browser.commandTopic(row.request), commandTopic(row.request));
  }
});

test('memory needs two verified sessions, remains local and clears after uncertainty', () => {
  for (const create of [commandMemory, browser.commandMemory]) {
    const memory = create();
    const state = { fingerprint: 'a'.repeat(64), manager: 'npm', test: 'npm test', build: 'npm run build' };
    const event = { before: state, after: state, session: 'b'.repeat(64), command: state.test, exit: 0, verified: true };
    const suggest = (query = 'Test command?') => memory.suggest(query, state);
    for (const bad of [{ verified: false }, { exit: 1 }, { command: 'npm test && echo secret' },
      { before: null }, { after: {} }, { session: 'unknown' }, { command: 'pnpm test' }]) {
      assert.equal(suggest(), null);
      memory.observe(event);
      memory.observe(event);
      assert.equal(suggest(), null);
      memory.observe({ ...event, session: 'c'.repeat(64) });
      assert.equal(suggest()?.command, state.test);
      assert.equal(suggest('Build command?'), null);
      assert.equal(suggest('Run tests and build.'), null);
      assert.equal(suggest('Use pnpm only.'), null);
      memory.observe({ ...event, ...bad });
      assert.equal(suggest(), null);
    }
    const other = create();
    memory.observe(event);
    memory.observe({ ...event, session: 'c'.repeat(64) });
    assert.equal(other.suggest('Test command?', state), null);
    assert.equal(memory.suggest('Test command?', { ...state, fingerprint: 'b'.repeat(64) }), null);
    assert.equal(suggest(), null);
  }
});

test('the browser monitor reproduces the position of each advisory on both panels', async () => {
  for (const name of ['tool-stalls', 'within-request']) {
    for (const { events } of await read(name)) {
      const expected = analyzeTrace(events);
      const monitor = browser.stallMonitor();
      const keys = new Map();
      const turns = new Set();
      let position = 0;
      for (const [i, e] of events.entries()) {
        const id = JSON.stringify([e.command, e.message]);
        if (!keys.has(id)) keys.set(id, keys.size.toString(16).padStart(64, '0'));
        const result = monitor.observe({ ...e, key: keys.get(id) });
        if (result) {
          assert.equal(result.text, pauseAdvice);
          assert.ok(!turns.has(e.turn));
          turns.add(e.turn);
          if (!position) position = i + 1;
        }
      }
      assert.equal(position, expected.warned.diagnostic);
    }
  }
});

test('never echo diagnostics or give more than one advisory per turn', () => {
  const event = { turn: 1, revision: 0, key: 'f'.repeat(64), status: 'failed', message: 'Missing script: private' };
  for (const change of [{ status: 'ok' }, { key: 'unknown' }, { revision: 1 }, { status: 'unknown' },
    { message: 'Network timeout' }, { status: 'interrupted' }, { message: 'x'.repeat(17000) }]) {
    const monitor = stallMonitor();
    for (const e of [event, event, { ...event, ...change }, event, event]) assert.equal(monitor.observe(e), null);
    assert.deepEqual(monitor.observe(event), { period: 1, text: pauseAdvice });
    assert.doesNotMatch(pauseAdvice, /private/);
    for (let i = 0; i < 10; i++) assert.equal(monitor.observe(event), null);
  }
});
