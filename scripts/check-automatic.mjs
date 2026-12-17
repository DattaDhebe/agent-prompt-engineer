import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matches } from '../eval/run.mjs';

// Optional end-to-end check of the installer command. Expose only
// aggregate outcomes. Keep all replies and CLI logs private.
const script = file => fileURLToPath(new URL('../' + file, import.meta.url));
const small = process.argv[2] === '--4b';
if (process.argv.length !== (small ? 3 : 2)) throw new Error('Use node scripts/check-automatic.mjs [--4b]');
const raw = 'A shop sold 8 pears.\nReturn only a JSON object with keys item and count. Use the plural item name and a numeric count.';
const cases = small ? [['4b', raw]] : [
  ['automatic', raw],
  ['markdown', 'A shop sold 8 pears. Return a JSON object with keys item and count in a Markdown code block.'],
  ['lookup', 'For sku R18, return only the bin.\n[{"sku":"R81","bin":"002"},{"sku":"R18","bin":"007"}]'],
  ['full', raw],
];
for (const agent of ['codex', 'claude']) {
  const cwd = await mkdtemp(join(tmpdir(), 'ape-smoke-'));
  try {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
    Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig') });
    const options = { cwd, env, windowsHide: true, encoding: 'utf8', stdio: 'pipe' };
    execFileSync('git', ['init', '--quiet', '--template=', '--initial-branch=main'], options);
    execFileSync(process.execPath, [script('install.mjs'), '--target', '.'], options);
    const before = (await readdir(cwd)).sort().join('\n');
    for (const [mode, input] of cases) {
      const args = [script('install.mjs'), 'ask', agent, ...(mode === 'full' ? ['--full'] : []),
        ...(small ? ['--4b'] : []), '--track'];
      const run = spawnSync(process.execPath, args, { ...options, input, timeout: 240000 });
      if (run.status !== 0) throw new Error(agent + ' failed the ' + mode + ' startup check.');
      const activated = /^(Removed one JSON fence|JSON request recognized)/m.test(run.stderr);
      const changed = /^Removed one JSON fence/m.test(run.stderr);
      const exact = matches(run.stdout, { item: 'pears', count: 8 });
      const tokens = /^Tokens · fresh (\d+) · cached (\d+) · cache writes (\d+) · output ([1-9]\d*)$/m.exec(run.stderr);
      if (!tokens || !run.stdout.trim() || /Estimated turn cost|Illustrative USD|^Tokens ·/m.test(run.stdout)) {
        throw new Error('Missing usage or mixed output streams.');
      }
      const [fresh, read, write, output] = tokens.slice(1).map(Number);
      const estimate = ((fresh + read / 10 + write * 1.25 + output * 4) / 1e6).toFixed(8);
      const expected = small ? /^Qwen3 4B Instruct · kept the standard role/m : /^Kept the original context and reply/m;
      console.log(agent, mode, { activated, changed }, ...(mode === 'automatic' || small ? [{ exact }] : []));
      if (activated !== (mode === 'automatic') || !run.stderr.includes('Estimated turn cost · $' + estimate + ' · unrated') ||
          (mode !== 'automatic' && !expected.test(run.stderr))) {
        throw new Error('Unexpected activation or missing usage.');
      }
    }
    execFileSync(process.execPath, [script('install.mjs'), '--target', '.', '--check'], options);
    if ((await readdir(cwd)).sort().join('\n') !== before) throw new Error('Unexpected project changes.');
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
  }
}
