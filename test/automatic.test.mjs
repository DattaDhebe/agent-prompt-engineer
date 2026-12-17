import assert from 'node:assert/strict';
import test from 'node:test';
import { automaticJSON, rawJSON } from '../profiles/raw-json.mjs';
import { protocol, record, verify } from '../eval/agent/automatic/run.mjs';

const request = 'I bought 8 pears. Give me only one raw JSON object with item and quantity.';
const fence = '\x60\x60\x60';
const body = ' {"b":9007199254740993, "a":"\\u0061", "z":-0} ';
const wrapped = '\r\n' + fence + 'json\r\n' + body + '\r\n' + fence + '  ';

test('automatic delivery recognizes direct JSON requests without changing object bytes', () => {
  for (const r of [
    request, 'From this notice, pull out the date and vendor. Return only a JSON object.',
    'Only the JSON object please. Extract the color from "azure".',
    'Extract the fields as JSON only. Input: item=pear qty=8',
    'Give me a JSON object with item and price. No Markdown or extra text.',
    'Extract item and price as one JSON object, no code fences or commentary.',
    'The response must be exactly one JSON object. Convert "A:1" into key and count.',
  ]) {
    assert.equal(rawJSON(r), true, r);
    assert.equal(automaticJSON(r, wrapped), body);
  }
  for (const value of [body, 'null', '\x60{}\x60', 'prefix' + wrapped, wrapped + ' note',
    wrapped + '\n' + wrapped, wrapped.replace(body, '[]'), wrapped.replace(body, '{'),
    wrapped.replace(body, 'null'), wrapped.replace('json', 'javascript'), wrapped + ' '.repeat(65536)]) {
    assert.equal(automaticJSON(request, value), value);
  }
});

test('ambiguous, quoted, conflicting and non-object requirements pass through', () => {
  for (const r of [
    null, {}, 'Get the count.', 'Extract the fields as JSON.', 'Can you explain a raw JSON object?',
    'Summarize this. ' + request, 'Source: ' + request, 'Input:\n' + request,
    '> ' + request, 'Read this.\n---\n' + request, '"' + request + '"',
    'Write a prompt. ' + request, 'Validate this raw JSON object.', 'Give me a JSON object, no arrays.',
    request + ' Also send me a note.', request + ' Then give a rationale.', request + ' Or a list.',
    request + ' Do not return the result directly.', request + ' Show as a code block.',
    request + ' Use Markdown.', request + ' Enclose in tags.', request + ' One per record.',
    request + ' Input: use a Markdown table.', request + ' If possible, provide a summary.',
    request + '\u202e', request + ' '.repeat(8192),
  ]) {
    assert.equal(rawJSON(r), false, String(r));
    assert.equal(automaticJSON(r, wrapped), wrapped);
  }
});

test('fixed task order, shared calls and strict trial validation', async () => {
  const study = await protocol();
  assert.equal(study.schedule.length, 49);
  const data = { planSha256: study.planSha256, agents: {} };
  for (const agent of Object.keys(study.plan.agents)) {
    const usage = { input: 5000, output: 24, cacheRead: 0, cacheWrite: 0, extraCost: 0 };
    const warmup = { ...usage, call: { developerParts: agent === 'codex' ? 3 : 0 } };
    const trials = study.schedule.slice(1).map(({ id, repeat }, i) => {
      const item = study.items[(i + Math.floor(i / 16)) % 16];
      assert.equal(id, item.id);
      const json = JSON.stringify(item.expected);
      const answer = i % 2 ? fence + 'json\n' + json + '\n' + fence : json;
      return { id, repeat, ...usage, answer, delivery: { text: 'wrong alternative' } };
    });
    const entry = await record(study, { warmup, trials, toolsHash: 'f'.repeat(64) });
    assert.ok(!JSON.stringify(entry).includes('wrong alternative'));
    data.agents[agent] = entry;
  }
  const { results } = await verify(study, data);
  for (const { extraction: r } of Object.values(results.observed)) {
    assert.equal(r.baseline.success, 24);
    assert.equal(r.optimized.success, 24 + r.unwrapped);
    assert.equal(r.baseline.projectedCost, r.optimized.projectedCost);
  }
  for (const mutate of [
    e => { e.developerParts = 2; }, e => { e.toolsHash = 'x'; },
    e => { e.series.setup.cacheRead = 1; }, e => { e.series.trials.reverse(); },
    e => { e.series.trials[1].answer = 'private'; }, e => { e.series.trials[1].input = 0; },
    e => { e.series.trials[0].unwrapped = true; }, e => { e.series.trials[0].delivered = false; },
    e => { e.series.trials[0].first = false; }, e => { e.series.trials.pop(); },
  ]) {
    const bad = structuredClone(data);
    mutate(bad.agents.codex);
    await assert.rejects(verify(study, bad));
  }
});
