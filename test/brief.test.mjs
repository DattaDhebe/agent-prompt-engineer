import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { readText } from '../eval/run.mjs';
import { differences } from '../eval/agent/brief/parity.mjs';
import { checkPacket, usage } from '../eval/agent/brief/client.mjs';
import { compare } from '../eval/agent/brief/report.mjs';
import { protocol, selected, source } from '../eval/agent/brief/run.mjs';
import { briefRole, briefTopic } from '../profiles/brief.mjs';
import { standaloneTopic } from '../profiles/standalone.mjs';
import { browserRoles } from '../scripts/export-agent-results.mjs';

const study = await protocol();

test('the compact transport preserves the isolated home, flags, original request, adapter and cleanup', async () => {
  const normal = await readText(new URL('../local.mjs', import.meta.url));
  const compact = await readText(new URL('../profiles/brief-client.mjs', import.meta.url));
  const section = text => text.slice(text.indexOf('function client(')).split('async function main()')[0].trim();
  const change = [
    '    const role = briefRole(briefTopic(request));',
    "    if (!role) throw new Error('Expected an independent task.');",
    "    const path = join(home, 'role.md');",
    "    await writeFile(path, role, { flag: 'wx', mode: 0o600 });",
    "    if (agent === 'codex') args.splice(-1, 0, '-c', 'model_instructions_file=' + JSON.stringify(path));",
    "    else args.push('--system-prompt-file', path);",
  ].join('\n');
  assert.equal(section(compact), section(normal)
    .replace('function answer(', 'function briefAnswer(')
    .replace("'./profiles/home.mjs'", "'./home.mjs'")
    .replace('    const output = await new Promise', change + '\n    const output = await new Promise'));
});

test('each setup sees the same 32 tasks, one cold warmup and three rotations', () => {
  const { items, blocks, intent } = study;
  assert.equal(items.flatMap(t => t.tests ?? []).length, 76);
  assert.equal(items.filter(t => t.rubric).length, 8);
  assert.equal(blocks.length, 12);
  assert.deepEqual(Object.values(intent).map(r => r.selected), [5, 5, 3, 2]);
  assert.deepEqual(Object.values(intent).map(r => r.wrong), [0, 0, 0, 0]);
  assert.deepEqual(Object.values(intent).map(r => r.recognized), [8, 6, 5, 7]);
  assert.deepEqual(Object.values(intent).map(r => r.falseSelections), [0, 1, 0, 0]);
  for (const [index, block] of blocks.entries()) {
    assert.equal(block.repeat, Math.floor(index / 4) + 1);
    assert.equal(block.schedule.length, 33);
    assert.deepEqual(block.schedule, blocks[index - index % 4].schedule);
    assert.equal(selected(block, 0), null);
    assert.equal(block.schedule.filter((t, i) => selected(block, i)).length, block.arm === 'baseline' ? 0 : 15);
    assert.deepEqual(new Set(block.schedule.slice(1).map(t => t.id)), new Set(items.map(t => t.id)));
  }
  assert.equal(new Set(blocks.map(b => b.schedule[1].id)).size, 3);
});

test('the browser and client agree on all 152 requests, including the rejected development cases', async () => {
  const demo = runInNewContext(await browserRoles() + '\nbriefRules');
  const probes = async name => JSON.parse(await source('../../../test/fixtures/' + name + '-intent.json'));
  const before = await probes('brief');
  const after = await probes('standalone');
  const bad = before.filter(t => briefTopic(t.request) && briefTopic(t.request) !== t.workload);
  assert.equal(bad.length, 4);
  assert.ok(bad.every(t => standaloneTopic(t.request) === null));
  const mistakes = after.filter(t => standaloneTopic(t.request) && standaloneTopic(t.request) !== t.workload);
  assert.equal(mistakes.length, 1);
  assert.equal(mistakes[0].workload, null);
  assert.match(mistakes[0].request, /receipt/);
  assert.equal(standaloneTopic(mistakes[0].request), 'extraction');
  for (const { request } of [...study.items, ...before, ...after]) {
    const id = standaloneTopic(request);
    assert.equal(demo.standaloneTopic(request), id);
    assert.equal(demo.briefRole(id), briefRole(id));
    if (id) assert.equal(briefTopic(request), id);
  }
  for (const req of ['', null, 'x'.repeat(9000), 'Fix it like before.', 'Write an email with the numbers in our previous message.']) {
    assert.equal(standaloneTopic(req), null);
  }
});

