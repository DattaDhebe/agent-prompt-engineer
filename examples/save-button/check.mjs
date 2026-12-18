import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createSaveButton } from './save.mjs';

export async function check(makeButton) {
  const pending = Promise.withResolvers();
  const sent = [];
  const save = makeButton(text => {
    sent.push(text);
    return sent.length === 1 ? pending.promise : Promise.resolve('updated');
  });
  let otherSent = false;
  const other = makeButton(async () => {
    otherSent = true;
    return 'separate';
  });

  const first = save('draft');
  const second = save('draft');
  const independent = other('notes');
  // Allow queued work to start while we still control the first request.
  await new Promise(setImmediate);
  const startedIndependently = otherSent;
  pending.resolve('saved');
  const [result, , note] = await Promise.all([first, second, independent]);
  assert.equal(sent.length, 1, 'Double-click sent ' + sent.length + ' requests. Expected one.');
  assert.equal(sent[0], 'draft', 'Send the original text unchanged.');
  assert.equal(result, 'saved', 'Return the server result from the first click.');
  assert.ok(startedIndependently && note === 'separate', 'Another button must save independently.');
  assert.equal(await save('revision'), 'updated', 'A later click must save again.');
  assert.deepEqual(sent, ['draft', 'revision'], 'Send the updated text exactly once.');

  const failure = new Error('Offline');
  let attempts = 0;
  const retry = makeButton(async () => {
    if (++attempts === 1) throw failure;
    return 'recovered';
  });
  await assert.rejects(retry('draft'), error => error === failure, 'Preserve the original error.');
  assert.equal(attempts, 1, 'Wait for another click before retrying.');
  assert.equal(await retry('draft'), 'recovered', 'Allow another click after failure.');
  assert.equal(attempts, 2, 'Retry exactly once on the next click.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await check(createSaveButton);
    console.log('PASS · One request per double-click. Later saves, independent buttons and retries work.');
  } catch (error) {
    console.error('FAIL · ' + String(error?.message ?? error).split('\n')[0]);
    process.exitCode = 1;
  }
}
