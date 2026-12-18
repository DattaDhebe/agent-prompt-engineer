import { mkdir, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { protocol } from '../eval/agent/collect.mjs';
import { routine } from '../eval/agent/routine.mjs';
import { selective } from '../eval/agent/selective.mjs';
import { direct } from '../eval/agent/direct.mjs';
import { deliveryPair } from '../eval/agent/json.mjs';
import { select } from '../profiles/select.mjs';
import { jsonObject } from '../profiles/json-object.mjs';
import { compareWorkloads } from '../eval/agent/report.mjs';
import { study } from '../eval/agent/context/run.mjs';
import { evaluate } from '../eval/agent/context/report.mjs';
import { intentAudit } from '../eval/agent/context/intent.mjs';
import { protocol as deliveryProtocol, verify as verifyDelivery } from '../eval/agent/delivery/run.mjs';
import { protocol as mixedProtocol } from '../eval/agent/mixed/run.mjs';
import { verify as verifyMixed } from '../eval/agent/mixed/report.mjs';
import { published as verifiedCache } from '../eval/agent/cache/report.mjs';
import { atReadRate } from '../eval/agent/cache/pricing.mjs';
import { accuracyBudget, verifiedDecision } from '../eval/agent/decision/impact.mjs';
import { published as verifiedAutomatic } from '../eval/agent/automatic/run.mjs';
import { published as verifiedBatch } from '../eval/agent/batch/report.mjs';
import { published as verifiedRecords } from '../eval/agent/records/evidence.mjs';
import { published as verifiedPrefix } from '../eval/agent/prefix/report.mjs';
import { published as verifiedRecheck } from '../eval/agent/recheck/run.mjs';
import { breakdown as verifiedBrief } from '../eval/agent/brief/breakdown.mjs';
import { published as verifiedSolo } from '../eval/agent/solo/interruption.mjs';
import { comparison as verifiedCommon, reprice } from '../eval/agent/common/prices.mjs';
import { commonRole } from '../eval/agent/common/role.mjs';
import { published as verifiedChecks } from '../eval/agent/checks/interrupted.mjs';
import { browserChecks } from './export-check-preview.mjs';
import { published as verifiedDispatch } from '../eval/agent/dispatch/interrupted.mjs';
import { published as verifiedRevision } from '../eval/agent/revision/report.mjs';
import { published as verifiedRetry } from '../eval/agent/retry/combined.mjs';
import { published as verifiedWorkspace } from '../eval/agent/workspace/evidence.mjs';
import { published as verifiedSources } from '../eval/agent/sources/evidence.mjs';
import { published as verifiedDesk } from '../eval/agent/desk/evidence.mjs';
import { published as verifiedNative } from '../eval/agent/native/evidence.mjs';
import { published as verifiedSteady } from '../eval/agent/steady/evidence.mjs';
import { published as verifiedLinked } from '../eval/agent/linked/evidence.mjs';
import { published as verifiedGuided } from '../eval/agent/guided/evidence.mjs';
import { published as verifiedChecked } from '../eval/agent/checked/evidence.mjs';
import { published as verifiedLean } from '../eval/agent/lean/report.mjs';
import { published as verifiedConfirm } from '../eval/agent/confirm/report.mjs';
import { published as verifiedRoute } from '../eval/agent/route/report.mjs';
import { switchPrice } from '../eval/agent/route/scenario.mjs';
import { published as verifiedWork } from '../eval/agent/work/report.mjs';
import { audit as commandAudit } from '../eval/agent/work/audit.mjs';
import { within } from '../eval/agent/work/within.mjs';
import { screen } from '../eval/agent/solo/screen.mjs';
import { protocol as pastedProtocol, audit as pastedAudit } from '../eval/agent/pasted/run.mjs';
import { pastedValue } from '../profiles/pasted.mjs';
import { readText, sha256 } from '../eval/run.mjs';

const source = file => new URL('../eval/agent/' + file, import.meta.url);
const usageKeys = ['input', 'output', 'cacheRead', 'cacheWrite', 'extraCost'];

function exact(object, keys) {
  if (!isDeepStrictEqual(Object.keys(object).sort(), [...keys].sort())) throw new Error('Unexpected report fields.');
}

// Check the public, numeric records before emitting the same scorecards the CLI uses.
export async function verifiedResults(records) {
  const replication = records.optimizer?.profile === 'direct';
  const delivery = records.optimizer?.profile === 'json';
  const frozen = await protocol(delivery ? 'json' : replication ? 'replication' : 'original');
  const { plan, schedule } = frozen;
  const routed = records.optimizer?.profile === 'selective';
  const identity = delivery ? { profile: 'json', filter: plan.filterSha256 } :
    (replication ? await direct() : routed ? await selective() : await routine()).identity;
  exact(records, ['planSha256', 'runtimeSha256', 'optimizer', 'agents']);
  if (records.planSha256 !== frozen.planSha256 ||
      records.runtimeSha256 !== sha256(await readText(source('runtime.mjs'))) ||
      !isDeepStrictEqual(records.optimizer, identity)) throw new Error('Benchmark sources changed.');
  const agents = Object.keys(plan.agents);
  exact(records.agents, agents);
  const results = { observed: {}, cold: {} };
  for (const agent of agents) {
    const record = records.agents[agent];
    exact(record, delivery ? ['toolsHash', 'series'] : ['toolsHash', 'activations', 'arms']);
    const expected = routed ? schedule.slice(1).filter(item => select(item.request)).length : schedule.length - 1;
    if (typeof record.toolsHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.toolsHash) ||
        (!delivery && record.activations !== expected)) {
      throw new Error('Missing activation or tool evidence.');
    }
    if (delivery) exact(record.series, ['setup', 'trials']);
    const arms = delivery ? deliveryPair(record.series) : record.arms;
    exact(arms, ['baseline', 'optimized']);
    for (const [arm, series] of Object.entries(arms)) {
      exact(series, ['setup', 'trials']);
      const { setup, trials } = series;
      exact(setup, usageKeys);
      if (!setup.output || setup.input + setup.cacheRead === 0) throw new Error('Missing warmup usage.');
      if (trials.length !== schedule.length - 1) throw new Error('Incomplete trial series.');
      for (const [index, row] of trials.entries()) {
        const { id, repeat } = schedule[index + 1];
        const { workload } = frozen.items.find(item => item.id === id);
        const diagnostic = replication && workload === 'extraction';
        if (diagnostic && (typeof row.fenceOnly !== 'boolean' || (row.fenceOnly && row.success))) {
          throw new Error('Invalid JSON failure diagnostic.');
        }
        const usesRoute = routed && arm === 'optimized';
        if (usesRoute && row.route !== select(schedule[index + 1].request)) throw new Error('Invalid route.');
        exact(row, ['id', 'repeat', 'first', 'success', ...usageKeys,
          ...(workload === 'writing' ? ['checks'] : []), ...(diagnostic ? ['fenceOnly'] : []),
          ...(usesRoute ? ['route'] : [])]);
        if (row.id !== id || row.repeat !== repeat || row.output <= 0 || row.input + row.cacheRead === 0 ||
            row.success !== row.first) {
          throw new Error('Unexpected trial order, usage or retry.');
        }
      }
    }
    results.observed[agent] = compareWorkloads(frozen, arms);
    results.cold[agent] = compareWorkloads(frozen, arms, true);
    if (replication) {
      for (const [arm, series] of Object.entries(record.arms)) {
        const count = series.trials.filter(row => row.fenceOnly).length;
        for (const mode of ['observed', 'cold']) results[mode][agent].extraction[arm].fenceOnly = count;
      }
    }
  }
  return results;
}

