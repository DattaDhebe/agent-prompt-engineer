const codexHeader = /^Wall time: \d+(?:\.\d+)? seconds\nOutput:\n/;

// Mirror checked/tools.mjs on the original fixture, including its treatment
// of a trailing newline and the order of multi-file search results.
const lines = text => text.replace(/\r?\n$/, '').split(/\r?\n/);

function expectedOutput(name, args, files, source) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return;
  if (name === 'mcp__repo__read_file') {
    if (!Object.hasOwn(args, 'path') || args.path !== source) return;
    for (const [key, value] of Object.entries(args)) {
      if (key !== 'path' && (!['start', 'end'].includes(key) || !Number.isSafeInteger(value) || value < 1)) return;
    }
    if (!args.start && !args.end) return files[source];
    return lines(files[source]).slice((args.start ?? 1) - 1, args.end).join('\n');
  }
  if (name !== 'mcp__repo__search' || !Object.hasOwn(args, 'query') || Object.keys(args).length !== 1 ||
      typeof args.query !== 'string' || !args.query) return;
  const hits = [];
  let found = false;
  for (const path of Object.keys(files).sort()) {
    for (const [index, line] of lines(files[path]).entries()) {
      if (!line.includes(args.query)) continue;
      if (path === source && line.trim()) found = true;
      hits.push(path + ':' + (index + 1) + ':' + line);
    }
  }
  if (found) return hits.join('\n');
}

// Only structural tool events from the adapted provider body count. Never
// scan ordinary message text, quoted transcripts or arguments for evidence.
function* events(agent, body) {
  if (agent === 'codex' && Array.isArray(body?.input)) {
    for (const part of body.input) {
      if (!part || part.role !== undefined) continue;
      if (part.type === 'function_call') yield { id: part.call_id, call: part };
      if (part.type === 'function_call_output') yield { id: part.call_id, result: part };
    }
  }
  if (agent === 'claude' && Array.isArray(body?.messages)) {
    for (const message of body.messages) {
      if (!Array.isArray(message?.content)) continue;
      for (const part of message.content) {
        if (message.role === 'assistant' && part?.type === 'tool_use') yield { id: part.id, call: part };
        if (message.role === 'user' && part?.type === 'tool_result') yield { id: part.tool_use_id, result: part };
      }
    }
  }
}

export function sawSource(agent, body, item) {
  const source = item?.source ?? item?.file;
  const files = item?.files;
  if (typeof source !== 'string' || !source || !files || typeof files !== 'object' || Array.isArray(files) ||
      !Object.hasOwn(files, source) || Object.values(files).some(value => typeof value !== 'string')) return false;
  const calls = new Map();
  let delivered = false;
  for (const { id, call, result } of events(agent, body)) {
    if (typeof id !== 'string' || !id.trim()) return false;
    if (call) {
      if (calls.has(id)) return false;
      calls.set(id, call);
      continue;
    }
    const prior = calls.get(id);
    if (!prior) return false;
    calls.set(id, null); // A second result or a reused ID would be ambiguous.
    if ((result.is_error !== undefined && result.is_error !== false) ||
        (result.status !== undefined && result.status !== 'completed')) continue;
    let args = prior.input, text = result.content;
    if (agent === 'codex') {
      if (prior.namespace !== undefined || typeof prior.arguments !== 'string') continue;
      try { args = JSON.parse(prior.arguments); } catch { continue; }
      text = result.output;
    } else if (Array.isArray(text)) {
      if (text.length !== 1 || text[0]?.type !== 'text') continue;
      text = text[0].text;
    }
    if (typeof text !== 'string') continue;
    const expected = expectedOutput(prior.name, args, files, source);
    if (!expected?.trim()) continue;
    if (text === expected || (agent === 'codex' && text.replace(codexHeader, '') === expected)) delivered = true;
  }
  return delivered;
}
