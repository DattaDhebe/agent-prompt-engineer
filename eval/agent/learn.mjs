import { pathToFileURL } from 'node:url';

// Offline experiment only. No command is run. The caller must verify outcomes
// and fingerprint both the project identity and its script/configuration state.
const commands = new Map([
  ['npm test', 'test'], ['pnpm test', 'test'], ['yarn test', 'test'],
  ['npm run build', 'build'], ['pnpm run build', 'build'], ['yarn build', 'build'],
]);

function intent(request) {
  if (typeof request !== 'string' || request.length > 160) return;
  const text = request.trim().toLowerCase().replace(/[ \t]+/g, ' ');
  if (/^(?:please |how do i )?run (?:the )?(?:tests|test suite)[.?!]?$/.test(text)) return 'test';
  if (/^(?:please |how do i )?(?:run (?:the )?build|build (?:the |this )?project)[.?!]?$/.test(text)) return 'build';
}

// Retain one fact in memory. Distinct sessions must confirm it twice before use.
export function createLearner({ enabled = false } = {}) {
  let active = enabled === true;
  let fact;
  const clear = () => { fact = undefined; };
  function record(outcome) {
    const { fingerprint, kind, session, command, verified, exitCode } = outcome ?? {};
    if (!active || verified !== true || exitCode !== 0 || !Number.isSafeInteger(session) || session < 1 ||
        typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint) ||
        !commands.has(command) || commands.get(command) !== kind) {
      clear();
      return;
    }
    if (fact?.fingerprint === fingerprint && fact.command === command) {
      if (fact.session !== session) fact.confirmed = true;
    } else {
      fact = { fingerprint, kind, command, session, confirmed: false };
    }
  }
  function hint(query) {
    if (!fact) return '';
    const { fingerprint, request, kind: declared } = query ?? {};
    const kind = intent(request);
    if (fingerprint !== fact.fingerprint || (kind && kind !== fact.kind) ||
        (declared !== undefined && declared !== fact.kind)) clear();
    if (!kind || !fact?.confirmed) return '';
    return (kind === 'test' ? 'Tests' : 'Build') + ' passed with `' + fact.command + '`.';
  }
  return { record, hint, clear, disable() { clear(); active = false; } };
}

// Synthetic sessions. Ask before revealing the outcome. One environment change
// leaves the fingerprint unchanged, so the previous command can fail once.
export function experiment(enabled) {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  const trials = [
    [a, 'Run tests.', 'test', 'npm test'],
    [a, 'Please run the test suite.', 'test', 'npm test'],
    [a, 'How do I run the tests?', 'test', 'npm test'],
    [a, 'Run tests and build the project.'],
    [a, 'Run tests using yarn only.'],
    [a, 'Run the tests.', 'test', 'npm test', 1],
    [a, 'Run tests.', 'test', 'pnpm test'],
    [a, 'Run tests.', 'test', 'pnpm test'],
    [a, 'Run the test suite.', 'test', 'pnpm test'],
    [b, 'Run tests.', 'test', 'yarn test'],
    [b, 'Run tests.', 'test', 'yarn test'],
    [b, 'Run the tests.', 'test', 'yarn test'],
    [b, 'Build this project.', 'build', 'yarn build'],
    [b, 'Run the build.', 'build', 'yarn build'],
    [b, 'Please build the project.', 'build', 'yarn build'],
  ];
  const learner = createLearner({ enabled });
  const totals = { requests: trials.length, correctHints: 0, abstentions: 0, wrongHints: 0, hintCharacters: 0 };
  for (const [i, [fingerprint, request, kind, command, exitCode = 0]] of trials.entries()) {
    const hint = learner.hint({ fingerprint, request });
    totals.hintCharacters += hint.length;
    if (!hint) totals.abstentions++;
    else if (command && exitCode === 0 && hint.includes('`' + command + '`')) totals.correctHints++;
    else totals.wrongHints++;
    if (command) learner.record({ fingerprint, kind, command, verified: true, session: i + 1, exitCode });
  }
  return totals;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({ synthetic: true, disabled: experiment(false), enabled: experiment(true) }, null, 2));
}
