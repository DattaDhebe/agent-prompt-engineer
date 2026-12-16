import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundle } from '../scripts/bundle.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const files = ['shorten.js', 'workbench.js', 'prompts.js', 'app.js'];

test('inline scripts preserve replacement tokens and CSP normalizes Windows newlines', () => {
  const js = "const tokens = \"$$ $& $1 $` $' <script src=\\\"app.js\\\">\";\r\n";
  const render = text => bundle(file => file === 'docs/app.js' ? text : read(file));
  const html = render(js);
  assert.ok(html.includes('<script>' + js + '</script>'));
  const hash = createHash('sha256').update(js.replace('\r\n', '\n')).digest('base64');
  assert.ok(html.includes("'sha256-" + hash + "'"));
  assert.throws(() => render('const end = "</SCRIPT>";'), /Cannot inline/);
});

test('offline page embeds the exact local sources in order and preserves the UI and license', () => {
  const html = bundle();
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.deepEqual(scripts, files.map(file => read('docs/' + file)));
  assert.equal(html.match(/<style>([\s\S]*?)<\/style>/)?.[1], read('docs/style.css'));
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=|<link\b[^>]*rel="stylesheet"|@import\s/i);
  assert.ok(html.includes('<!--\n' + read('LICENSE') + '\n-->'));
  const view = text => text.match(/<body>[\s\S]*?<\/main>/)[0];
  assert.equal(view(html), view(read('docs/index.html')));
});

test('CSP permits exactly the inline code and preserves other restrictions', () => {
  const html = bundle().replace(/\r\n?/g, '\n');
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const directives = policy.split('; ');
  for (const tag of ['style', 'script']) {
    const blocks = html.matchAll(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>', 'g'));
    const hashes = [...blocks].map(([, code]) =>
      "'sha256-" + createHash('sha256').update(code, 'utf8').digest('base64') + "'");
    assert.equal(hashes.length, tag === 'style' ? 1 : files.length);
    assert.deepEqual(directives.filter(d => d.startsWith(tag + '-src ')), [tag + '-src ' + hashes.join(' ')]);
  }
  assert.deepEqual(directives.filter(d => !/^(script|style)-src /.test(d)),
    ["default-src 'none'", 'img-src data:', "base-uri 'none'", "form-action 'none'"]);
});
