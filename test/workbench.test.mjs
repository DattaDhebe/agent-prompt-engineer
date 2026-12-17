import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const context = {};
vm.runInNewContext(read('docs/workbench.js'), context);
const { buildTemplate, project, presets } = context;
const defaults = { pi: '1', po: '4', uses: 200 };

test('setup uses the current Git tag and published instruction assets for the chosen mode', () => {
  const version = JSON.parse(read('package.json')).version;
  const base = 'npx --ignore-scripts github:DattaDhebe/agent-prompt-engineer#v' + version + ' --target .';
  for (const [mode, file] of Object.entries({
    project: 'agent-instructions.zip', agents: 'AGENTS.md', copilot: 'AGENTS.md',
    skill: 'agent-prompt-engineer.zip', claude: 'agent-prompt-engineer.zip',
  })) {
    const { command, url } = context.setupFor(mode, version);
    assert.equal(command, mode === 'project' ? base : base + ' --mode ' + mode);
    assert.equal(url, 'https://github.com/DattaDhebe/agent-prompt-engineer/releases/download/v0.4.1/' + file);
  }
  for (const agent of ['codex', 'claude']) {
    const item = context.setupFor('local-' + agent, version);
    assert.equal(item.command, base.replace(' --target .', ' ask ' + agent));
    assert.equal(item.local, true);
    assert.match(item.advice, /read-only/);
    assert.match(item.advice, /qwen2.5-coder:7b/);
    assert.ok(read('docs/index.html').includes('value="local-' + agent + '"'));
  }
  assert.throws(() => context.setupFor('unknown', version));
  assert.throws(() => context.setupFor('project', '1.2.3 --other'));
});

test('existing project setup starts in preview and only offers known merge actions', () => {
  const version = JSON.parse(read('package.json')).version;
  const base = context.setupFor('project', version).command;
  assert.equal(context.setupFor('merge', version).command, base + ' --merge --dry-run');
  const html = read('docs/index.html');
  for (const [step, flags] of Object.entries({
    preview: '--merge --dry-run', apply: '--merge', check: '--check',
    restore: '--undo-merge --dry-run', undo: '--undo-merge',
  })) {
    const setup = context.setupFor('merge', version, step);
    assert.equal(setup.command, base + ' ' + flags);
    assert.equal(setup.url, 'https://github.com/DattaDhebe/agent-prompt-engineer#existing-project-instructions');
    assert.ok(html.includes('value="' + step + '"'));
  }
  assert.throws(() => context.setupFor('merge', version, 'undo --target elsewhere'));
  assert.throws(() => context.setupFor('merge', version, 'constructor'));
});

test('calculator presets match local model records including validation and generation', () => {
  for (const preset of presets()) {
    assert.equal(context.demoLink('savings', preset.run),
      'https://dattadhebe.github.io/agent-prompt-engineer/#savings/' + preset.run);
    const report = JSON.parse(read('eval/' + preset.run + '-results.json'));
    const setup = preset.run === 'replay' ? JSON.parse(read('eval/logs-results.json')).setup : report.setup;
    const { baseline, guided } = report.totals;
    assert.equal(preset.batch, report.cases.length);
    assert.deepEqual([preset.bi, preset.bo, preset.ci, preset.co, preset.si, preset.so],
      [baseline.input, baseline.output, guided.input, guided.output, setup.input, setup.output]);
    const r = project({ ...defaults, ...preset });
    assert.ok(!r.error);
    assert.equal(r.netTokens, report.totals.savedTokens * defaults.uses / preset.batch - setup.total);
  }
});

test('ticket holdout link projects 200 uses with both rounds of setup and no private data', () => {
  const base = 'https://dattadhebe.github.io/agent-prompt-engineer/#savings';
  const preset = presets().find(item => item.run === 'triage-holdout');
  const report = JSON.parse(read('eval/triage-holdout-results.json'));
  assert.notEqual(preset.label, 'Ticket routing');
  for (const id of ['unknown', 'triage-holdout/private', 'triage-holdout?draft=abc', undefined]) {
    assert.equal(context.demoLink('savings', id), base);
  }
  const cost = project({ ...defaults, ...preset });
  assert.equal(report.projection.uses, defaults.uses);
  assert.equal(cost.netTokens, report.projection.netTokens);
  assert.equal(cost.netTokens, 1617);
  assert.equal(cost.delta, 0.00123);
  assert.equal(cost.breakEven, 167n);
  assert.equal(project({ ...defaults, ...preset, po: 1 }).breakEven, BigInt(report.tokens.breakEvenUses));
});

test('separate input and output rates can flip the decision', () => {
  const run = values => project({ ...defaults, ...presets()[0], ...values });
  assert.equal(run({}).netTokens, 493);
  assert.equal(run({}).breakEven, 181n);
  assert.equal(run({}).delta, 0.000229);
  assert.equal(run({ po: 1 }).breakEven, 159n);
  assert.ok(run({ uses: 180 }).delta < 0);
  assert.ok(run({ uses: 181 }).delta > 0);
  assert.equal(run({ pi: 0 }).breakEven, null);
  assert.equal(run({ si: 0, so: 0 }).breakEven, 0n);
  const tie = run({ bi: 37, bo: 2, ci: 35, co: 3, si: 0, so: 0, pi: '.1', po: '.2' });
  assert.equal(tie.delta, 0);
  assert.equal(tie.breakEven, null);
});

test('rejects invalid or missing usage numbers instead of projecting a saving', () => {
  for (const fields of [{ uses: 0 }, { batch: 0 }, { bi: '3.1' }, { ci: '' }, { co: '1e3' },
    { pi: -1 }, { pi: 0, po: 0 }, { so: NaN }, { po: '0.0000001' }]) {
    assert.ok(project({ ...defaults, ...presets()[0], ...fields }).error);
  }
});

test('builds reusable prompts without silently duplicating an existing variable', () => {
  const ready = buildTemplate('Translate {{passage}} into {{language}}.', '', 'Preserve names.', 'passage');
  assert.equal(ready.text, 'Translate {{passage}} into {{language}}.\n\nPreserve names.');
  assert.equal(buildTemplate('Translate.', '', '', 'source text').token, '{{source_text}}');
  assert.equal(buildTemplate('लिखें', '', '', 'सूचना').token, '{{सूचना}}');
  assert.ok(buildTemplate(' ', 'rule', '', 'data').error);
  assert.ok(buildTemplate('Organize', '', '', 'bad}} {{name').error);
});
