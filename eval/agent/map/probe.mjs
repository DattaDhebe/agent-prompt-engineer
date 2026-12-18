import { inputDigest } from '../steady/stability.mjs';
import { sawSource } from './lookup.mjs';
import { isDeepStrictEqual as same } from 'node:util';
import { bridge } from '../workspace/bridge.mjs';
import { project } from './client.mjs';
import { prepare } from './transport.mjs';

// A development-only project. No held-out example or provider call enters
// this probe. The MCP server must actually save and test both functions.
export const example = {
  files: { 'increment.js': 'function solve(x) { return x - 1; }\n' }, file: 'increment.js',
  request: 'Fix increment.js so the function adds one for every integer. Save the fix and run the tests.',
  publicTests: [{ input: 5, expected: 6 }, { input: 0, expected: 1 }],
};
const save = content => ({ tool: 'write_file', args: { path: example.file, content }, ok: true, text: 'Saved.' });
const steps = [
  { tool: 'read_file', args: { path: example.file }, ok: true, text: example.files[example.file] },
  { tool: 'search', args: { query: 'solve' }, ok: true, text: example.file + ':1:' + example.files[example.file].trimEnd() },
  save('function solve(x) { return x; }'),
  { tool: 'check', args: {}, ok: false, text: 'FAIL public test 1 ' + JSON.stringify(example.publicTests[0]) },
  save('function solve(x) { return x + 1; }'),
  { tool: 'check', args: {}, ok: true, text: 'PASS 2 public tests.' },
];

function respond(res, agent, index) {
  const { tool, args } = steps[index];
  const json = JSON.stringify(args);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  function send(type, contents) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...contents }) + '\n\n');
  }
  if (agent === 'codex') {
    const item = { type: 'function_call', name: tool, namespace: 'mcp__repo',
      id: 'fc_' + index, call_id: 'call_' + index, arguments: json };
    const completed = { id: 'resp_' + index, object: 'response', status: 'completed', output: [item],
      usage: { input_tokens: 75, output_tokens: 8, total_tokens: 83, input_tokens_details: { cached_tokens: 0 } } };
    send('response.created', { response: { ...completed, output: [], status: 'in_progress', usage: null } });
    send('response.output_item.added', { item: { ...item, arguments: '' }, output_index: 0 });
    send('response.function_call_arguments.delta', { delta: json, item_id: item.id, output_index: 0 });
    send('response.output_item.done', { item, output_index: 0 });
    send('response.completed', { response: completed });
  } else {
    send('message_start', { message: { id: 'msg_' + index, type: 'message', role: 'assistant', content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 75, output_tokens: 0 } } });
    send('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_' + index,
      name: 'mcp__repo__' + tool, input: {} } });
    send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: json } });
    send('content_block_stop', { index: 0 });
    send('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 8 } });
    send('message_stop', {});
  }
  res.end();
}

// Only a matched tool result can demonstrate delivery. A string elsewhere
// in a prompt or in a tool argument cannot satisfy the check.
function verifyResults(agent, packet, index) {
  const codex = agent === 'codex';
  const results = codex ? packet.input.filter(t => t.type === 'function_call_output') :
    packet.messages.flatMap(m => m.role === 'user' && Array.isArray(m.content)
      ? m.content.filter(p => p.type === 'tool_result') : []);
  if (results.length !== index || results.some((r, i) => {
    const id = codex ? r.call_id : r.tool_use_id;
    const output = JSON.stringify(codex ? r.output : r.content);
    const marker = steps[i].text.split(' {')[0];
    return id !== (codex ? 'call_' : 'toolu_') + i || !output?.includes(marker);
  })) throw new Error('Missing or mismatched tool result at step ' + index + '.');
}

async function mock(open, agent, arm) {
  if (!['codex', 'claude'].includes(agent) || !['baseline', 'map', 'optimized'].includes(arm)) {
    throw new Error('Unknown preflight configuration.');
  }
  const hashes = [];
  let digest;
  const limit = steps.length + 1;
  const { result, tools, final } = await project(open, { agent, arm, item: example }, run => bridge({
    agent, model: 'qwen3:4b-instruct', limit, run,
  }, ({ packet, index, res, reject }) => {
    if (index !== hashes.length) throw new Error('Out-of-order preflight call.');
    verifyResults(agent, packet, index);
    const { body, hash } = prepare(agent, arm, example, packet, index);
    if (!index) digest = inputDigest(agent, body);
    if (index === 1 || index === 2) {
      // Check each operation on its own so one success cannot mask the other.
      const single = agent === 'codex' ? { input: body.input.slice(-2) } : { messages: body.messages.slice(-2) };
      const other = { ...example, file: 'dummy.js', files: { ...example.files, 'dummy.js': example.files[example.file] } };
      if (!sawSource(agent, single, example) || sawSource(agent, single, other)) {
        throw new Error('Failed source verification for ' + agent + ' at step ' + index + '.');
      }
    }
    verifyResults(agent, body, index);
    if (!hash || (index && hash !== hashes[0])) throw new Error('Preflight tool hash changed.');
    hashes.push(hash);
    if (index === steps.length) return reject();
    respond(res, agent, index);
  }));
  const expected = steps.map(({ tool, ok, text }) => ({ tool, ok, bytes: Buffer.byteLength(text) }));
  if (result.capped || result.count !== limit || hashes.length !== limit || !same(tools, expected) ||
      final !== steps[4].args.content) throw new Error('Incomplete repair and check sequence.');
  return { hash: hashes[0], digest };
}

export async function checkStable(open, agent, arm, expected) {
  const first = await mock(open, agent, arm);
  const second = await mock(open, agent, arm);
  if (!first.digest || first.hash !== expected || !same(first, second)) {
    throw new Error('Initial requests, tools or reasoning settings changed.');
  }
}
