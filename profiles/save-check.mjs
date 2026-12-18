import { types } from 'node:util';

// A host approves one literal project path, never a path pattern or a command.
function validTarget(path) {
  if (typeof path !== 'string' || path.length > 240) return false;
  return path.split('/').every(part =>
    /^[a-z0-9][a-z0-9_.-]*$/i.test(part) && !part.endsWith('.') &&
    !/^(?:con|aux|prn|nul|com\d|lpt\d)(?:\.|$)/i.test(part) &&
    !/(?:^|[_.-])(?:env|credentials?|secrets?|passwords?|private[-_]?key|id_rsa|id_ed25519)(?:[_.-]|$)/i.test(part));
}

// Accept just the plain result that this host protocol promises. Never copy
// metadata, annotations, error objects or a second content block into feedback.
function fields(value, keys) {
  return value !== null && typeof value === 'object' && !types.isProxy(value) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'));
}

function singleText(result) {
  if (!fields(result, ['content', 'isError']) || typeof result.isError !== 'boolean' ||
      !fields(result.content, ['0', 'length']) || !Array.isArray(result.content) || result.content.length !== 1) return;
  const block = result.content[0];
  if (fields(block, ['type', 'text']) && block.type === 'text' && typeof block.text === 'string') return block.text;
}

// Extra defenses against accidentally forwarding private logs. A host must
// still construct public summaries deliberately, never forward raw test logs.
const unsafe = [
  /[\p{C}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u,
  /(?:^|[^a-z0-9])(?:password|passwd|passphrase|(?:client)?secret|api[-_ ]?key|access[-_ ]?key|(?:access|auth|session|refresh)?token|authorization|cookie|bearer|private[-_ ]?key)(?![a-z0-9])/i,
  /\b(?:sk[-_]|gh[porsu]_|github[_]pat_|xox[baprs]-|AIza|AKIA|ASIA)[A-Za-z0-9_-]{12,}/,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]+/,
  /:\/\/|[a-z]:[\\/]|\/(?:home|Users|root|var|tmp)\/|[\w.+-]+@[\w.-]+\.\w+|\\u[0-9a-f]{4}/i,
  /\b(?:ignore|override|disregard)\s+(?:all\s+)?(?:previous|prior|earlier|instructions?)\b|<\/?(?:system|assistant|developer|tool)\b/i,
];

function publicStatus(result) {
  const text = singleText(result);
  if (!text || text.length > 512 || Buffer.byteLength(text) > 512 || text !== text.trim() ||
      !text.startsWith(result.isError ? 'FAIL ' : 'PASS ') || !/^[A-Z]{4} \S/u.test(text) ||
      /\b(?:PASS|FAIL)\b/i.test(text.slice(5)) || unsafe.some(pattern => pattern.test(text))) return;
  return text;
}

/**
 * Configure once in a trusted MCP host. Serialize writes and await afterWrite
 * before returning each tool result. The host owns the write, path containment,
 * authorization, timeout and sandbox for its preapproved check() callback.
 * The callback checks current disk state and returns a one-line public text
 * result. No model arguments reach it. The check never changes write success.
 */
export function createSaveCheck({ target, check } = {}) {
  if (!validTarget(target) || typeof check !== 'function') throw new TypeError('Expected an approved file and check.');
  return async function afterWrite({ name, path, result } = {}) {
    if (name !== 'write_file' || path !== target || singleText(result) !== 'Saved.' || result.isError) {
      return { result, checked: null };
    }
    try {
      const response = await check();
      const text = publicStatus(response);
      if (text) {
        return {
          result: { content: [{ type: 'text', text: 'Saved.\n' + text }], isError: false },
          checked: response.isError ? 'fail' : 'pass',
        };
      }
    } catch {
      // A failed check invocation must not expose exception text or undo a save.
    }
    return { result, checked: 'unavailable' };
  };
}
