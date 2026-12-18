// One local provider response per meter. A measured charge does not imply
// successful delivery, successful tool execution or a passing answer.
const limit = 2 ** 20;
function requireValid(condition) {
  if (!condition) throw new Error('Missing or inconsistent provider usage.');
}

// Aliases describe the same tokens. Never add them together or silently
// prefer one over a conflicting counter.
function count(...values) {
  const present = values.filter(v => v !== undefined);
  requireValid(present.every(n => Number.isSafeInteger(n) && n >= 0 && n === present[0]));
  return present[0];
}

function counters(u) {
  requireValid(u && typeof u === 'object' && !Array.isArray(u));
  return {
    input: count(u.input_tokens), output: count(u.output_tokens),
    cacheRead: count(u.input_tokens_details?.cached_tokens, u.cached_input_tokens, u.cache_read_input_tokens),
    cacheWrite: count(u.cache_creation_input_tokens, u.cache_write_input_tokens),
    total: count(u.total_tokens),
  };
}

function charge(agent, { input, output, cacheRead, cacheWrite = 0, total }) {
  // Responses includes cache hits in input. Messages reports fresh input
  // separately and Ollama can omit optional cache counters on a cold start.
  if (agent === 'codex') {
    requireValid(input > 0 && cacheRead <= input);
    input -= cacheRead;
  } else cacheRead ??= 0;
  const sum = input + cacheRead + cacheWrite + output;
  requireValid(Number.isSafeInteger(sum) && output > 0 && sum > output);
  if (total !== undefined) requireValid(total === (agent === 'codex' ? sum - cacheWrite : sum));
  return { input, output, cacheRead, cacheWrite, extraCost: 0 };
}

function responses() {
  let id;
  return (event, json) => {
    const r = json ? event : event.response;
    const type = json ? 'response.' + r.status : event.type;
    requireValid(type.startsWith('response.') && (json || !event.error && event.usage == null));
    if (r?.id !== undefined) {
      id ??= r.id;
      requireValid(typeof id === 'string' && id && r.id === id);
    }
    if (type === 'response.completed' || type === 'response.incomplete') {
      // A length-limited response can still have an authoritative final bill.
      requireValid(!r.error && (r.status === undefined || type === 'response.' + r.status) &&
        (r.object === undefined || r.object === 'response'));
      return charge('codex', counters(r.usage));
    }
    requireValid(!json && !r?.error && r?.usage == null &&
      !['response.failed', 'response.cancelled', 'response.error'].includes(type) &&
      (r?.status === undefined || ['queued', 'in_progress'].includes(r.status)));
  };
}

function messages(ollama) {
  let snapshot;
  return (event, json) => {
    requireValid(!event.error);
    if (json) {
      requireValid(event.type === 'message' && event.stop_reason);
      return charge('claude', counters(event.usage));
    }
    if (event.type === 'message_start') {
      requireValid(!snapshot && !event.message?.error && event.usage == null);
      snapshot = counters(event.message.usage);
      // Ollama 0.40.22 can emit a provisional input estimate before the
      // tokenizer has split out cache hits. Its final full counters are
      // independently reconciled with the native client's accumulated usage.
      if (ollama && snapshot.output === 0 && snapshot.cacheRead === undefined &&
          snapshot.cacheWrite === undefined && snapshot.total === undefined) {
        snapshot = { provisional: true, output: 0 };
      }
    } else if (event.type === 'message_delta') {
      requireValid(snapshot);
      const next = counters(event.usage);
      if (snapshot.provisional) requireValid(next.input !== undefined && next.cacheRead !== undefined);
      // Output deltas are cumulative. Some local streams start with zero
      // input placeholders and provide their first real counts at the end.
      requireValid(next.output >= (snapshot.output ?? 0));
      const deferred = !snapshot.input && !snapshot.cacheRead && !snapshot.cacheWrite;
      for (const k of ['input', 'cacheRead', 'cacheWrite']) {
        if (next[k] === undefined) next[k] = snapshot[k];
        else if (!deferred) count(snapshot[k], next[k]);
      }
      snapshot = next;
      // A fully framed terminal delta is metered even if the client exits
      // before message_stop. Never use a provisional snapshot at EOF.
      if (event.delta?.stop_reason) return charge('claude', snapshot);
    } else {
      requireValid(snapshot && event.usage == null &&
        ['content_block_start', 'content_block_delta', 'content_block_stop'].includes(event.type));
    }
  };
}

export function meter(agent, { ollama = false } = {}) {
  requireValid(agent === 'codex' || agent === 'claude');
  const accept = agent === 'codex' ? responses() : messages(ollama);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '', json, result, stopped = false, done = false, valid = true, closed = false;

  function frame(text) {
    requireValid(text.length <= limit);
    let name;
    const lines = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line || line.startsWith(':') || /^(id|retry):/.test(line)) continue;
      if (line.startsWith('event:') && !name) name = line.slice(6).trim();
      else if (line.startsWith('data:')) lines.push(line.slice(5).trimStart());
      else requireValid(false);
    }
    if (!name && !lines.length) return;
    requireValid(!done);
    const data = lines.join('\n');
    if (!name && data === '[DONE]' && result) {
      done = true;
      return;
    }
    const event = JSON.parse(data);
    requireValid(typeof event.type === 'string' && (!name || name === event.type));
    if (agent === 'claude' && event.type === 'ping' && !event.error && event.usage == null) return;
    if (agent === 'claude' && event.type === 'message_stop') {
      requireValid(result && !stopped && !event.error && event.usage == null);
      stopped = true;
      return;
    }
    requireValid(!result);
    result = accept(event, false);
  }

  return {
    push(chunk) {
      requireValid(!closed);
      if (!valid) return;
      try {
        const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        pending += decoder.decode(bytes, { stream: true });
        if (json === undefined && pending.trimStart()) json = pending.trimStart()[0] === '{';
        if (json === false) {
          const events = pending.split(/\r?\n\r?\n/);
          pending = events.pop();
          for (const text of events) frame(text);
        }
        requireValid(pending.length <= limit);
      } catch {
        // Keep draining the provider and never log raw model/parser data.
        pending = '';
        valid = false;
      }
    },
    finish() {
      requireValid(!closed);
      closed = true;
      try {
        pending += decoder.decode();
        if (json) result = accept(JSON.parse(pending), true);
        else requireValid(!pending.trim());
      } catch {
        valid = false;
      } finally {
        pending = '';
      }
      requireValid(valid && result);
      return result;
    },
  };
}
