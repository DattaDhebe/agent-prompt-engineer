// Check the actual native client requests in disposable projects. No model,
// active user configuration, credentials or existing workspace is needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answer } from '../local.mjs';
import { automaticPolicy } from '../ask.mjs';
import { executable } from '../eval/agent/runtime.mjs';
import { controls, defaultGuide, withProject } from '../eval/agent/prefix/probe.mjs';
import { withoutInference, capture } from './mock-turn.mjs';

const installer = fileURLToPath(new URL('../install.mjs', import.meta.url));
const original = 'Preserve the lake project conventions.';
const own = 'Use consistent capitalization for the lake name.';
const request = 'Extract the city as one raw JSON object with key city. The city is Turin.';
const rule = (await defaultGuide()).trimEnd();
const plan = await controls();
const options = { encoding: 'utf8', windowsHide: true };

await withoutInference(plan.runtime, async endpoint => {
  for (const imported of [false, true]) {
    await withProject(async cwd => {
      const run = flag => execFileSync(process.execPath, [installer, '--target', cwd, flag], options);
      const agents = join(cwd, 'AGENTS.md');
      const claude = join(cwd, 'CLAUDE.md');
      await writeFile(agents, original);
      await writeFile(claude, own + (imported ? '\n@AGENTS.md' : ''));
      const start = await Promise.all([readFile(agents), readFile(claude)]);
      run('--merge');
      run('--check');
      for (const [agent, version] of Object.entries(plan.agents)) {
        assert.equal(execFileSync(executable(agent), ['--version'], options).trim(), version);
        const turn = { cwd, agent, endpoint, request, version };
        const { packet } = await capture(answer, turn);
        const users = (packet.input ?? packet.messages).filter(message => message.role === 'user');
        const parts = users.flatMap(m => m.content.map(c => c.text));
        assert.ok(parts.pop() === request, 'Unexpected user turn.');
        const loaded = parts.join('\n');
        assert.equal(loaded.split(rule).length, 2, 'Expected the shared rule exactly once.');
        assert.equal(loaded.includes(original), agent === 'codex' || imported, 'Unexpected shared context.');
        assert.equal(loaded.includes(own), agent === 'claude', 'Unexpected client context.');
        assert.equal(await automaticPolicy(turn), null, 'Custom rules require separate evidence.');
        console.log(agent, imported ? 'existing import' : 'separate rules', 'verified');
      }
      run('--undo-merge');
      assert.deepEqual(await Promise.all([readFile(agents), readFile(claude)]), start);
      assert.ok(!(await readdir(cwd)).includes('GEMINI.md'));
    });
  }
});
