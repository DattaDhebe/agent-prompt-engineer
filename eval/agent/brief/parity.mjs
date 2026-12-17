// Check native CLI request assembly with an isolated mock provider. A 400
// response ends each invocation before inference. Nothing is saved or relayed.
import { execFileSync } from 'node:child_process';
import { capture, withoutInference } from '../../../scripts/mock-turn.mjs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { answer } from '../../../local.mjs';
import { briefAnswer } from '../../../profiles/brief-client.mjs';
import { standaloneTopic } from '../../../profiles/standalone.mjs';
import { projectTurn } from '../../../profiles/context.mjs';
import { withHomeSlot } from '../../../profiles/home.mjs';
import { executable } from '../runtime.mjs';
import { defaultGuide, withProject } from '../prefix/probe.mjs';
import { checkPacket } from './client.mjs';
import { protocol } from './run.mjs';

const requests = [
  'Fix this JavaScript function so it adds two numbers. Return only the corrected function.\nfunction add(a,b) { return a-b; }',
  'Extract the event city as one JSON object with the key city. The concert takes place in Turin.',
  'Classify the request as billing, technical or sales. Give one label only. I need to correct a duplicate charge.',
  'Draft a short note thanking Pat for bringing fruit to our picnic on Saturday.',
];

export function differences(agent, original, candidate) {
  // The client homes are emptied between turns at the same path. Ignore
  // message IDs and transport identifiers, never the task or its attachments.
  const inspect = packet => {
    const { client_metadata, metadata, prompt_cache_key, ...rest } = structuredClone(packet);
    if (agent === 'codex') {
      rest.input[0].content[0].text = '';
      for (const message of rest.input) {
        if (/^msg_[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(message.id)) delete message.id;
      }
    } else if (agent === 'claude') rest.system.at(-1).text = '';
    else throw new Error('Unknown client.');
    return rest;
  };
  const a = inspect(original);
  const b = inspect(candidate);
  const changes = [];
  if (agent === 'claude') {
    const left = a.messages[0].content;
    const right = b.messages[0].content;
    const reminder = left[1]?.text ?? '';
    if (left.length === 3 && right.length === 2 && left[1].type === 'text' &&
        reminder.includes('<system-reminder>') && reminder.includes('gitStatus') &&
        /current branch/i.test(reminder) && /recent commits/i.test(reminder)) {
      changes.push('Git status reminder omitted');
      left.splice(1, 1);
      if (right[0].text === left[0].text + '\n') {
        changes.push('newline after project reminder');
        right[0].text = left[0].text;
      }
    }
  }
  return changes.concat([...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key =>
    !Object.hasOwn(a, key) || !Object.hasOwn(b, key) || !isDeepStrictEqual(a[key], b[key])));
}

async function compare(study, cwd, endpoint, agent, request, slot) {
  const packets = [];
  const guide = (await defaultGuide()).trimEnd();
  for (const send of [answer, briefAnswer]) {
    const { packet: observed, source } = await capture(send, { agent, cwd, request, endpoint, slot });
    if (source !== guide) throw new Error('Unexpected project rules.');
    const topic = send === answer ? null : standaloneTopic(request);
    checkPacket(agent, observed, topic, study.tools[agent].toolsHash);
    const choice = projectTurn(agent, observed, request, guide, []);
    if (choice?.guide !== guide || choice.topic !== null) throw new Error('Unexpected project instructions.');
    packets.push(observed);
  }
  const changed = differences(agent, ...packets);
  console.log(agent, standaloneTopic(request), changed.length ? 'Changed fields ' + changed.join(', ') : 'Matched');
  const expected = agent === 'codex' ? [] : ['Git status reminder omitted', 'newline after project reminder'];
  return isDeepStrictEqual(changed, expected);
}

async function main() {
  const study = await protocol();
  await withoutInference(study.plan.runtime, async endpoint => {
    await withProject(async cwd => {
      for (const agent of Object.keys(study.plan.agents)) {
        const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
        if (version !== study.plan.agents[agent]) throw new Error('Unexpected client version.');
        for (const [i, request] of requests.entries()) {
          if (standaloneTopic(request) !== study.plan.workloads[i]) throw new Error('Unexpected role.');
          if (!await withHomeSlot(slot => compare(study, cwd, endpoint, agent, request, slot))) process.exitCode = 1;
        }
      }
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
