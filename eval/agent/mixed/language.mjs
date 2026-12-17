import { pathToFileURL } from 'node:url';
import { contract } from '../../../profiles/format.mjs';
import { requirement } from '../../../profiles/requirements.mjs';
import { source } from './run.mjs';

function score(probes, detect) {
  const good = { code: 0, extraction: 0, classification: 0 };
  const falseSelections = { ...good };
  const eligible = { ...good };
  let unrelated = 0, abstained = 0;
  for (const { target, request } of probes) {
    if (!request?.trim() || (target !== null && !Object.hasOwn(eligible, target))) throw new Error('Invalid probe.');
    const choice = detect(request);
    if (target) eligible[target]++;
    else unrelated++;
    if (!choice) {
      if (!target) abstained++;
    } else if (choice.topic === target) good[target]++;
    else falseSelections[choice.topic]++;
  }
  return { eligible, good, falseSelections, unrelated, abstained };
}

// Independent request recognition only. No model responses, grading keys or
// candidate-specific adjustments are used here.
export async function language() {
  const data = {};
  for (const [name, filename] of [['first', 'mixed-intent'], ['second', 'format-generalization']]) {
    const probes = JSON.parse(await source('../../../test/fixtures/' + filename + '.json'));
    if (new Set(probes.map(p => p.request)).size !== probes.length) throw new Error('Duplicate probe.');
    data[name] = { original: score(probes, contract), candidate: score(probes, requirement) };
  }
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await language(), null, 2));
}
