// Post-study error analysis only. No original delivery or grade changes.
// Only counts leave this process. Use synthetic runs, never untrusted code.
import { pathToFileURL } from 'node:url';
import { matches } from '../../run.mjs';
import { gradeCode } from '../code-grade.mjs';
import { soleBlock } from '../prefix/diagnose.mjs';
import { automaticJSON } from '../../../profiles/raw-json.mjs';
import { protocol, readBlock } from './run.mjs';

// The allowed labels in order of the six public classification questions.
// This information was unavailable to the client and is never sent to a model.
const choices = [
  ['Print', 'Audio', 'Digital'], ['book', 'move', 'cancel', 'info'], ['RED', 'BLUE', 'PLAY'],
  ['Rail', 'Stay', 'Meals', 'Other'], ['OFFER', 'WANTED', 'SWAP', 'SOLD'], ['Draft', 'Review', 'Approved', 'Scheduled'],
];

export async function diagnose() {
  const study = await protocol();
  const summaries = {};
  for (const block of study.blocks) {
    const { trials } = await readBlock(study, block);
    const key = block.agent + '-' + block.arm;
    const report = summaries[key] ??= { codeErrors: 0, soleBlock: 0, passesAlone: 0,
      extractionErrors: 0, wrongObject: 0, classificationErrors: 0, wrongListedLabel: 0 };
    for (const row of trials) {
      const item = study.items.find(t => t.id === row.id);
      if (item.workload === 'writing') continue;
      const reply = automaticJSON(item.request, row.answer);
      if (item.workload === 'code') {
        if (await gradeCode(reply, item.tests)) continue;
        report.codeErrors++;
        const code = soleBlock(reply);
        if (!code) continue;
        report.soleBlock++;
        if (await gradeCode(code, item.tests)) report.passesAlone++;
      } else if (!matches(reply, item.expected)) {
        if (item.workload === 'extraction') {
          report.extractionErrors++;
          try {
            const object = JSON.parse(reply);
            if (object && typeof object === 'object' && !Array.isArray(object)) report.wrongObject++;
          } catch { /* Invalid JSON remains an error. */ }
        } else {
          report.classificationErrors++;
          const allowed = choices[Number(item.id.slice(-2)) - 1];
          if (!allowed.includes(item.expected) || !allowed.every(label => item.request.includes(label))) {
            throw new Error('Unexpected classification task.');
          }
          if (allowed.includes(reply.trim())) report.wrongListedLabel++;
        }
      }
    }
  }
  return summaries;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await diagnose());