test('the parity probe detects changed context, user instructions, reasoning or tool settings', () => {
  const a = { input: [{ role: 'developer', content: [{ text: 'base' }, { text: 'rules' }] },
    { role: 'user', content: [{ text: 'request' }] }], tools: [], reasoning: { effort: 'low' } };
  const b = structuredClone(a);
  b.input[0].content[0].text = 'short';
  assert.deepEqual(differences('codex', a, b), []);
  b.input[0].content[1].text = 'modified';
  b.tools.push('extra');
  b.reasoning.effort = 'high';
  assert.deepEqual(differences('codex', a, b), ['input', 'tools', 'reasoning']);
  const c = { system: [{ text: 'base' }], messages: [{ content: [
    { text: 'rules' },
    { type: 'text', text: '<system-reminder>gitStatus Current branch Recent commits</system-reminder>' },
    { text: 'request' },
  ] }] };
  const d = structuredClone(c);
  d.system[0].text = 'short';
  d.messages[0].content.splice(1, 1);
  d.messages[0].content[0].text += '\n';
  assert.deepEqual(differences('claude', c, d), ['Git status reminder omitted', 'newline after project reminder']);
  d.messages[0].content.at(-1).text = 'altered';
  assert.ok(differences('claude', c, d).includes('messages'));
  assert.equal(c.messages[0].content.length, 3);
});

test('a compact call must carry the selected role, preserved client header and measured usage', () => {
  const packet = { system: [{ text: 'x-anthropic-billing-header: example' }, { text: briefRole('code') }], tools: [] };
  const inspect = () => checkPacket('claude', packet, 'code', study.tools.claude.toolsHash);
  inspect();
  packet.system[1].text = briefRole('writing');
  assert.throws(inspect);
  packet.system[1].text = briefRole('code');
  packet.system[0].text = '';
  assert.throws(inspect);
  const row = { input: 625, cacheRead: 0, output: 20, cacheWrite: 0, extraCost: 0 };
  usage('claude', row, false, 'code');
  for (const fields of [{ input: 0 }, { cacheRead: -1 }, { output: 12000 }, { extraCost: 1 }, { cacheWrite: 5 }]) {
    assert.throws(() => usage('claude', { ...row, ...fields }, false, 'code'));
  }
  assert.throws(() => usage('claude', row, true, 'code'));
  assert.throws(() => usage('claude', row, false, null));
});

test('one expensive setup or one failed repeat can rule out an overall saving', () => {
  const { repeats, uses, rates } = study.plan;
  const plan = { ids: ['one'], repeats, uses, rates };
  const costs = [1, 2, 3].map(() => ({ baseline: 0.001, optimized: 0.001 }));
  const rows = [1, 2, 3].flatMap(repeat => ['baseline', 'optimized'].map(arm => ({
    id: 'one', repeat, arm, input: arm === 'baseline' ? 1000 : 400, cacheRead: 0, cacheWrite: 0,
    output: 10, extraCost: 0, success: true, first: true, topic: arm === 'baseline' ? null : 'code',
  })));
  assert.equal(compare(plan, rows, costs).meetsTarget, true);
  costs[1].optimized = 0.10;
  const r = compare(plan, rows, costs);
  assert.ok(r.savings > 0.3);
  assert.equal(r.meetsTarget, false);
  assert.equal(r.byRepeat[1].optimized.setup, 0.1);
  assert.equal(r.inconclusive, true);
  rows[1].first = rows[1].success = false;
  const failed = compare(plan, rows, costs);
  assert.equal(failed.byRepeat[0].optimized.costPerSuccess, null);
  assert.equal(failed.meetsTarget, false);
  assert.equal(failed.lost, 1);
});
