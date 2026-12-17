// After grading, distinguish complete repairs from answers passing only
// some tests. The diagnostic never gives partial credit or changes delivery.
// Use only local synthetic trials. Do not run on untrusted code.
import { pathToFileURL } from 'node:url';
import { gradeCode } from '../code-grade.mjs';
import { protocol } from './run.mjs';
import { observations } from './interrupted.mjs';

export async function diagnose() {
  const study = await protocol();
  const runs = await observations(study);
  const counts = {};
  for (const [index, { trials }] of runs.entries()) {
    const { agent, arm, repeat } = study.blocks[index];
    const scope = agent === 'claude' && repeat === 1 ? 'unpaired' : 'paired';
    const group = counts[[agent, arm, scope].join('-')] ??= { none: 0, some: 0, nine: 0, all: 0 };
    for (const { id, answer } of trials) {
      const { tests } = study.items.find(item => item.id === id);
      if (!tests) continue;
      if (tests.length !== 10) throw new Error('Expected ten tests.');
      let passed = 0;
      for (const test of tests) if (await gradeCode(answer, [test])) passed++;
      if ((passed === 10) !== await gradeCode(answer, tests)) throw new Error('Inconsistent code grade.');
      group[passed === 0 ? 'none' : passed === 10 ? 'all' : passed === 9 ? 'nine' : 'some']++;
    }
  }
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await diagnose());
