import { sha256 } from '../../run.mjs';
import { mock } from './mock.mjs';
import { prepare } from './transport.mjs';

// Compare the first inputs in memory, retaining the order of messages,
// tool schemas and user text. Ignore only non-model session identifiers.
// Never write the digest or change what goes to the provider.
export function inputDigest(agent, body) {
  const { metadata, client_metadata, prompt_cache_key, ...copy } = body;
  if (agent === 'codex') copy.input = body.input.map(({ id, ...item }) => item);
  else if (agent !== 'claude') throw new Error('Unsupported client.');
  return sha256(JSON.stringify(copy));
}

export async function checkStable(agent, arm, expected) {
  const initial = [];
  for (let i = 0; i < 2; i++) {
    const hash = await mock(agent, arm, {
      adapt(client, mode, request, packet, index) {
        const result = prepare(client, mode, request, packet, index);
        if (!index) initial.push(inputDigest(client, result.body));
        return result;
      },
    });
    if (hash !== expected) throw new Error('Changed tool inventory or reasoning settings.');
  }
  if (initial.length !== 2 || initial[0] !== initial[1]) throw new Error('Initial client inputs differed.');
}