export async function verifiedContext() {
  const frozen = await study();
  const records = JSON.parse(await readText(source('context/results.json')));
  const trial = evaluate(frozen, records);
  const calibrated = evaluate(frozen, records, { chargeCalibration: true });
  const { unsafe } = await intentAudit();
  for (const reports of [trial, calibrated]) {
    for (const [agent, groups] of Object.entries(reports)) {
      for (const [key, report] of Object.entries(groups)) {
        if (unsafe.includes(key)) {
          report.meetsTarget = false;
          report.reasons.push('The selector matched unrelated requests in a separate language test.');
        }
        // Windows interrupted the Codex run between slots 11 and 12.
        // Only the affected code trial and total Codex calibration might have
        // unmetered work. The recorded costs are estimates for completed calls.
        if (agent === 'codex' && (key === 'code' || reports === calibrated)) {
          report.meetsTarget = false;
          report.inconclusive = true;
          report.reasons.push('The cost of a possible interrupted Codex call is unknown.');
        }
      }
    }
  }
  return { trial, calibrated };
}

export async function verifiedDelivery() {
  return verifyDelivery(await deliveryProtocol(), JSON.parse(await readText(source('delivery/results.json'))));
}

export async function verifiedMixed() {
  return verifyMixed(await mixedProtocol(), JSON.parse(await readText(source('mixed/results.json'))));
}

