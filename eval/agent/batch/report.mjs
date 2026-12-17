import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readText } from '../../run.mjs';
import { local } from '../collect.mjs';
import { assess, blind } from '../report.mjs';
import { audit, protocol, readBlock, source } from './run.mjs';
import { verify } from './verify.mjs';

const usage = row => Object.fromEntries(['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'].map(k => [k, row[k]]));
const json = data => JSON.stringify(data, null, 2) + '\n';
const form = id => join(local, 'batch-review-' + id + '.local.json');

export async function published() {
  const study = await protocol();
  return verify(study, JSON.parse(await source('results.json')), await audit(study));
}

export function combine(original, reviews) {
  if (reviews.length !== 3 || reviews.some(rows => !Array.isArray(rows) ||
      !isDeepStrictEqual(rows.map(row => ({ ...row, checks: '' })), original) ||
      rows.some(row => typeof row.checks !== 'string' || !/^[01]{4}$/.test(row.checks)))) {
    throw new Error('Only the four rubric bits can change.');
  }
  return original.map((row, i) => ({ ...row, checks: [0, 1, 2, 3].map(j =>
    Number(reviews.filter(r => r[i].checks[j] === '1').length >= 2)).join('') }));
}

async function record(study, block, reviews) {
  const groups = [];
  for (const { calls, fallback, members, ...group } of block.batches) {
    const grades = [];
    for (const { id, answer } of members) {
      const item = study.items.find(t => t.id === id);
      const grade = await assess(item, answer, reviews);
      grades.push({ first: !fallback && grade.success, ...grade });
    }
    groups.push({ ...group, fallback, calls: calls.map(usage), grades });
  }
  return { setup: usage(block.setup), groups };
}

async function main() {
  const action = process.argv[2];
  if (action === 'verify') return console.log(json(await published()));
  if (!['blind', 'score'].includes(action)) throw new Error('Use report.mjs blind|score|verify');
  const study = await protocol();
  const data = { planSha256: study.planSha256, agents: {} };
  const blocks = [];
  for (const agent of Object.keys(study.plan.agents)) {
    for (const arm of ['baseline', 'optimized']) {
      const block = await readBlock(study, agent, arm);
      const { toolsHash, developerParts } = block;
      const entry = data.agents[agent] ??= { toolsHash, developerParts };
      if (toolsHash !== entry.toolsHash || developerParts !== entry.developerParts) throw new Error('Different client settings.');
      blocks.push({ agent, arm, block });
    }
  }
  const original = blind(study.items, blocks.map(b => b.block));
  const raters = [1, 2, 3];
  if (action === 'blind') {
    for (const id of raters) await writeFile(form(id), json(original), { flag: 'wx', mode: 0o600 });
    return console.log('Unique answers', original.length);
  }
  const sheets = await Promise.all(raters.map(async id => JSON.parse(await readText(form(id)))));
  const reviews = combine(original, sheets);
  const unanimous = reviews.filter((r, i) => sheets.every(s => s[i].checks === r.checks)).length;
  console.log('Unanimous on all four checks', unanimous, 'of', original.length);
  for (const { agent, arm, block } of blocks) data.agents[agent][arm] = await record(study, block, reviews);
  const { results } = verify(study, data, await audit(study));
  await writeFile(join(local, 'batch-results.local.json'), json(data), { flag: 'wx', mode: 0o600 });
  for (const [agent, reports] of Object.entries(results.observed)) {
    for (const [name, r] of Object.entries(reports)) {
      console.log(agent, name, r.baseline.first, r.optimized.first, r.optimized.success, r.grouped, r.calls, r.savings, r.meetsTarget);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
