import { pathToFileURL } from 'node:url';
import { pastedValue } from '../../../profiles/pasted.mjs';
import { studyRunner } from '../resolver.mjs';

const { protocol, audit, pending, replay, verify, published, main } = studyRunner({
  root: import.meta.url, resolve: pastedValue, prefix: 'cell',
  panel: '../../../test/fixtures/pasted-intent.json', eligible: 40, unrelated: 60,
});

export { protocol, audit, pending, replay, verify, published };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