export { verifiedCache, verifiedDecision, verifiedAutomatic, verifiedBatch, verifiedRecords, verifiedPrefix,
  verifiedRecheck, verifiedBrief, verifiedSolo, verifiedCommon, verifiedChecks, verifiedWork, verifiedRoute, verifiedConfirm, verifiedDispatch, verifiedRevision, verifiedLean, verifiedRetry, verifiedWorkspace, verifiedSources, verifiedDesk, verifiedChecked, verifiedGuided, verifiedLinked, verifiedSteady, verifiedNative };

export async function browserRevision() {
  const body = (await readText(new URL('../profiles/revision.mjs', import.meta.url)))
    .replace('export function revision', 'function revision').trim();
  return 'const revisionRule = (() => {\n' + body + '\nreturn revision;\n})();\n';
}

export async function browserDispatch() {
  const script = await Promise.all(['dispatch', 'dispatch-role'].map(async id =>
    (await readText(new URL('../profiles/' + id + '.mjs', import.meta.url)))
      .replaceAll('export function ', 'function ').trim()));
  const report = await verifiedDispatch();
  // The only selected extraction is public. Its paired scores are the
  // selected-subset totals, including all three attempts for Claude Code.
  const tasks = JSON.parse(await readText(new URL('../eval/agent/dispatch/exact.json', import.meta.url)));
  const { request, expected } = tasks.find(t => t.id === 'dispatch-extraction-01');
  if (report.audit.selected.extraction !== 1) throw new Error('Expected one selected extraction.');
  return 'const dispatchReport = ' + JSON.stringify(report) + ';\n' +
    'const dispatchTicket = ' + JSON.stringify({ request, expected }) + ';\n' +
    'const dispatchRule = (() => {\n' + script.join('\n') +
    '\nreturn request => {\n  const topic = dispatch(request);\n' +
    '  return dispatchReport.audit.enabled.includes(topic) ? { topic, hint: dispatchHint(topic) } : null;\n};\n})();\n';
}

export async function browserWork() {
  const body = (await readText(new URL('../profiles/work.mjs', import.meta.url)))
    .replaceAll('export function ', 'function ').replaceAll('export const ', 'const ').trim();
  const { commands, untouchedControls } = await commandAudit();
  const { monitors } = await within();
  return 'const workRules = (() => {\n' + body +
    '\nreturn { commandMemory, commandTopic, stallMonitor };\n})();\n' +
    'const workScreens = ' + JSON.stringify({ commands, untouchedControls, monitors }) + ';\n';
}

