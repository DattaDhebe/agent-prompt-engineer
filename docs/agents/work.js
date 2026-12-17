'use strict';

if (typeof workRules !== 'undefined' && typeof workScreens !== 'undefined') {
  const field = id => document.getElementById('work-' + id);
  const input = field('request');
  const { test, build } = workScreens.commands;
  field('recognition').textContent = 'The selector recognized ' + (test.hits + build.hits) + ' of ' +
    (test.eligible + build.eligible) + ' command questions and left ' + workScreens.untouchedControls +
    ' of 60 other requests alone.';

  // Synthetic identities only. This page cannot read a real project.
  function projectDemo() {
    const memory = workRules.commandMemory();
    const before = { fingerprint: 'a'.repeat(64), manager: 'npm', test: 'npm test', build: 'npm run build' };
    const mode = field('history').value;
    for (const session of ['b', mode === 'replay' ? 'b' : 'c']) {
      for (const command of [before.test, before.build]) {
        memory.observe({ before, after: before, session: session.repeat(64), command, exit: 0, verified: true });
      }
    }
    if (mode === 'failed') memory.observe({ before, after: before, exit: 1 });
    const after = mode === 'changed' ? { ...before, fingerprint: 'd'.repeat(64) } : before;
    const hint = memory.suggest(input.value, after);
    field('hint').textContent = hint?.text ?? ({
      confirmed: 'No hint. The question did not match one supported command.',
      replay: 'No hint. Two successes in the same session count once.',
      changed: 'No hint. The lockfile change invalidated the saved command.',
      failed: 'No hint. A failed attempt cleared the saved command.',
    })[mode];
    memory.clear();
  }
  for (const [id, example] of Object.entries({ test: input.defaultValue,
    build: 'What is the build command?', mixed: 'Run tests and write a bug report.' })) {
    field(id).addEventListener('click', () => { input.value = example; projectDemo(); });
  }
  input.addEventListener('input', projectDemo);
  field('history').addEventListener('change', projectDemo);
  projectDemo();

  function traceDemo() {
    const sample = field('cycle').value;
    const monitor = workRules.stallMonitor();
    const entries = [
      ['npm run lint', 'Missing script', 'a'],
      ['node --typo', 'Bad option', 'b'],
      ['cat absent.txt', 'No such file or directory', 'c'],
      ['npm ci', 'Network timeout', 'd'],
    ];
    const series = { alternate: [0, 1, 0, 1], triple: [0, 1, 2, 0, 1, 2], timeout: [3, 3, 3] }[sample] ?? [0, 0, 0];
    let warning;
    const list = field('events');
    list.replaceChildren();
    for (const [i, index] of series.entries()) {
      const [command, message, key] = entries[index];
      const event = { turn: sample === 'new' ? i + 1 : 1, revision: sample === 'progress' ? i : 0,
        status: 'failed', key: key.repeat(64), message };
      const advice = monitor.observe(event);
      if (advice) warning = 'After attempt ' + (i + 1) + ' · ' + advice.text;
      const row = document.createElement('li');
      const label = document.createElement('code');
      label.textContent = command;
      row.append(label, ' · ' + message);
      list.append(row);
    }
    field('advice').textContent = warning ?? ({
      progress: 'No advisory. A change to the project restarted the count.',
      new: 'No advisory. A new request starts a new count.',
      timeout: 'No advisory. A network timeout can be temporary.',
    })[sample];
  }
  for (const [key, label] of Object.entries({ exact: 'Same error', alternating: 'Same or alternating', diagnostic: 'Known diagnostic' })) {
    const result = workScreens.monitors[key];
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = label;
    row.append(name);
    row.insertCell().textContent = result.detected + '/' + (result.detected + result.missed);
    row.insertCell().textContent = result.falseAlarms + '/' + (result.falseAlarms + result.quiet);
    field('detections').append(row);
  }
  field('cycle').addEventListener('change', traceDemo);
  traceDemo();
}
