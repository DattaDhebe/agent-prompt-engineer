import { execFileSync } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { local } from '../eval/agent/collect.mjs';
import { executable } from '../eval/agent/runtime.mjs';
import { readText, sha256 } from '../eval/run.mjs';
import { select } from './select.mjs';
import { topicOf } from './context.mjs';

export const topics = ['code', 'extraction', 'classification', 'writing'];

const entry = path => lstat(path).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});

// Bind local evidence to the actual checkout, agent and instruction files.
// Requests never cause project changes or load the calibration examples.
export async function project(agent, cwd) {
  if (!['claude', 'codex'].includes(agent)) throw new Error('Choose codex or claude.');
  const root = await realpath(cwd);
  const id = sha256(JSON.stringify([root, agent]));
  return { root, id, directory: join(local, 'projects', id) };
}

export async function projectGuide(agent, root) {
  const regular = async name => {
    const path = join(root, name);
    if (!(await entry(path))?.isFile()) throw new Error('Expected a regular ' + name);
    return readText(path);
  };
  const guide = await regular('AGENTS.md');
  if (!guide.trim() || guide.length > 32768) throw new Error('Expected a nonempty guide up to 32,768 characters.');
  const other = agent === 'codex' ? ['AGENTS.override.md', '.codex/config.toml'] :
    ['CLAUDE.local.md', '.claude/CLAUDE.md', '.claude/rules', '.claude/settings.json'];
  for (const name of other) if (await entry(join(root, name))) throw new Error('Additional configuration at ' + name);
  if (agent === 'claude' && ((await regular('CLAUDE.md')).trim() !== '@AGENTS.md' || /(?:^|\s)@\S/.test(guide))) {
    throw new Error('Expected CLAUDE.md to import only @AGENTS.md and no additional imports.');
  }
  return guide;
}

export async function implementation() {
  const files = ['../local.mjs', 'context.mjs', 'select.mjs', 'verified.mjs', 'ollama.mjs',
    '../eval/agent/context/report.mjs', '../eval/agent/context/intent.mjs', '../test/fixtures/intent.json',
    '../eval/agent/context/run.mjs', '../eval/agent/context/cold.mjs', '../eval/agent/collect.mjs',
    '../eval/agent/report.mjs', '../eval/agent/runtime.mjs', '../eval/agent/code-grade.mjs',
    '../eval/agent/score.mjs', '../calibrate.mjs'];
  const hashes = await Promise.all(files.map(async name => sha256(await readText(new URL(name, import.meta.url)))));
  return sha256(JSON.stringify(hashes));
}

export function allowed(policy, identity, cold) {
  if (!cold || !isDeepStrictEqual(policy?.identity, identity) || !Array.isArray(policy?.topics) ||
      policy.topics.some(t => !topics.includes(t))) return [];
  return policy.topics;
}

export async function identity(id, agent, guide, version, runtime) {
  return { id, agent, guide: sha256(guide), version, runtime, source: await implementation() };
}

// Only trim a recognized project-instruction envelope, never an example,
// quoted guide, or instruction inside data. Require both intent checks to agree.
export function matchesRequest(request) {
  const topic = topicOf(request);
  if (!topic || select(request) !== topic) return false;
  // Skip compound and negated tasks even if only one part was recognized.
  const intro = request.split(/\b(?:input|source|data|text|message|document|passage|ticket|review|code):/i)[0];
  return !/\b(?:also|or|then|plus|next|instead|without|never|don't|not)\b/i.test(intro) &&
    !/(?:[;?!\n.]\s*|\band\s+)(?:\d+\W*|[-*]\s*)?(?:please\s+)?(?:create|generate|compose|write|fix|extract|draft|assign|return a second|list|produce|give me|send|include a (?:reply|message))\b/i.test(intro);
}

export function matchingTurn(policy, { agent, source, request, packet }) {
  const messages = agent === 'codex' ? packet?.input : packet?.messages;
  if (!Array.isArray(messages) || messages.some(m => !m || typeof m.role !== 'string')) return false;
  const text = messages.find(m => m.role === 'user')?.content?.[0]?.text;
  if (typeof text !== 'string' || !source || typeof request !== 'string' ||
      sha256(JSON.stringify(packet.tools ?? [])) !== policy.toolsHash) return false;
  const start = text.indexOf(source);
  if (start < 1) return false;
  const prefix = text.slice(0, start);
  const known = agent === 'codex' ? /^# AGENTS\.md instructions for [^\r\n]+[\r\n]+<INSTRUCTIONS>\s*$/.test(prefix)
    : /^<system-reminder>/.test(prefix) && /(?:AGENTS|CLAUDE)\.md\b/.test(prefix);
  return known && matchesRequest(request);
}

export async function enabledFor(agent, cwd, endpoint = 'http://127.0.0.1:11434') {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(endpoint)) return [];
  try {
    const { root, id, directory } = await project(agent, cwd);
    const policy = JSON.parse(await readText(join(directory, 'enabled.local.json')));
    if (!policy?.topics?.length) return [];
    const guide = await projectGuide(agent, root);
    const version = execFileSync(executable(agent), ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
    return async turn => {
      try {
        if (turn.agent !== agent || turn.source !== guide.trimEnd() || !matchingTurn(policy, turn)) return [];
        const current = await identity(id, agent, guide, version, turn.runtime);
        const state = await fetch(endpoint + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(3000) });
        const cold = state.ok && isDeepStrictEqual((await state.json()).models, []);
        return allowed(policy, current, cold);
      } catch {
        return [];
      }
    };
  } catch {
    // Missing evidence, version drift or an uncertain cache must leave the request alone.
    return [];
  }
}