// The formatter can only change extraction. Share the remaining verified
// cards between all three views instead of shipping two more copies.
export async function prefixScript() {
  const reports = await verifiedPrefix();
  const changes = {};
  for (const view of ['raw', 'combined']) {
    changes[view] = {};
    for (const [mode, agents] of Object.entries(reports[view])) {
      changes[view][mode] = {};
      for (const [agent, group] of Object.entries(agents)) {
        const { extraction, ...other } = group;
        if (!isDeepStrictEqual({ ...other, extraction }, { ...reports.both[mode][agent], extraction })) {
          throw new Error('Unexpected formatter effect.');
        }
        changes[view][mode][agent] = extraction;
      }
    }
  }
  return 'const prefixReport = (() => {\n' +
    '  const both = ' + JSON.stringify(reports.both) + ';\n' +
    '  const variants = ' + JSON.stringify(changes) + ';\n' +
    '  for (const report of Object.values(variants)) {\n' +
    '    for (const [mode, groups] of Object.entries(report)) {\n' +
    '      for (const [agent, extraction] of Object.entries(groups)) groups[agent] = { ...both[mode][agent], extraction };\n' +
    '    }\n  }\n  return { both, ...variants };\n})();\n';
}

// This screen has no model comparison. Only expose counts, never a price
// derived from character length or an invented outcome for the other turns.
export async function lookupScreen() {
  const { items } = await pastedProtocol();
  const intent = await pastedAudit();
  let correct = 0, wrong = 0;
  for (const item of items) {
    const text = pastedValue(item.request);
    if (text !== null) text === item.expected ? correct++ : wrong++;
  }
  return { intent, total: items.length, correct, wrong };
}

export async function browserLookups() {
  const module = async name => (await readText(new URL('../profiles/' + name + '.mjs', import.meta.url)))
    .replaceAll('export function ', 'function ').trim();
  const base = await module('records');
  const revised = (await module('literal')).replace("import { recordValue } from './records.mjs';", '').trim();
  return 'const lookupRules = (() => {\n' + base + '\n' + revised +
    '\nreturn { records: recordValue, guarded: literalValue };\n})();\n';
}

// Inline the exact detector from the pinned study, scoped so its constants
// cannot collide with another demo. The browser already has jsonObject().
export async function browserDetector() {
  const code = await readText(new URL('../profiles/raw-json.mjs', import.meta.url));
  const body = code.replace("import { jsonObject } from './json-object.mjs';", '')
    .replaceAll('export function ', 'function ').trim();
  return 'const detector = (() => {\n' + body + '\nreturn { rawJSON, automaticJSON };\n})();\n';
}

export async function browserRoles() {
  const module = async name => (await readText(new URL('../profiles/' + name + '.mjs', import.meta.url)))
    .replaceAll('export function ', 'function ').trim();
  const core = await module('brief');
  const guard = (await module('standalone')).replace("import { briefTopic } from './brief.mjs';", '').trim();
  const repair = (await module('repair-screen')).replace("import { standaloneTopic } from './standalone.mjs';", '').trim();
  return 'const briefRules = (() => {\n' + core + '\n' + guard + '\n' + repair +
    '\nreturn { briefRole, standaloneTopic, repairScreen };\n})();\n';
}

