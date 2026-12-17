import { pathToFileURL } from 'node:url';
import { guidance, select } from './select.mjs';

// No model requests or persistent state. Only allowlisted, static text can leave
// the hook. The agent always receives the user's complete, unmodified request.
export function submit(event) {
  if (event?.hook_event_name !== 'UserPromptSubmit' || typeof event.prompt !== 'string' ||
      event.prompt.length > 16000) return null;
  const additionalContext = guidance(select(event.prompt));
  return additionalContext ? {
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext },
  } : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let input = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) {
      if (input.length + chunk.length > 65536) { input = ''; break; }
      input += chunk;
    }
    if (input) {
      const output = submit(JSON.parse(input));
      if (output) console.log(JSON.stringify(output));
    }
  } catch {
    // Malformed or unsupported hook input should never interrupt the turn.
  }
}
