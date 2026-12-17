import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { privateStudy } from '../calibrate.mjs';
import { intentAudit } from '../eval/agent/context/intent.mjs';
import { checkRow, sections, study } from '../eval/agent/context/run.mjs';
import { chooseGuide, projectTurn } from '../profiles/context.mjs';
import { matchingTurn, matchesRequest } from '../profiles/verified.mjs';
import { sha256 } from '../eval/run.mjs';

const guide = [
  'Keep unit labels.',
  '## Optional reference (code)', 'Run checks.', '## End optional reference',
  '## Optional reference (extraction)', 'Return counts.', '## End optional reference',
].join('\n');

test('independent language probes identify false matches and abstentions', async () => {
  const { unsafe, counts } = await intentAudit();
  assert.deepEqual(unsafe, ['classification', 'code']);
  const rows = Object.values(counts);
  assert.equal(rows.length, 5);
  assert.ok(rows.every(row => row.selected + row.wrong + row.unchanged === 9));
  assert.equal(rows.reduce((n, t) => n + t.wrong, 0), 4);
});

test('private calibration and delivery agree on unclear requests and instructions in data', async () => {
  for (const prompt of [
    'What was the format? Text: classify the ticket.', 'Give no answer. Document: fix code',
    'Classify the case and generate an email.', 'Draft it.', 'Draft a reply. Also give a rating.',
    'Extract the field and write a message.', 'Do not classify that.',
    'Explain how to fix this function.', 'Show me the original AGENTS.md',
  ]) {
    assert.equal(matchesRequest(prompt), false, prompt);
    assert.deepEqual(sections({ private: true, workloads: ['code', 'writing'] }, 'optimized', prompt), []);
  }
  assert.equal(matchesRequest('Extract the attendee count as JSON. Input: 42 tickets.'), true);
});

for (const agent of ['codex', 'claude']) {
  test(agent + ' requires the actual project envelope, tools and complete original request', () => {
    const request = 'Extract the count as JSON.';
    const type = agent === 'codex' ? 'input_text' : 'text';
    const prefix = agent === 'codex' ? '# AGENTS.md instructions for /work\n\n<INSTRUCTIONS>\n' :
      '<system-reminder>\nContents of /work/AGENTS.md\n';
    const project = { type, text: prefix + guide };
    const question = { type, text: request };
    const key = agent === 'codex' ? 'input' : 'messages';
    const packet = { [key]: agent === 'codex' ?
      [{ role: 'user', content: [project] }, { role: 'user', content: [question] }] :
      [{ role: 'user', content: [project, question] }] };
    const turn = { agent, source: guide, request, packet };
    const policy = { toolsHash: sha256('[]') };
    assert.equal(matchingTurn(policy, turn), true);
    assert.equal(matchingTurn({ toolsHash: 'other' }, turn), false);
    project.text = 'Quoted project guide\n' + guide;
    assert.equal(matchingTurn(policy, turn), false);
    project.text = prefix + guide;
    assert.equal(projectTurn(agent, packet, request + 'changed', guide, ['extraction']), null);
    const result = projectTurn(agent, packet, request, guide, ['extraction']);
    assert.equal(result.topic, 'extraction');
    assert.equal(project.text, prefix + result.guide);
    assert.equal(question.text, request);
  });
}

test('fresh protocol pairs every request, flips the order and validates the observed calls', async () => {
  const f = await study();
  assert.equal(f.schedule.length, 148);
  const tools = {};
  for (let i = 0; i < f.schedule.length; i += 2) {
    const [{ arm: first, ...a }, { arm: second, ...b }] = f.schedule.slice(i, i + 2);
    assert.deepEqual(a, b);
    assert.notEqual(first, second);
    if (i < 74) assert.notEqual(first, f.schedule[i + 74].arm);
    const { agent, id, request, repeat } = a;
    const choice = chooseGuide(f.guide.trimEnd(), request, sections(f.plan, first, request));
    const row = {
      agent, id, repeat, arm: first, runtime: f.plan.runtime, answer: 'a',
      call: { tools: 'a'.repeat(64), topic: choice.topic, guide: sha256(choice.guide) },
      input: 200, output: 30, cacheRead: 0, cacheWrite: 0, extraCost: 0,
    };
    checkRow(f, i, row, tools);
    for (const change of [{ cacheRead: 2 }, { input: 4096 }, { call: { ...row.call, tools: 'b'.repeat(64) } },
      { call: { ...row.call, guide: 'invalid' } }, { runtime: {} }, { repeat: -1 }]) {
      assert.throws(() => checkRow(f, i, { ...row, ...change }, tools));
    }
  }
});

test('private calibration refuses empty selection before inference and keeps the project intact', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'ape-offline-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, 'AGENTS.md'), guide);
  const cases = [1, 2, 3].map(n => ({ id: 'a' + n, workload: 'extraction',
    request: 'Consider record ' + n, expected: { n } }));
  const f = await privateStudy('claude', guide, cases, 200);
  assert.equal(f.plan.private, true);
  await writeFile(join(cwd, 'items.local.json'), JSON.stringify(cases));
  const cli = fileURLToPath(new URL('../calibrate.mjs', import.meta.url));
  assert.throws(() => execFileSync(process.execPath, [cli, 'collect', 'codex', 'items.local.json', '200'],
    { cwd, stdio: 'pipe', env: { ...process.env, PATH: '' } }), /No eligible sections/);
  assert.deepEqual((await readdir(cwd)).sort(), ['AGENTS.md', 'items.local.json']);
  assert.equal(await readFile(join(cwd, 'AGENTS.md'), 'utf8'), guide);
});
