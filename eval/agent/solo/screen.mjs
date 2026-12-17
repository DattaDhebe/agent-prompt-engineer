import { pathToFileURL } from 'node:url';
import { readText, sha256 } from '../../run.mjs';
import { standaloneTopic } from '../../../profiles/standalone.mjs';
import { repairScreen } from '../../../profiles/repair-screen.mjs';

const source = path => readText(new URL('../../../' + path, import.meta.url));

// Set before opening the new panel. Advance to a model test only with at
// least half of the eligible cases selected and zero mistakes on other cases.
export async function screen() {
  if (sha256(await source('profiles/repair-screen.mjs')) !==
      '92732cfd4b8ac02fbc2385aa7700cd82328c83f703892f65a62f95bcba016ea4') throw new Error('Changed screen.');
  const cases = JSON.parse(await source('test/fixtures/repair-screen.json'));
  if (cases.length !== 48 || new Set(cases.map(t => t.request)).size !== 48 ||
      cases.some(t => typeof t.eligible !== 'boolean' || !t.request?.trim()) ||
      cases.filter(t => t.eligible).length !== 16) throw new Error('Invalid independent cases.');
  const stats = pick => {
    const selected = cases.filter(t => pick(t.request) === 'code');
    const hits = selected.filter(t => t.eligible).length;
    return { hits, falseSelections: selected.length - hits };
  };
  const original = stats(standaloneTopic);
  const candidate = stats(repairScreen);
  return { eligible: 16, other: 32, original, candidate,
    advance: candidate.hits >= 8 && candidate.falseSelections === 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await screen());
