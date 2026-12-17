import { pathToFileURL } from 'node:url';
import { functionRequest } from '../../../profiles/function.mjs';
import { readText, sha256 } from '../../run.mjs';

const source = path => readText(new URL(path, import.meta.url));
export async function screen() {
  const spec = JSON.parse(await source('screen.json'));
  for (const [name, hash] of Object.entries(spec.sources)) {
    if (sha256(await source(name)) !== hash) throw new Error('Changed input ' + name);
  }
  const panel = JSON.parse(await source('../../../test/fixtures/function-intent.json'));
  const tasks = JSON.parse(await source('tasks.json'));
  if (panel.length !== 75 || panel.filter(t => t.eligible === true).length !== 30 ||
      panel.filter(t => t.eligible === false).length !== 45 || tasks.length !== 10 ||
      tasks.some((t, i) => t.id !== 'function-' + String(i + 1).padStart(2, '0') ||
        t.workload !== 'code' || !Array.isArray(t.tests) || t.tests.length < 8) ||
      new Set([...panel, ...tasks].map(t => t.request)).size !== 85) throw new Error('Unexpected cases.');
  const changed = ({ request }) => {
    const candidate = functionRequest(request);
    if (!request.trim() || !candidate.startsWith(request)) throw new Error('Changed original request.');
    return request !== candidate;
  };
  const eligible = panel.filter(t => t.eligible);
  const unrelated = panel.filter(t => !t.eligible);
  const falseSelections = unrelated.filter(changed).length;
  const selected = tasks.filter(changed).length;
  return { eligible: eligible.length, recognized: eligible.filter(changed).length,
    unrelated: unrelated.length, falseSelections, tasks: tasks.length, selected,
    proceed: !falseSelections && selected > 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await screen());
