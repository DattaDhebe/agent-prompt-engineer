import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matches } from '../eval/run.mjs';

// Optional end-to-end smoke check. Exercise the published entry point, not
// the collector. Only expose aggregate outcomes, never replies or CLI logs.
const script = file => fileURLToPath(new URL('../' + file, import.meta.url));
const raw = 'A shop sold 8 pears.\nReturn only a JSON object with keys item and count. Use the plural item name and a numeric count.';
const cases = [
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
      const args = [script('ask.mjs'), agent, ...(mode === 'full' ? ['--full'] : [])];
      const run = spawnSync(process.execPath, args, { ...options, input, timeout: 240000 });
      if (run.status !== 0) throw new Error(agent + ' failed the ' + mode + ' startup check.');
      const activated = /^(Removed one JSON fence|JSON request recognized)/m.test(run.stderr);
      const changed = /^Removed one JSON fence/m.test(run.stderr);
      const exact = matches(run.stdout, { item: 'pears', count: 8 });
      console.log(agent, mode, { activated, changed }, ...(mode === 'automatic' ? [{ exact }] : []));
      if (activated !== (mode === 'automatic') || !/^Tokens · fresh [1-9]\d* · cached \d+ · cache writes \d+ · output [1-9]\d*$/m.test(run.stderr) ||
          (mode !== 'automatic' && !/^Kept the original context and reply/m.test(run.stderr))) {
        throw new Error('Unexpected activation or missing usage.');
      }
    }
    execFileSync(process.execPath, [script('install.mjs'), '--target', '.', '--check'], options);
    if ((await readdir(cwd)).sort().join('\n') !== before) throw new Error('Unexpected project changes.');
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
  }
}
