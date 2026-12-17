import assert from 'node:assert/strict';
import test from 'node:test';
import { readText } from '../eval/run.mjs';
import { source } from '../eval/agent/prefix/probe.mjs';
import { attribution, file, protocol } from '../eval/agent/prefix/run.mjs';

test('experimental Claude child differs only by the native attribution setting', async () => {
  const control = await readText(new URL('../local.mjs', import.meta.url));
  const client = await source('client.mjs');
  const region = text => text.slice(text.indexOf('function client(')).split('async function main()')[0].trim();
  assert.equal(region(client), region(control)
    .replace('CLAUDE_CONFIG_DIR: home,', "CLAUDE_CODE_ATTRIBUTION_HEADER: '0', CLAUDE_CONFIG_DIR: home,")
    .replace("'./profiles/home.mjs'", "'../../../profiles/home.mjs'"));
});

test('twelve cold blocks each have one warmup and no duplicate tasks', async () => {
  const study = await protocol();
  const { blocks, items, plan } = study;
  assert.equal(new Set(blocks.map(file)).size, 12);
  assert.equal(blocks.length, 12);
  assert.deepEqual(blocks.map(b => b.agent[1] + b.arm[0]),
    'ob oo lo lb lb lo oo ob ob oo lo lb'.split(' '));
  for (const [i, block] of blocks.entries()) {
    assert.equal(block.repeat, Math.floor(i / 4) + 1);
    assert.equal(block.schedule.length, 21);
    assert.equal(block.schedule[0].request, plan.warmup);
    assert.deepEqual(block.schedule, blocks[i - i % 4].schedule);
    assert.deepEqual(new Set(block.schedule.slice(1).map(t => t.id)), new Set(items.map(t => t.id)));
    assert.equal(attribution(block), block.agent === 'codex' ? null : block.arm === 'baseline');
  }
  assert.equal(new Set(blocks.map(b => b.schedule[1].id)).size, 3);
  assert.equal(items.filter(t => t.tests?.length >= 7).length, 5);
  assert.equal(items.filter(t => t.rubric?.length === 4).length, 5);
  assert.equal(items.filter(t => t.expected !== undefined).length, 10);
});
