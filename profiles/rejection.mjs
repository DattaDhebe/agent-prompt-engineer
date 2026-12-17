import { createHash } from 'node:crypto';

// One task per observer. Only call again after an explicit rejection.
// Fingerprint the delivered text exactly, including whitespace and case.
// No prompts, answers or digests leave this observer.
export function rejectionMonitor() {
  let last, warned = false;
  return text => {
    if (warned) return false;
    if (typeof text !== 'string' || !text.trim()) {
      last = undefined;
      return false;
    }
    const current = createHash('sha256').update(text, 'utf16le').digest('hex');
    warned = last === current;
    last = current;
    return warned;
  };
}

export const repeatNote = 'This repeats the answer you just rejected. Check the missing requirement before retrying. ' +
  'Use /fail to finish this task or /retry to try again.';
