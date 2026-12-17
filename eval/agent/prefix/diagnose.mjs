// Post-study diagnostic only. No change to any original grade or delivery.
// Use the synthetic run files only, never untrusted code or user answers.
import { pathToFileURL } from 'node:url';
import { gradeCode } from '../code-grade.mjs';
import { protocol, readBlock } from './run.mjs';

// The original grader accepts a single plain/JS fence. For a failure,
// check whether exactly one matching fenced block appeared in a longer
// response. Do not combine snippets or attempt to repair the code.
export function soleBlock(text) {
  if (typeof text !== 'string' || text.length > 16384) return null;
  const parts = text.split('```');
  if (parts.length !== 3 || !(parts[0].trim() || parts[2].trim())) return null;
  const block = /^(?:js|javascript)?[ \t]*\r?\n([\s\S]+?)\r?\n[ \t]*$/i.exec(parts[1]);
  return block?.[1] ?? null;
}

export async function diagnose() {
  const study = await protocol();
  const summaries = {};
  for (const block of study.blocks) {
    const { trials } = await readBlock(study, block);
    const key = block.agent + '-' + block.arm;
    const stats = summaries[key] ??= { attempts: 0, passed: 0, extra: 0, soleBlock: 0, passesAlone: 0 };
    for (const row of trials) {
      const item = study.items.find(t => t.id === row.id);
      if (item.workload !== 'code') continue;
      stats.attempts++;
      if (await gradeCode(row.answer, item.tests)) {
        stats.passed++;
        continue;
      }
      const fenced = /^```(?:javascript|js)?[ \t]*\r?\n([\s\S]+?)\r?\n```$/i.exec(row.answer.trim());
      const source = (fenced?.[1] ?? row.answer).trim().replace(/;$/, '').trimEnd();
      if (!/^function\s+solve\s*\([\s\S]*\}$/.test(source) && row.answer.includes('function solve(')) stats.extra++;
      const code = soleBlock(row.answer);
      if (!code) continue;
      stats.soleBlock++;
      if (await gradeCode(code, item.tests)) stats.passesAlone++;
    }
  }
  return summaries;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await diagnose());
