import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { check } from '../examples/save-button/check.mjs';

test('the untouched exercise reproduces the double-click bug from its own directory', () => {
  const run = spawnSync(process.execPath, ['check.mjs'], {
    cwd: new URL('../examples/save-button/', import.meta.url), encoding: 'utf8', windowsHide: true,
  });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  assert.equal(run.stderr.trim(), 'FAIL · Double-click sent 2 requests. Expected one.');
});

function fixture(fault) {
  const shared = {};
  return send => {
    const state = fault === 'shared' ? shared : {};
    return async text => {
      if (state.busy) return;
      state.busy = true;
      try {
        const result = await send(text);
        state.busy = fault === 'stuck on success';
        return result;
      } catch (error) {
        state.busy = fault === 'stuck on failure';
        if (fault !== 'swallow') throw error;
      }
    };
  };
}

test('the exercise accepts a handler that lets each button save again', async () => {
  await check(fixture());
});

for (const [fault, message] of [
  ['shared', /independently/],
  ['stuck on success', /later click/],
  ['stuck on failure', /after failure/],
  ['swallow', /Preserve the original error/],
]) {
  test('the exercise detects a broken fix · ' + fault, async () => {
    await assert.rejects(check(fixture(fault)), message);
  });
}
