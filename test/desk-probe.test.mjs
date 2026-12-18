import test from 'node:test';
import assert from 'node:assert/strict';
import { allowance } from '../eval/agent/desk/probe.mjs';

test('the output stress check changes only call three and sends no continuation', () => {
  const limits = mode => [0, 1, 2, 3].map(i => allowance(mode, i));
  assert.deepEqual(limits('original'), [768, 768, 768, 768]);
  assert.deepEqual(limits('stress'), [768, 768, 128, null]);
  assert.deepEqual(limits('higher'), [2048, 2048, 2048, 2048]);
  assert.throws(() => limits('unknown'));
});
