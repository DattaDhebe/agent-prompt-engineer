// Exploratory only. Extra prose is still a failure on a function-only
// request. Never use this to change an answer, a grade or a launch decision.
import { pathToFileURL } from 'node:url';
import { gradeCode } from '../code-grade.mjs';
import { soleBlock } from '../prefix/diagnose.mjs';
import * as revision from './run.mjs';

export async function diagnose({ protocol, readBlock } = revision) {
  const study = await protocol();
  const repairs = new Map(study.items.filter(t => t.workload === 'code').map(t => [t.id, t.tests]));
  const counts = {};
  for (const block of study.blocks) {
    const run = await readBlock(study, block);
    const stats = counts[block.agent + '-' + block.arm] ??=
      { attempts: 0, passed: 0, failedWithOneBlock: 0, passedAlone: 0 };
    for (const { id, answer } of run.trials) {
      const checks = repairs.get(id);
      if (!checks) continue;
      stats.attempts++;
      if (await gradeCode(answer, checks)) {
        stats.passed++;
        continue;
      }
      const snippet = soleBlock(answer);
      if (!snippet) continue;
      stats.failedWithOneBlock++;
      if (await gradeCode(snippet, checks)) stats.passedAlone++;
    }
  }
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lean = process.argv[2] === '--lean';
  if (process.argv.length !== (lean ? 3 : 2)) throw new Error('Expected no arguments or --lean.');
  console.table(await diagnose(lean ? await import('../lean/run.mjs') : revision));
}
