import { execFile } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

// For small synthetic repair tasks only. Node permissions and vm limit accidents.
// Hostile submissions require an external OS sandbox with network and memory limits.
// https://nodejs.org/api/permissions.html  https://nodejs.org/api/vm.html
const limit = 128 * 1024;

// Only this fixed program goes on the command line. Candidate code and test inputs
// arrive on stdin. The child never receives expected outputs or parent credentials.
function worker() {
  const vm = require('node:vm');
  const { source, inputs, preserve } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
  const budget = { timeout: 150 };

  // Serialize inside the timed context, rejecting silent JSON conversions such
  // as undefined fields disappearing or non-finite numbers turning into null.
  function serialize(value) {
    return JSON.stringify(value, function (key, item) {
      if (this[key] === item) {
        if (item === null || typeof item === 'string' || typeof item === 'boolean' ||
            Number.isFinite(item) || Array.isArray(item)) return item;
        if (typeof item === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(item))) return item;
      }
      throw new Error('Expected a JSON value.');
    });
  }

  const declaration = new vm.Script('"use strict"; delete globalThis.console; delete globalThis.Atomics;\n' +
    source + '\n;solve');
  for (const [index, input] of inputs.entries()) {
    const context = vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate',
    });
    const fn = declaration.runInContext(context, budget);
    if (typeof fn !== 'function' || Function.prototype.toString.call(fn) !== source) throw new Error();
    // Parse the input in the guest realm. Never give the guest a host object.
    const literal = JSON.stringify(JSON.stringify(input));
    const call = preserve[index] ? '(x => [solve(x), x])' : 'solve';
    const output = vm.runInContext('(' + serialize + ')(' + call + '(JSON.parse(' + literal + ')))', context, budget);
    if (typeof output !== 'string' || output.length > 65536) throw new Error();
    process.stdout.write(output + '\n');
  }
}

const args = [
  process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission',
  '--no-addons', '--jitless', '--disable-proto=throw', '--disallow-code-generation-from-strings',
  '--no-warnings', '--max-old-space-size=32', '--input-type=commonjs', '-e',
  'try { (' + worker + ')() } catch { process.exitCode = 1 }',
];

export async function gradeCode(answer, tests) {
  if (typeof answer !== 'string' || answer.length > 16384 ||
      !Array.isArray(tests) || !tests.length || tests.length > 100) return false;
  const text = answer.trim();
  const fenced = /^```(?:javascript|js)?[ \t]*\r?\n([\s\S]+?)\r?\n```$/i.exec(text);
  const source = (fenced?.[1] ?? text).trim().replace(/;$/, '').trimEnd();
  if (!/^function\s+solve\s*\([\s\S]*\}$/.test(source)) return false;
  let payload;
  try {
    const inputs = tests.map(test => test.input);
    if (tests.some(t => t.preserveInput !== undefined && typeof t.preserveInput !== 'boolean')) return false;
    payload = JSON.stringify({ source, inputs, preserve: tests.map(t => t.preserveInput === true) });
    if (Buffer.byteLength(payload) > limit || !isDeepStrictEqual(JSON.parse(payload).inputs, inputs)) return false;
  } catch {
    return false;
  }
  return new Promise(resolve => {
    const child = execFile(process.execPath, args, {
      env: {}, windowsHide: true, timeout: 3500, killSignal: 'SIGKILL', maxBuffer: limit,
    }, (error, stdout) => {
      if (error) return resolve(false);
      try {
        const outputs = stdout.trimEnd().split('\n').map(line => JSON.parse(line));
        resolve(isDeepStrictEqual(outputs, tests.map(test =>
          test.preserveInput ? [test.expected, test.input] : test.expected)));
      } catch {
        resolve(false);
      }
    });
    child.stdin.on('error', () => resolve(false));
    child.stdin.end(payload);
  });
}
