import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { browserRevision } from '../scripts/export-agent-results.mjs';
import { revision } from '../profiles/revision.mjs';
import { feedback } from '../eval/agent/revision/feedback.mjs';

test('the local preview reproduces the exact rule without retaining example data', async () => {
  const script = await browserRevision();
  const preview = runInNewContext(script + '\ncounts => JSON.stringify(revisionRule(counts))');
  for (const { counts, suffix, chosen } of Object.values(await feedback())) {
    assert.deepEqual(JSON.parse(preview(counts)), { chosen, suffix });
  }
  for (const code of [0, 1, 8, 9, 12, 13, -1, 'private text']) {
    for (const writing of [0, 7, 8, 12, 12.5, null]) {
      const counts = { code: { attempts: 12, original: 8, short: code },
        writing: { attempts: 12, original: 8, short: writing }, note: 'private text' };
      const result = preview(counts);
      assert.deepEqual(JSON.parse(result), revision(counts));
      assert.ok(!result.includes('private text'));
    }
  }
});
