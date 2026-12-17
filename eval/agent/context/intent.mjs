import { pathToFileURL } from 'node:url';
import { topicOf } from '../../../profiles/context.mjs';
import { readText, sha256 } from '../../run.mjs';

// Independent language probes. A misroute can omit necessary context from
// the affected request or apply that topic to a different kind of request.
export async function intentAudit() {
  const raw = await readText(new URL('../../../test/fixtures/intent.json', import.meta.url));
  if (sha256(raw) !== 'c2681754c6d7da1202b139d703dce54ea9ee562a1d5c2db9ce7f7a3fed1272ad') {
    throw new Error('Intent probes changed.');
  }
  const counts = {};
  const unsafe = new Set();
  for (const { request, topic } of JSON.parse(raw)) {
    const guess = topicOf(request);
    const row = counts[topic ?? 'other'] ??= { selected: 0, unchanged: 0, wrong: 0 };
    if (guess === null) row.unchanged++;
    else if (guess === topic) row.selected++;
    else {
      row.wrong++;
      unsafe.add(guess);
    }
  }
  return { counts, unsafe: [...unsafe].sort() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await intentAudit(), null, 2));
}
