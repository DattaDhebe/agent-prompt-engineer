import { record as recordWorkspace, validate as validateWorkspace } from '../workspace/report.mjs';
import { score } from '../score.mjs';

const agents = ['codex', 'claude'];
const arms = ['baseline', 'optimized'];
const charges = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];
const operations = ['list_files', 'search', 'read_file', 'write_file', 'check', 'invalid'];
const statuses = ['complete', 'limit', 'exit'];
const read = row => row.tools.some(t => t.ok && t.bytes > 0 && ['read_file', 'search'].includes(t.tool));
const delivered = row => row.status === 'complete' && row.grade === true;

// Only a frozen task can declare that all required context is in the request.
function inlineIds(items) {
  const ids = new Set();
  for (const item of items) {
    if (item.workload === 'code' ? item.inline !== undefined && item.inline !== false :
        typeof item.inline !== 'boolean') throw new Error('Invalid task source.');
    if (item.inline) ids.add(item.id);
  }
  return ids;
}

export async function record(study, runs, panel) {
  const inline = inlineIds(study.items);
  const evidence = await recordWorkspace(study, runs, panel);
  for (const { trials } of evidence.blocks) {
    for (const row of trials) {
      if (inline.has(row.id)) row.pass = delivered(row);
    }
  }
  validate(study, evidence);
  return evidence;
}

export function validate(study, data) {
  const inline = inlineIds(study.items);
  // The frozen workspace validator also checks identities, votes, grades,
  // action schemas and metering. Validate the inline pass explicitly, then
  // project only that bit back onto its older lookup rule in a private copy.
  // The public data, model usage and tool events are never rewritten.
  const copy = structuredClone(data);
  for (const { trials } of copy.blocks) {
    for (const row of trials) {
      if (!inline.has(row.id)) continue;
      if (row.pass !== delivered(row)) throw new Error('Invalid inline pass.');
      row.pass = row.pass && read(row);
    }
  }
  validateWorkspace(study, copy);
}

function counts(keys, rows, field) {
  return Object.fromEntries(keys.map(k => [k, rows.filter(row => row[field] === k).length]));
}

function activity(rows) {
  const actions = rows.flatMap(row => row.tools);
  const bytes = actions.reduce((n, t) => n + t.bytes, 0);
  if (!Number.isSafeInteger(bytes)) throw new Error('Tool bytes exceed the safe integer range.');
  const sessions = matches => rows.filter(matches).length;
  return {
    calls: rows.reduce((n, row) => n + row.calls.length, 0), tools: actions.length, bytes,
    toolFailures: actions.filter(t => !t.ok).length, toolCounts: counts(operations, actions, 'tool'),
    statuses: counts(statuses, rows, 'status'),
    noLookup: sessions(t => !t.code && !t.inline && !read(t)),
    edited: sessions(t => t.tools.some(a => a.tool === 'write_file' && a.ok && a.bytes > 0)),
    checked: sessions(t => t.tools.some(a => a.tool === 'check')),
    modelReads: sessions(read),
    inline: sessions(t => t.inline), inlinePassed: sessions(t => t.inline && t.first),
    fileTasks: sessions(t => !t.inline), filePassed: sessions(t => !t.inline && t.first),
  };
}

function compare({ repeats, uses }, ids, rates, rows) {
  const report = score({ repeats, uses, ids, rates, setup: { baseline: 0, optimized: 0 } }, rows);
  for (const section of [report, ...report.byRepeat]) {
    for (const arm of arms) {
      Object.assign(section[arm], activity(rows.filter(r => r.arm === arm &&
        (section === report || r.repeat === section.repeat))));
    }
    if (section !== report) section.inconclusive = section.savings === null;
    section.losses = {};
    for (const group of ['inline', 'file']) {
      const key = group + 'Passed';
      const lost = Math.max(0, section.baseline[key] - section.optimized[key]);
      section.losses[group] = lost;
      if (!lost) continue;
      const label = group === 'inline' ? 'inline' : 'file-dependent';
      section.meetsTarget = false;
      section.reasons.push('First passes declined on ' + label + ' tasks.');
      if (section !== report) {
        report.reasons.push('Repeat ' + section.repeat + ' lost ' + label + ' first passes.');
      }
    }
  }
  if (report.byRepeat.some(t => t.meetsTarget !== report.meetsTarget)) report.inconclusive = true;
  report.meetsTarget &&= report.byRepeat.every(t => t.meetsTarget);
  return report;
}

function summarize({ plan, items }, blocks, rates) {
  return Object.fromEntries(agents.map(agent => {
    const rows = [];
    for (const { arm, repeat, trials } of blocks.filter(b => b.agent === agent)) {
      for (const { id, calls, tools, status, pass } of trials) {
        const item = items.find(t => t.id === id);
        const usage = Object.fromEntries(charges.map(k => [k, calls.reduce((n, call) => n + call[k], 0)]));
        rows.push({ id, arm, repeat, ...usage, calls, tools, status, first: pass, success: pass,
          inline: !!item.inline, code: item.workload === 'code' });
      }
    }
    return [agent, Object.fromEntries(plan.workloads.map(workload => {
      const ids = items.filter(t => t.workload === workload).map(t => t.id);
      return [workload, compare(plan, ids, rates, rows.filter(row => ids.includes(row.id)))];
    }))];
  }));
}

export function verify(study, data) {
  validate(study, data);
  const rates = study.plan.rates;
  const cold = { ...rates, cacheRead: rates.input, cacheWrite: rates.input };
  const results = { observed: summarize(study, data.blocks, rates), cold: summarize(study, data.blocks, cold) };
  const qualifies = Object.fromEntries(agents.map(agent => [agent, Object.values(results).every(band =>
    Object.values(band[agent]).every(r => r.meetsTarget && !r.inconclusive && r.byRepeat.every(t => t.meetsTarget)))]));
  return { results, qualifies };
}
