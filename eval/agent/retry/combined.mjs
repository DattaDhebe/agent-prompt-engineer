import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { blind } from '../report.mjs';
import { reviewPanel } from '../prefix/report.mjs';
import { protocol, readBlock, source } from './run.mjs';
import { supplement, readBlock as readExtra } from './repeat.mjs';
import { readPartial, recordPartial, validatePartial } from './partial.mjs';
import { record, verify } from './report.mjs';

const split = 8;
const originalPlan = '515401e41533ae0ebb98450df1dc4761e767e689fd153cf31b5f097e0e721719';
const extraPlan = '5172264954390671d7afd8c698347bbd0b17f5db5cecf87ba4d70ae242af6208';
const forms = [1, 2, 3].map(i => join(local, 'retry-review-' + i + '.local.json'));

function checkPlans(study, extra) {
  if (study.planSha256 !== originalPlan || study.blocks.length !== 12 ||
      !same(extra, { ...study, planSha256: extraPlan, blocks: study.blocks.slice(split) })) {
    throw new Error('Expected the frozen original and supplemental schedules.');
  }
}

// Even a favorable numerical result cannot resolve the interrupted comparison.
function descriptive(report) {
  for (const agent of Object.keys(report.qualifies)) {
    report.qualifies[agent] = false;
    for (const view of [report.results, report.stopped]) {
      for (const band of Object.values(view)) {
        for (const group of Object.values(band[agent])) {
          for (const row of [group, ...group.byRepeat]) {
            row.meetsTarget = false;
            row.inconclusive = true;
            row.reasons = ['Original run interrupted. Descriptive only.', ...(row.reasons ?? [])];
          }
        }
      }
    }
  }
  return report;
}

// Keep only the anonymous writing votes used in the first two intact pairs.
function firstTwo(study, data) {
  const blocks = structuredClone(data.blocks.slice(0, split));
  const used = new Map();
  for (const block of blocks) {
    for (const { calls } of block.tasks) {
      for (const call of calls) {
        if (call.review === undefined) continue;
        if (!used.has(call.review)) used.set(call.review, used.size);
        call.review = used.get(call.review);
      }
    }
  }
  const reviews = [...used.keys()].map(i => data.reviews[i]);
  const subset = { ...study, plan: { ...study.plan, repeats: 2 }, blocks: study.blocks.slice(0, split) };
  return descriptive(verify(subset, { blocks, reviews }));
}

export function verifyCombined(study, extra, evidence, { originalOnly = false } = {}) {
  checkPlans(study, extra);
  if (!same(Object.keys(evidence).sort(), ['blocks', 'interruption', 'reviews'])) {
    throw new Error('Unexpected evidence fields.');
  }
  const { blocks, reviews, interruption } = evidence;
  validatePartial(study, interruption);
  if (!Array.isArray(blocks) || blocks.length !== study.blocks.length ||
      blocks.some((b, i) => b.planSha256 !== (i < split ? originalPlan : extraPlan))) {
    throw new Error('Mismatched original or supplemental source.');
  }
  // The frozen grader expects a single plan. Adapt only its in-memory copy,
  // after checking both schedules and every block's provenance.
  const normalized = blocks.map((b, i) => i < split ? b : { ...b, planSha256: originalPlan });
  const report = verify(study, { blocks: normalized, reviews });
  return { ...(originalOnly ? firstTwo(study, evidence) : descriptive(report)), interruption };
}

export async function published(options) {
  return verifyCombined(await protocol(), await supplement(), JSON.parse(await source('evidence.json')), options);
}

export const originalPairs = () => published({ originalOnly: true });

export async function recordCombined(study, extra, runs, partial, completed) {
  checkPlans(study, extra);
  if (runs.length !== study.blocks.length) throw new Error('Missing complete blocks.');
  const panel = reviewPanel(blind(study.items, [...runs, partial]), completed);
  const interruption = await recordPartial(study, partial, panel);
  const keys = new Set(blind(study.items, runs).map(row => row.key));
  const data = await record(study, runs, panel.filter(row => keys.has(row.key)));
  for (const block of data.blocks.slice(split)) block.planSha256 = extraPlan;
  const evidence = { ...data, interruption };
  verifyCombined(study, extra, evidence);
  return evidence;
}

// One line per task makes the public meter and grades inspectable in a diff.
function format({ blocks, reviews, interruption }) {
  const rows = blocks.map(({ tasks, ...header }) => {
    const calls = tasks.map(task => JSON.stringify(task)).join(',\n      ');
    return JSON.stringify(header).slice(0, -1) + ',"tasks":[\n      ' + calls + '\n    ]}';
  });
  return '{\n  "blocks": [\n    ' + rows.join(',\n    ') + '\n  ],\n  "reviews": ' + JSON.stringify(reviews) +
    ',\n  "interruption": ' + JSON.stringify(interruption) + '\n}\n';
}

async function main(action) {
  if (action === 'verify') {
    const { qualifies, interruption } = await published();
    return console.log(JSON.stringify({ qualifies, interruption }, null, 2));
  }
  if (!['blind', 'record'].includes(action)) throw new Error('Use blind, record or verify.');
  const study = await protocol();
  const extra = await supplement();
  checkPlans(study, extra);
  const runs = [
    ...await Promise.all(study.blocks.slice(0, split).map(b => readBlock(study, b))),
    ...await Promise.all(extra.blocks.map(b => readExtra(extra, b))),
  ];
  const partial = await readPartial(study);
  if (action === 'blind') {
    const original = blind(study.items, [...runs, partial]);
    for (const path of forms) {
      await writeFile(path, JSON.stringify(original, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    }
    return console.log('Distinct writing answers to review', original.length);
  }
  const completed = await Promise.all(forms.map(async path => JSON.parse(await readText(path))));
  const data = await recordCombined(study, extra, runs, partial, completed);
  const text = format(data);
  if (!same(JSON.parse(text), data)) throw new Error('Evidence serialization failed.');
  await writeFile(new URL('evidence.json', import.meta.url), text, { flag: 'wx' });
  console.log(data.blocks.length, 'complete blocks and one separate interruption recorded.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv[2]); } catch (error) {
    // JSON parser errors may quote private replies or review text.
    if (error instanceof SyntaxError) throw new Error('Invalid JSON in a retry input.');
    throw error;
  }
}
