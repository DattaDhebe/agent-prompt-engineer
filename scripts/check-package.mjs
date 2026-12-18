// Verify a freshly unpacked npm archive from a directory outside the checkout.
// No client, model or network access required.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.argv.length !== 3) throw new Error('Expected the directory of an unpacked archive.');
const src = resolve(process.argv[2]);
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const allowed = [...manifest.files, 'package.json', 'LICENSE', 'README.md'];
const entries = await readdir(src, { recursive: true, withFileTypes: true });
const files = [];
for (const entry of entries) {
  if (entry.isDirectory()) continue;
  assert.ok(entry.isFile(), 'Unexpected link or special file');
  files.push(join(entry.parentPath, entry.name).slice(src.length + 1).split(sep).join('/'));
}
assert.deepEqual(files.sort(), allowed.sort());
assert.ok(!files.some(file => /(^|\/)\.|\.local\.|\.jsonl$|node_modules/.test(file)));
const dir = await mkdtemp(join(tmpdir(), 'ape-package-'));
try {
  const root = join(dir, 'package');
  await cp(src, root, { recursive: true });
  assert.equal(manifest.bin.ape, manifest.bin['agent-prompt-engineer']);
  const cli = join(root, manifest.bin['agent-prompt-engineer']);
  const cwd = await mkdtemp(join(dir, 'new project-'));
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.match(run('ask', '--help'), /ask codex\|claude \[--full\] \[--4b\] \[--track\]/);
  const coding = run('setup', '--print').trim();
  assert.equal(coding, (await readFile(join(root, 'profiles/coding.md'), 'utf8')).trim());
  run('setup', '--agent', 'all', '--dry-run');
  assert.deepEqual(await readdir(cwd), []);
  run('setup', '--agent', 'all', '--yes');
  run('setup', '--check');
  for (const name of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md']) {
    assert.equal((await readFile(join(cwd, name), 'utf8')).trim(), coding);
  }
  run('setup', '--undo', '--yes');
  assert.deepEqual(await readdir(cwd), []);
  const existing = await mkdtemp(join(dir, 'existing project-'));
  const guide = join(existing, 'AGENTS.md');
  const before = Buffer.from('Project rules\r\nKeep user-visible names intact.');
  await writeFile(guide, before);
  run('--target', existing, '--merge', '--dry-run');
  assert.deepEqual(await readFile(guide), before);
  run('--target', existing, '--merge');
  run('--target', existing, '--check');
  assert.ok((await readFile(guide)).subarray(0, before.length).equals(before));
  run('--target', existing, '--undo-merge');
  assert.deepEqual(await readdir(existing), ['AGENTS.md']);
  assert.deepEqual(await readFile(guide), before);
  run('--target', '.');
  run('--target', '.', '--check');
  const { automaticPolicy, deliver } = await import(pathToFileURL(join(root, 'ask.mjs')));
  const { agents } = JSON.parse(await readFile(join(root, 'eval/agent/plan.json'), 'utf8'));
  const request = 'Extract the city as a raw JSON object with key city. The location is Pune.';
  const answer = '```json\n{"city":"Pune"}\n```';
  for (const [agent, version] of Object.entries(agents)) {
    const policy = await automaticPolicy({ agent, version, request, cwd });
    assert.ok(policy, 'Missing or unverifiable packaged evidence for ' + agent);
    const call = { topic: null, tools: policy.toolsHash, guide: policy.guide, developerParts: policy.developerParts };
    const result = { answer, call, runtime: policy.runtime, input: 5200, cacheRead: 0, output: 22, cacheWrite: 0, extraCost: 0 };
    assert.deepEqual(deliver(policy, request, result, [{ digest: policy.runtime.digest, context_length: 12288 }]),
      { text: '{"city":"Pune"}', eligible: true });
  }
  // Modify only a private copy, leaving both the checkout and input archive unchanged.
  await writeFile(join(root, 'eval/agent/automatic/results.json'), '{}\n');
  for (const [agent, version] of Object.entries(agents)) {
    const policy = await automaticPolicy({ agent, version, request, cwd });
    assert.equal(policy, null);
    assert.deepEqual(deliver(policy, request, { answer }, []), { text: answer, eligible: false });
  }
  console.log('Verified', files.length, 'package files, both project policies and fallback on changed evidence.');
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
