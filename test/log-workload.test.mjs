import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { workload } from '../eval/log-workload.mjs';

test('200 reproducible, unique logs distinct from the prompt examples', () => {
  const cases = workload();
  assert.deepEqual(cases, workload());
  assert.equal(cases.length, 200);
  assert.equal(new Set(cases.map(c => c.id)).size, 200);
  const inputs = new Set(cases.map(c => c.input));
  assert.equal(inputs.size, 200);
  const fixture = JSON.parse(readFileSync(new URL('../examples/logs.json', import.meta.url), 'utf8'));
  for (const { input } of fixture.examples) assert.ok(!inputs.has(input));
});

test('expected answers follow the first exact FAIL line and preserve case', () => {
  const counts = [0, 0, 0];
  for (const { id, input, expected } of workload()) {
    const failures = [...input.matchAll(/^FAIL (\S+)/gm)];
    assert.equal(expected, failures[0]?.[1] ?? 'NONE', id);
    counts[failures.length]++;
  }
  assert.deepEqual(counts, [100, 60, 40]);
});
