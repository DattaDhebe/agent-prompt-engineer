// Historical plans keep the exact original hashes. The following three
// revisions add an optional isolated home slot, child-only Git transfer
// restrictions and this compatibility check. The original collectors never
// pass a slot. All other files (including
// tasks, graders and selectors) still require the original byte identity.
const compatible = new Map([
  // local.mjs
  ['b4cd60ab2dbf4ce15070c5680d3edd331739f97356e49290b8a14008e599bcec',
    'c63d6f71291c1750a0ff23b449aecb9e3738180b053776d201031c2a58869b69'],
  // delivery/run.mjs
  ['9deb5d5624346ec946df9b6f2339bc480a5f0b17ac3fcb313f51eb651c1a86ff',
    '86ab274342f1e8dc653828af9ac4fc3014fcbd6e436da44b742e8aab7cf224c6'],
  // mixed/run.mjs
  ['81aaa8aa6bfd169db13f36d246e408dfe23b760f74eb3d2a116f6b6acd96317c',
    '289a28dadcb977243ce321e03657ba9897b636e1db5adb612bdd51702ae1357b'],
]);

export function sameSource(expected, actual) {
  return typeof expected === 'string' && typeof actual === 'string' &&
    (expected === actual || compatible.get(expected) === actual);
}
