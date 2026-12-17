import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { record, reviewPanel } from '../prefix/report.mjs';
import { verify as compare } from '../common/report.mjs';
import { readText } from '../../run.mjs';
import { protocol, source, readBlock } from './run.mjs';

export function verify(study, evidence) {
  const data = structuredClone(evidence);
  for (const [i, block] of data.blocks.entries()) {
    const control = study.blocks[i];
    const active = control.arm === 'optimized';
    if (block.fixedPath !== (control.agent === 'codex' && active)) throw new Error('Unexpected path policy.');
    delete block.fixedPath;
    for (const [index, trial] of block.trials.entries()) {
      const expected = active ? study.choices[control.schedule[index + 1].id] : null;
      if (trial.check !== expected) throw new Error('Unexpected verification reminder.');
      delete trial.check;
    }
  }
  const { results, qualifies } = compare(study, data);
  const { audit, plan } = study;
  for (const agent of Object.keys(plan.agents)) {
    if (audit.wrong) qualifies[agent] = false;
    for (const mode of Object.keys(results)) {
      for (const [id, report] of Object.entries(results[mode][agent])) {
        const selected = study.items.filter(t => t.workload === id && study.choices[t.id]).map(t => t.id);
        const rows = evidence.blocks.filter(b => b.agent === agent && b.arm === 'baseline')
          .flatMap(b => b.trials.filter(t => t.id.startsWith('checks-' + id + '-')));
        const split = (matched) => {
          const base = rows.filter(t => selected.includes(t.id) === matched);
          const candidate = evidence.blocks.filter(b => b.agent === agent && b.arm === 'optimized')
            .flatMap(b => b.trials.filter(t => base.some(u => t.id === u.id && t.repeat === u.repeat)));
          return { attempts: base.length, before: base.filter(t => t.delivered).length,
            after: candidate.filter(t => t.delivered).length };
        };
        report.reminder = split(true);
        report.noReminder = split(false);
        if (audit.wrong) {
          report.meetsTarget = false;
          report.reasons.push('A verification reminder was selected for the wrong task.');
        }
      }
    }
  }
  return { results, qualifies, audit };
}

export async function published() {
  return verify(await protocol(), JSON.parse(await source('results.json')));
}

async function main(action) {
  if (action === 'verify') return console.log(JSON.stringify(await published(), null, 2));
  if (!['blind', 'score'].includes(action)) throw new Error('Use blind, score or verify.');
  const study = await protocol();
  const runs = await Promise.all(study.blocks.map(b => readBlock(study, b)));
  const original = blind(study.items, runs);
  const forms = [1, 2, 3].map(i => join(local, 'checks-review-' + i + '.local.json'));
  const save = (path, data) => writeFile(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (action === 'blind') {
    for (const path of forms) await save(path, original);
    return console.log('Distinct writing answers to review', original.length);
  }
  const reviews = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await record(study, runs, reviewPanel(original, reviews));
  for (const [i, b] of data.blocks.entries()) {
    delete b.attribution;
    b.compact = runs[i].warmup.call.compact;
    b.fixedPath = runs[i].warmup.fixedPath;
    for (const [j, trial] of b.trials.entries()) trial.check = runs[i].trials[j].check;
  }
  const { results } = verify(study, data);
  await save(join(local, 'checks-results.local.json'), data);
  for (const [agent, groups] of Object.entries(results.observed)) {
    for (const [key, r] of Object.entries(groups)) {
      console.log(agent, key, r.baseline.first, r.optimized.first, r.savings, r.meetsTarget, r.inconclusive);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
