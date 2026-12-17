import { pathToFileURL } from 'node:url';
import { recordValue } from '../../../profiles/records.mjs';
import { studyRunner } from '../resolver.mjs';

const { protocol, audit, pending, replay, verify, published, main } = studyRunner({
  root: import.meta.url, resolve: recordValue, prefix: 'record',
  panel: '../../../test/fixtures/records-intent.json', eligible: 40, unrelated: 60,
});

export { protocol, audit, pending, replay, verify, published };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
