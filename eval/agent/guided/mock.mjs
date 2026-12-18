import { bridge } from '../workspace/bridge.mjs';
import { project } from './client.mjs';
import { prepare } from './transport.mjs';
export const example = {
  files: { 'increment.js': 'function solve(x) { return x - 1; }' }, file: 'increment.js',
  request: 'Fix increment.js so the function adds one for every integer.',
  publicTests: [{ input: 5, expected: 6 }, { input: 0, expected: 1 }],
};
const args = JSON.stringify({ path: example.file, content: 'function solve(x) { return x; }' });

// Simulate a native tool call to check both initial and continuation roles.
function respond(res, agent) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  function send(type, contents) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...contents }) + '\n\n');
  }
  if (agent === 'codex') {
    const item = { type: 'function_call', name: 'write_file', namespace: 'mcp__repo',
      id: 'fc_123', call_id: 'call_123', arguments: args };
    const completed = { id: 'resp_1', object: 'response', status: 'completed', output: [item],
      usage: { input_tokens: 75, output_tokens: 8, input_tokens_details: { cached_tokens: 0 } } };
    send('response.created', { response: { ...completed, output: [], status: 'in_progress', usage: null } });
    send('response.output_item.added', { item: { ...item, arguments: '' }, output_index: 0 });
    send('response.function_call_arguments.delta', { delta: args, item_id: item.id, output_index: 0 });
    send('response.output_item.done', { item, output_index: 0 });
    send('response.completed', { response: completed });
  } else {
    send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 75, output_tokens: 0 } } });
    send('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_1',
      name: 'mcp__repo__write_file', input: {} } });
    send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: args } });
    send('content_block_stop', { index: 0 });
    send('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 8 } });
    send('message_stop', {});
  }
  res.end();
}

// The controlled tool result tests delivery, not the quality of a model's answer.
export const probes = [
  [example.request, 'code'],
  ['Extract the two fields as a JSON object from this receipt: 12 coins and 8 cups.', 'extraction'],
  ['Choose one of Left or Right for the west direction. Return the label alone.', 'classification'],
  ['Draft an announcement for the group. The chess club starts at 2 in the library.', 'writing'],
  ['Fix it like last time.', null],
];

export async function mock(agent, arm, request) {
  const seen = [];
  const { tools } = await project({ agent, arm, item: { ...example, request } }, run => bridge({
    agent, model: 'qwen3:4b-instruct', limit: 2, run,
  }, ({ packet, index, res, reject }) => {
    const { body, hash } = prepare(agent, arm, request, packet, index);
    const encoded = JSON.stringify(body);
    if (encoded.includes('Saved.') !== !!index ||
        encoded.includes('FAIL public test 1')) {
      throw new Error('Unexpected save or automatic check outcome.');
    }
    seen.push(hash);
    if (index) reject();
    else respond(res, agent);
  }));
  if (seen.length !== 2 || seen[0] !== seen[1] || tools.length !== 1 ||
      tools[0].tool !== 'write_file' || !tools[0].ok ||
      tools[0].checked !== undefined) throw new Error('Tool call did not complete.');
  return seen[0];
}
