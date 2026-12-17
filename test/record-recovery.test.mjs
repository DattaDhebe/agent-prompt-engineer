import assert from 'node:assert/strict';
import test from 'node:test';
import { readText } from '../eval/run.mjs';

test('recovery changes the server startup deadline alone and retains the entire trial loop', async () => {
  const read = file => readText(new URL('../eval/agent/' + file, import.meta.url));
  const recover = await read('records/recover.mjs');
  const cold = await read('context/cold.mjs');
  const mixed = await read('mixed/run.mjs');
  const part = (source, start, end) => source.slice(source.indexOf(start), end ? source.indexOf(end) : undefined).trim();
  const expected = part(cold, 'async function privateAddress', 'export async function waitForCold')
    .replace('+ 30_000;', '+ 120_000;');
  assert.equal(part(recover, 'async function privateAddress', 'export async function withLocalServer'), expected);
  assert.equal(part(recover, 'export async function withLocalServer', 'export async function collect'),
    part(cold, 'export async function withLocalServer'));
  const trial = part(mixed, 'export async function collect', 'async function main()');
  assert.equal(part(recover, 'export async function collect', 'async function main()'),
    trial.replace('destination = file(agent)', 'destination'));
  assert.ok(recover.includes("import { waitForCold } from '../context/cold.mjs'"));
  assert.ok(recover.includes("import { check } from '../mixed/run.mjs'"));
});
