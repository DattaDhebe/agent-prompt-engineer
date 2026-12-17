// Post-study analysis. Never execute, rewrite, save or print an answer.
// In particular, a mention of the right command can coexist with a wrong
// alternative or unsafe extra instruction. It receives no credit.
import { pathToFileURL } from 'node:url';
import { protocol, readRuns } from './run.mjs';
import { correct } from './report.mjs';

export function kind(topic, text) {
  if (correct(topic, text)) return 'exact';
  const value = text.trim();
  const inline = /^`([^`\r\n]+)`$/.exec(value);
  const block = /^```(?:sh|shell|console|bash|cmd|zsh|powershell)?[ \t]*\r?\n([^`\r\n]+)\r?\n```$/i.exec(value);
  const wrapped = inline ?? block;
  if (wrapped && correct(topic, wrapped[1])) return 'wrapped';
  const mentioned = topic === 'test' ? /\bnpm (?:test|run test|t)\b/ : /\bnpm run build\b/;
  return mentioned.test(value) ? 'mentioned' : 'absent';
}

export async function diagnose() {
  const study = await protocol();
  const { rows } = await readRuns(study);
  const results = {};
  for (const { agent, arm, id, answer } of rows) {
    if (id === 'warmup') continue;
    const { topic } = study.items.find(t => t.id === id);
    const group = results[[agent, arm, topic].join('-')] ??= { exact: 0, wrapped: 0, mentioned: 0, absent: 0 };
    group[kind(topic, answer)]++;
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await diagnose()));
