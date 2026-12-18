import { inputDigest } from '../steady/stability.mjs';
import { mock } from '../steady/mock.mjs';
import { project } from './client.mjs';
import { prepare } from './transport.mjs';

export async function checkStable(open, agent, arm, expected) {
  const initial = [];
  for (let i = 0; i < 2; i++) {
    const hash = await mock(agent, arm, {
      open: (args, work) => project(open, args, work),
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
