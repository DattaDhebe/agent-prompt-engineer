import { published as first } from '../route/report.mjs';
import { published as followUp } from '../confirm/report.mjs';
import { revision } from '../../../profiles/revision.mjs';

// Only previously published first-pass counts are available to the revision
// function. Select the latest complete short-role study for each client.
export async function feedback() {
  const codex = (await first()).results.observed.codex;
  const claude = (await followUp()).results.observed.claude;
  const revisions = {};
  for (const [agent, groups] of Object.entries({ codex, claude })) {
    const counts = {};
    for (const topic of ['code', 'writing']) {
      const { baseline, optimized } = groups[topic];
      if (baseline.attempts !== optimized.attempts) throw new Error('Incomplete prior comparison.');
      counts[topic] = { attempts: baseline.attempts, original: baseline.first, short: optimized.first };
    }
    const change = revision(counts);
    if (!change) throw new Error('No role revision to test.');
    revisions[agent] = { counts, ...change };
  }
  return revisions;
}
