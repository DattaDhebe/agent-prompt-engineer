import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { verifyTopic, checkFor } from '../../../profiles/verify-task.mjs';

const topics = ['code', 'extraction', 'classification', 'writing'];
const load = name => readText(new URL('../../../' + name, import.meta.url));

// Fix each check before opening the independent panel. If a check selects
// a single wrong request or recognizes no eligible request, omit it entirely.
// The task suite and its grades never participate in this choice.
export async function screen() {
  if (sha256(await load('profiles/verify-task.mjs')) !==
      'eddc17cfab121cfa14e1c7c0a475c078f866b7717e5f4239a8d43545b785ecaf') throw new Error('Changed rule.');
  const file = await load('test/fixtures/verify-intent.json');
  if (sha256(file) !== 'c62e952f0ffc7d24a68011e172751a57426667837ec455a5fddf4e7e43781db6') throw new Error('Changed panel.');
  const cases = JSON.parse(file);
  if (cases.length !== 72 || new Set(cases.map(t => t.request)).size !== 72 ||
      cases.filter(t => t.topic === null).length !== 40 ||
      !topics.every(id => cases.filter(t => t.topic === id).length === 8)) throw new Error('Invalid panel.');
  return Object.fromEntries(topics.map(id => {
    const selected = cases.filter(t => verifyTopic(t.request) === id);
    const recognized = selected.filter(t => t.topic === id).length;
    const falseSelections = selected.length - recognized;
    return [id, { recognized, falseSelections, enabled: recognized > 0 && !falseSelections }];
  }));
}

export function reminder(request, panel) {
  const id = verifyTopic(request);
  return id && panel[id]?.enabled === true ? checkFor(id) : '';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await screen());
