// Only call after the authoritative meter rejects a provider response.
// No header, provider text, path, argument, partial counter or model output
// leaves this function. A category is never a replacement for a charge.
export const categories = Object.freeze([
  'tool-json', 'provider-error', 'invalid-stream', 'no-final', 'invalid-usage',
]);

export function classifyFailure(bytes) {
  let final = false;
  try {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    for (const frame of raw.split(/\r?\n\r?\n/)) {
      const lines = frame.split(/\r?\n/);
      const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
      if (!data) {
        if (lines.some(line => line && !line.startsWith(':'))) return 'invalid-stream';
        continue;
      }
      if (data === '[DONE]') continue;
      const event = JSON.parse(data);
      if (!event || typeof event.type !== 'string') return 'invalid-stream';
      const error = event.error ?? event.response?.error;
      if (error || event.type === 'error' || event.type === 'response.failed') {
        const summary = typeof error === 'string' ? error : error?.message;
        return typeof summary === 'string' && /tool/i.test(summary) && /arguments/i.test(summary) &&
          /json/i.test(summary) ? 'tool-json' : 'provider-error';
      }
      if (['response.completed', 'response.incomplete'].includes(event.type) ||
          event.type === 'message_delta' && event.delta?.stop_reason) final = true;
    }
    return final ? 'invalid-usage' : 'no-final';
  } catch {
    return 'invalid-stream';
  }
}
