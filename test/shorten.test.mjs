import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const sandbox = {};
vm.runInNewContext(readFileSync(new URL('../docs/shorten.js', import.meta.url), 'utf8'), sandbox);
const { suggestEdits } = sandbox;

function apply(source) {
  const edits = suggestEdits(source);
  let end = 0;
  for (const edit of edits) {
    assert.ok(edit.reason.trim());
    assert.ok(edit.start >= end && edit.start < edit.end && edit.end <= source.length);
    assert.ok(edit.replacement.length < edit.end - edit.start);
    end = edit.end;
  }
  return edits.reduceRight((s, e) => s.slice(0, e.start) + e.replacement + s.slice(e.end), source);
}

test('shortens repeated preambles without dropping instructions, exceptions or placeholders', () => {
  const draft = 'I would like you to summarize {{notes}} in order to prepare a handoff. ' +
    'Please make sure that you list each owner and deadline. In the event that a deadline is missing, use null.';
  assert.equal(suggestEdits(draft).length, 4);
  const result = apply(draft);
  assert.equal(result, 'Summarize {{notes}} to prepare a handoff. List each owner and deadline. If a deadline is missing, use null.');
  assert.equal(apply(result), result);
});

test('uses original UTF-16 offsets across CRLF, emoji, non-English text and contractions', () => {
  const source = '📝 सूचनाएँ\r\n  I want you to extract 3 IDs. Don’t omit duplicates.\r\nCould you please check the list?';
  const edits = suggestEdits(source);
  assert.equal(edits.length, 2);
  assert.equal(source.slice(edits[0].start, edits[0].end), 'I want you to extract');
  assert.equal(apply(source), '📝 सूचनाएँ\r\n  Extract 3 IDs. Don’t omit duplicates.\r\nCould you check the list?');
});

test('handles purpose, conditions and cause without changing case or punctuation', () => {
  assert.equal(apply('At this point in time, use the logs for the purpose of debugging.'),
    'Now, use the logs for debugging.');
  assert.equal(apply('Delay due to the fact that the file is locked. Explain in a concise manner.'),
    'Delay because the file is locked. Explain concisely.');
  assert.equal(apply('IN THE EVENT THAT X < 10, keep X.'), 'IF X < 10, keep X.');
});

test('skips quoted strings, code, examples, placeholders and indented data', () => {
  const unchanged = [
    '“Please check due to the fact that...” and ‘in the event that’',
    String.raw`"Please write \"in the event that\" now."`,
    "'Please check the list in order to prepare.'",
    'Use `Please shorten in order to prepare.`',
    'Use ``Please review the `in order to check` phrase.``',
    '```text\nPlease sort by date.\n```\n~~~\nPlease check output.\n~~~',
    'Return {{in the event that}} and [in order to review].',
    '    Please check the task.\n> Please summarize.',
    'Please make sure that you do not drop negatives.',
    'Example:\nI want you to check the test.',
    '## Examples\nPlease sort the list.',
    '**Input**: Please shorten this.',
    'Notes: Read in order to verify.\nPlease review.',
    'Input: {"message":"Please label in order to classify"}',
    '<data>\nPlease review this.\n</data>',
    'Output the literal "in the event that',
  ];
  for (const text of unchanged) assert.equal(suggestEdits(text).length, 0, text);
  assert.equal(apply('Please sort `in order to review`. Data: Please keep this.'),
    'Sort `in order to review`. Data: Please keep this.');
});

test('leaves ambiguous fragments, identifiers and unrelated languages alone', () => {
  for (const text of ['', '\n ', 'Use ID_42.', 'Please élargir la liste.', '请总结这段文字。',
    'Wait in order to.', 'The phrase is embedded_in order to read.', 'I want you to read_variable.',
    'The user said I want you to summarize.', 'In order to_2', 'In The Event That', 'for the purpose of clarity']) {
    assert.equal(suggestEdits(text).length, 0, text);
  }
});
