import { parseArgs } from 'node:util';
import { parseTask } from '../optimize.mjs';
import { compare, createClient, matches, readText, sha256, sum } from './run.mjs';
import { workload } from './log-workload.mjs';

async function main() {
  const { values } = parseArgs({ options: {
    model: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    return console.log('node eval/replay.mjs --model NAME [--json]\nCompare the two published CI prompts on 200 synthetic logs (400 local calls).');
  }

  const task = await readText(new URL('../examples/logs.json', import.meta.url));
  const { prompt, fixed } = parseTask(task);
  const saved = JSON.parse(await readText(new URL('./logs-results.json', import.meta.url)));
  if (!saved.eligible || saved.taskSha256 !== sha256(task)) throw new Error('Missing or outdated CI candidate.');
  const { chat, ...metadata } = await createClient(values.model);
  const logs = workload();
  const cases = [];
  for (const { id, input, expected } of logs) {
    const row = { id };
    for (const [side, content] of [['baseline', prompt + '\n\n' + fixed], ['guided', saved.candidate]]) {
      const result = await chat([{ role: 'system', content }, { role: 'user', content: input }]);
      row[side] = { ...result, correct: matches(result.response, expected) };
    }
    cases.push(row);
    if (cases.length % 10 === 0) console.error(cases.length + '/' + logs.length + ' pairs complete');
  }
  const totals = compare(sum(cases, 'baseline'), sum(cases, 'guided'));
  const report = {
    ...metadata, taskSha256: saved.taskSha256, candidateSha256: sha256(saved.candidate),
    workloadSha256: sha256(JSON.stringify(logs)), totals,
  };
  if (!values.json) return console.log(report);
  // One line per pair keeps the archived evidence readable in a diff.
  console.log(JSON.stringify(report, null, 2).slice(0, -2) + ',\n  "cases": [\n' +
    cases.map(row => '    ' + JSON.stringify(row)).join(',\n') + '\n  ]\n}');
}

main().catch(error => {
  console.error('Replay failed: ' + error.message);
  process.exitCode = 1;
});