export async function agentScript() {
  const records = JSON.parse(await readText(source('results.json')));
  const candidate = JSON.parse(await readText(source('selective-results.json')));
  const replication = JSON.parse(await readText(source('replication-results.json')));
  const delivery = JSON.parse(await readText(source('json-results.json')));
  if (records.optimizer.profile !== 'routine' || candidate.optimizer.profile !== 'selective' ||
      replication.optimizer.profile !== 'direct' || delivery.optimizer.profile !== 'json') {
    throw new Error('Unexpected experiment.');
  }
  for (const [agent, r] of Object.entries(records.agents)) {
    if (candidate.agents[agent].toolsHash !== r.toolsHash ||
      !isDeepStrictEqual(candidate.agents[agent].arms.baseline, r.arms.baseline)) throw new Error('Mismatched baseline.');
  }
  return '// Generated by scripts/export-agent-results.mjs\n' +
    jsonObject.toString().replaceAll('\r\n', '\n') + '\n' +
    await browserDetector() +
    await browserLookups() +
    await browserRoles() +
    await browserChecks() +
    await browserWork() +
    await browserDispatch() +
    await browserRevision() +
    'const revisionReport = ' + JSON.stringify(await verifiedRevision()) + ';\n' +
    'const retryReport = ' + JSON.stringify(await verifiedRetry()) + ';\n' +
    'const workspaceReport = ' + JSON.stringify(await verifiedWorkspace()) + ';\n' +
    'const sourcesReport = ' + JSON.stringify(await verifiedSources()) + ';\n' +
    'const deskReport = ' + JSON.stringify(await verifiedDesk()) + ';\n' +
    'const nativeReport = ' + JSON.stringify(await verifiedNative()) + ';\n' +
    // The original replies have the same charges. The view reconstructs
    // their results from recovered counts instead of shipping a second copy.
    'const steadyReport = ' + JSON.stringify(await verifiedSteady(), (k, v) => k === 'raw' ? undefined : v) + ';\n' +
    'const linkedReport = ' + JSON.stringify(await verifiedLinked()) + ';\n' +
    'const guidedReport = ' + JSON.stringify(await verifiedGuided()) + ';\n' +
    'const checkedReport = ' + JSON.stringify(await verifiedChecked()) + ';\n' +
    'const leanReport = ' + JSON.stringify(await verifiedLean()) + ';\n' +
    switchPrice.toString().replaceAll('\r\n', '\n') + '\n' +
    'const confirmReport = ' + JSON.stringify(await verifiedConfirm()) + ';\n' +
    'const routeReport = ' + JSON.stringify(await verifiedRoute()) + ';\n' +
    atReadRate.toString().replaceAll('\r\n', '\n') + '\n' +
    reprice.toString().replaceAll('\r\n', '\n') + '\n' +
    accuracyBudget.toString().replaceAll('\r\n', '\n') + '\n' +
    'const agentReport = ' + JSON.stringify(await verifiedResults(records)) + ';\n' +
    'const selectiveReport = ' + JSON.stringify(await verifiedResults(candidate)) + ';\n' +
    'const directReport = ' + JSON.stringify(await verifiedResults(replication)) + ';\n' +
    'const jsonReport = ' + JSON.stringify(await verifiedResults(delivery)) + ';\n' +
    'const contextReport = ' + JSON.stringify(await verifiedContext()) + ';\n' +
    'const projectReport = ' + JSON.stringify(await verifiedDelivery()) + ';\n' +
    'const mixedReport = ' + JSON.stringify(await verifiedMixed()) + ';\n' +
    'const cacheReport = ' + JSON.stringify(await verifiedCache()) + ';\n' +
    await prefixScript() +
    'const recheckReport = ' + JSON.stringify(await verifiedRecheck()) + ';\n' +
    'const briefReport = ' + JSON.stringify(await verifiedBrief()) + ';\n' +
    'const soloReport = ' + JSON.stringify({ ...await verifiedSolo(), screen: await screen() }) + ';\n' +
    'const commonReport = ' + JSON.stringify({ ...await verifiedCommon(), role: commonRole }) + ';\n' +
    'const checksReport = ' + JSON.stringify(await verifiedChecks()) + ';\n' +
    'const workReport = ' + JSON.stringify(await verifiedWork()) + ';\n' +
    'const decisionReport = ' + JSON.stringify(await verifiedDecision()) + ';\n' +
    'const autoReport = ' + JSON.stringify(await verifiedAutomatic()) + ';\n' +
    'const batchReport = ' + JSON.stringify(await verifiedBatch()) + ';\n' +
    'const recordReport = ' + JSON.stringify(await verifiedRecords()) + ';\n' +
    'const pastedScreen = ' + JSON.stringify(await lookupScreen()) + ';\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const script = await agentScript();
  const dir = new URL('../docs/agents/', import.meta.url);
  await mkdir(dir, { recursive: true });
  await writeFile(new URL('results.js', dir), script);
}
