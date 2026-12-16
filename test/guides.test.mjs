import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { guideFiles } from '../scripts/export-guides.mjs';
import { reviewedPrompts } from '../scripts/export-prompts.mjs';

const docs = new URL('../docs/', import.meta.url);
const read = name => readFileSync(new URL(name, docs), 'utf8').replaceAll('\r\n', '\n');
const base = 'https://dattadhebe.github.io/agent-prompt-engineer/';
const decode = text => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
  .replaceAll('&#39;', "'").replaceAll('&amp;', '&');

test('static guides and sitemap match the generator, sources, navigation and preview dimensions', () => {
  const files = guideFiles();
  const index = read('index.html');
  const readme = read('../README.md');
  const sitemap = read('sitemap.xml');
  const tasks = reviewedPrompts();
  assert.equal(files.size, tasks.length + 1);
  assert.ok(sitemap.includes('<loc>' + base + '</loc>'));
  const seen = new Set();
  for (const [name, expected] of files) {
    const html = read(name);
    assert.equal(html, expected, 'Regenerate ' + name + ' with node scripts/export-guides.mjs');
    if (name === 'sitemap.xml') continue;
    const url = base + name.replace(/index\.html$/, '');
    assert.ok(html.includes('<link rel="canonical" href="' + url + '">'));
    assert.ok(html.includes('property="og:image" content="' + url + 'preview.png"'));
    assert.ok(index.includes('href="' + url + '"') && readme.includes('](' + url + ')'));
    assert.ok(sitemap.includes('<loc>' + url + '</loc>'));
    const image = readFileSync(new URL(name.replace('index.html', 'preview.png'), docs));
    assert.equal(image.subarray(1, 4).toString(), 'PNG');
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
    const prompt = decode(html.match(/<pre id="system">([\s\S]*?)<\/pre>/)[1]);
    const task = tasks.find(entry => entry.prompt === prompt);
    assert.ok(task && !seen.has(task.id));
    seen.add(task.id);
    const samples = [...html.matchAll(/<pre id="sample(\d+)">([\s\S]*?)<\/pre>/g)];
    assert.equal(new Set(samples.map(m => m[2])).size, 3);
    for (const [, n, input] of samples) {
      const row = task.cases.find(item => item.input === decode(input));
      assert.ok(row);
      assert.ok(html.includes('id="answer' + n + '" rows="1" data-expected="' + row.expected + '"'));
    }
    assert.doesNotMatch(html, /<form[^>]+action=|<textarea[^>]+name=|<script[^>]+src="https?:/);
  }
  assert.equal(seen.size, tasks.length);
});
