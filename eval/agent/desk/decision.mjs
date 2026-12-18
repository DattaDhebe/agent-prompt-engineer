const reason = 'Claude Code baseline repeat 1 uses a replacement block. One original charge is unknown and excluded from the published estimates.';

// The replacement has measured costs, but cannot recover the original bill.
// Keep both price views descriptive for every comparison using that block.
export function interrupted(report) {
  const copy = structuredClone(report);
  copy.interrupted = { agent: 'claude', arm: 'baseline', repeat: 1 };
  copy.qualifies.claude = false;
  for (const band of Object.values(copy.results)) {
    for (const group of Object.values(band.claude)) {
      const replaced = group.byRepeat.filter(row => row.repeat === copy.interrupted.repeat);
      if (replaced.length !== 1) throw new Error('Expected exactly one replacement repeat.');
      for (const row of [group, ...replaced]) {
        row.meetsTarget = false;
        row.inconclusive = true;
        if (!row.reasons.includes(reason)) row.reasons.push(reason);
      }
    }
  }
  return copy;
}
