import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const browser = {};
vm.runInNewContext(read('docs/workbench.js'), browser);
const { inspectCodingRules, codingSetupFor } = browser;
const rule = read('profiles/coding.md').trim();
const file = (name, text = rule) => Object.freeze({ name, text });
const shared = text => file('AGENTS.md', text);
const claude = text => file('CLAUDE.md', text);
const gemini = text => file('GEMINI.md', text);
const override = text => file('AGENTS.override.md', text);

function check(status, ...files) {
  const result = inspectCodingRules(Object.freeze(files));
  assert.deepEqual(Object.keys(result).sort(), ['lines', 'status']);
  assert.equal(result.status, status, result.lines.join('\n'));
  assert.ok(Array.isArray(result.lines) && result.lines.length);
  assert.ok(result.lines.every(line => typeof line === 'string' && line && !/[\r\n]/.test(line)));
  return result.lines.join('\n');
}

test('the downloadable guides each supply one copy for their own client', () => {
  const downloads = codingSetupFor('all').downloads.map(({ name, content }) => file(name, content));
  const output = check('ok', ...downloads, override());
  assert.equal(output.match(/1 APE rule on line 1\b/g).length, 5);
  assert.doesNotMatch(output, /duplicate|review/i);
  assert.match(check('missing', shared(), claude('Use the project style.')), /CLAUDE\.md.*No active/);
});

test('match only standalone lines and report original positions through comments and code blocks', () => {
  const fence = '\x60\x60\x60';
  const sample = [
    '\uFEFF<!--', rule, '@AGENTS.md', '-->', '  ~~~~js', '~~~', rule, '~~~~~',
    fence, '<!--', rule, '@./AGENTS.md', fence, '    ' + rule, ' \t' + rule,
    '> ' + rule, '- ' + rule, rule + ' extra', '<!-- ' + rule + ' -->',
  ];
  check('missing', claude(sample.join('\r\n')));
  const active = [...sample, '   ' + rule + '   ', '', rule];
  assert.match(check('review', claude(active.join('\r\n'))), /2 APE rules on lines 20, 22.*Keep one copy/);
  assert.match(check('ok', shared('\uFEFF' + rule)), /line 1\b/);
  check('missing', shared(rule.replace('project', 'local')));
});

test('resolve both import spellings against the selected shared file regardless of selection order', () => {
  const imports = [claude('Policy\n  @./AGENTS.md\n'), gemini('@AGENTS.md')];
  const output = check('ok', ...imports, shared('\n\n' + rule));
  assert.match(output, /CLAUDE\.md.*1 AGENTS\.md import on line 2/);
  assert.match(output, /GEMINI\.md.*1 AGENTS\.md import on line 1/);
  assert.match(output, /AGENTS\.md.*1 APE rule on line 3/);
  assert.match(check('review', ...imports), /Select AGENTS\.md/);
  assert.match(check('review', shared('<!--'), ...imports), /shared file issue/);
  assert.match(check('missing', shared('Other rules'), ...imports), /shared file lacks/);
  check('missing', file('copilot-instructions.md', '@AGENTS.md'));
  check('missing', file('other.md', '@./AGENTS.md'));
});

test('flag repeated imports, local plus imported copies and duplicates in the shared guide', () => {
  const both = check('review', shared(), claude('@AGENTS.md\n\n' + rule));
  assert.match(both, /CLAUDE\.md.*line 3.*import on line 1.*duplicate.*2 copies/);
  const repeat = gemini('@./AGENTS.md\n\n@AGENTS.md');
  assert.match(check('review', shared(), repeat), /2 AGENTS\.md imports on lines 1, 3.*repeated imports/);
  assert.match(check('review', shared(rule + '\n' + rule), repeat), /GEMINI\.md.*4 copies/);
  check('review', shared(''), repeat);
  check('review', claude(rule + '\n@AGENTS.md'));
  check('review', shared('@AGENTS.md'));
});

test('a nonempty Codex override can hide the shared rule without affecting other imports', () => {
  const output = check('review', override('Keep tests fast.'), shared(), claude('@AGENTS.md'));
  assert.match(output, /AGENTS\.override\.md.*precedence.*Codex/);
  assert.doesNotMatch(output, /duplicate|Select AGENTS/);
  check('ok', shared(), override(' \r\n\t'));
  check('ok', shared(), override());
  check('missing', override(''));
  check('review', override('<!--\n' + rule + '\n-->'));
});

test('malformed comments, fences and ambiguous imports require review even after an active line', () => {
  for (const bad of ['<!--', '<!-- <!-- -->', '-->', '  ~~~js', '\x60\x60\x60\x60\n\x60\x60\x60',
    'see @AGENTS.md', '@./AGENTS.md <!-- keep -->', '@agents.md']) {
    assert.match(check('review', claude(rule + '\n' + bad)), /line 2\b/);
  }
  for (const bad of ['\r', '\u0000', '\u202e', '\uFEFF']) {
    assert.match(check('review', shared(rule + bad)), /encoding/);
  }
});

test('custom agents get a fixed label and findings never echo filenames or file contents', () => {
  for (const name of ['private-team.md', '<private>.txt', 'private.TXT', 'agents.md']) {
    const result = check('ok', file(name, 'private note\n' + rule));
    assert.match(result, /^Custom instructions.*line 2/);
    assert.ok(!result.includes(name) && !result.includes(rule));
    assert.doesNotMatch(result, /private/i);
  }
  const result = check('review', file('private.md', (rule + '\n').repeat(70)));
  assert.match(result, /70 APE rules on lines 1, 2, 3, 4, 5 and 65 more/);
  assert.ok(result.length < 150);
});

test('ambiguous or invalid selections have a fixed response and leave no state behind', () => {
  const expected = check('review');
  for (const files of [[null], [{}], [file('private.md', 1)], [file('private.js')],
    [file('private/AGENTS.md')], [file('private\\AGENTS.md')], [shared(), shared()],
    [shared(), file('private.md')], Array(6).fill(shared())]) {
    assert.equal(check('review', ...files), expected);
  }
  assert.equal(inspectCodingRules(null).status, 'review');
  assert.doesNotMatch(expected, /private/);
  check('ok', shared(), gemini('@AGENTS.md'));
  check('review', gemini('@AGENTS.md'));
});
