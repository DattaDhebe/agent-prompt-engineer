import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, parse, resolve, sep } from 'node:path';
import { types } from 'node:util';

const limit = 1536;
const pathPattern = /^(?:[a-z0-9][a-z0-9_-]*\/){0,3}[a-z0-9][a-z0-9_-]*\.(?:md|txt|text|csv|json|js|mjs)$/;
const device = /(?:^|\/)(?:con|aux|prn|nul|com\d|lpt\d)(?:\/|\.)/;
const privatePath = /(?:^|[-_/])(?:env|environment|settings?|config|configuration|credentials?|secrets?|passwords?|passwd|passphrases?|tokens?|api[-_]?keys?|access[-_]?keys?|private[-_]?keys?|id[-_]?(?:rsa|dsa|ecdsa|ed25519)|oauth|auth|ssh|netrc|keychain|keystore)(?:[-_/.]|$)/;

// Validate the entire owner-supplied inventory before attempting any lookup.
// A single invalid entry or duplicate disables the whole selection.
function inventory(approved) {
  if (types.isProxy(approved) || !Array.isArray(approved) || !approved.length || approved.length > 64) return null;
  const names = new Set();
  for (let i = 0; i < approved.length; i++) {
    const path = Object.getOwnPropertyDescriptor(approved, i)?.value;
    if (typeof path !== 'string' || path.length > 110 || !pathPattern.test(path) ||
        device.test(path) || privatePath.test(path) || names.has(path)) return null;
    names.add(path);
  }
  return names;
}

export function validInventory(approved) {
  return inventory(approved) !== null;
}

// Extra checks for obvious credentials. Approval must still come from someone
// who knows the files are safe to include in the chosen model's input.
const privateText = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/i,
  /(?:^|[^a-z0-9])(?:api[-_ ]?key|access[-_ ]?key|(?:access|refresh|auth|api|session)?token|password|passwd|passphrase|(?:client)?secret|authorization)["']?\s*[:=]/i,
  /\b(?:bearer\s+\S{6,}|[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@)/i,
  /\b(?:sk[-_]|gh[porsu]_|github[_]pat_|xox[baprs]-|AIza|AKIA|ASIA)[A-Za-z0-9_-]{12,}/,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]+/,
];
const invisible = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029]/u;

function unchanged(before, after) {
  return after.isFile() && after.nlink === 1n && before.dev === after.dev &&
    before.ino === after.ino && before.size === after.size &&
    before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs;
}

// Only for trusted local projects with no concurrent writers. Follow the
// named path, never enumerate the project. Reject links and changing files.
export async function readApproved(root, path, approved) {
  try {
    if (!inventory(approved)?.has(path) || typeof root !== 'string' || !isAbsolute(root) ||
        (sep === '\\' && !/^[a-z]:[\\/]/i.test(root)) || root.split(/[\\/]/).includes('..')) return null;
    const base = resolve(root);
    if (base === parse(base).root || !(await lstat(base)).isDirectory() || await realpath(base) !== base) return null;
    const pieces = path.split('/');
    const leaf = pieces.pop();
    let parent = base;
    for (const part of pieces) {
      parent = join(parent, part);
      if (!(await lstat(parent)).isDirectory()) return null;
    }
    const file = join(parent, leaf);
    const before = await lstat(file, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n || before.size < 1n || before.size > limit ||
        await realpath(file) !== file) return null;
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      if (!unchanged(before, await handle.stat({ bigint: true }))) return null;
      const buffer = Buffer.alloc(limit + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (BigInt(bytesRead) !== before.size || !unchanged(before, await handle.stat({ bigint: true })) ||
          !unchanged(before, await lstat(file, { bigint: true })) || await realpath(file) !== file) return null;
      // Expose any BOM to the invisible-character check instead of stripping it.
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, bytesRead));
      if (!text.trim() || invisible.test(text) || privateText.some(pattern => pattern.test(text))) return null;
      return text;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}
