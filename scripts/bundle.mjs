import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const readSource = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

export function bundle(read = readSource) {
  const replacements = new Map();
  function inline(file, tag, marker) {
    const source = read('docs/' + file);
    if (source.toLowerCase().includes('</' + tag)) {
      throw new Error('Cannot inline a closing ' + tag + ' tag in ' + file);
    }
    replacements.set(marker, '<' + tag + '>' + source + '</' + tag + '>');
    // HTML parsers normalize line endings before verifying CSP hashes.
    const hash = createHash('sha256').update(source.replace(/\r\n?/g, '\n')).digest('base64');
    return "'sha256-" + hash + "'";
  }
  const style = inline('style.css', 'style', '<link rel="stylesheet" href="style.css">');
  const scripts = ['shorten.js', 'workbench.js', 'prompts.js', 'app.js'].map(file =>
    inline(file, 'script', '<script src="' + file + '"></script>'));
  replacements.set("style-src 'self'", 'style-src ' + style);
  replacements.set("script-src 'self'", 'script-src ' + scripts.join(' '));
  replacements.set('</body>', '<!--\n' + read('LICENSE') + '\n-->\n</body>');

  // Replace only markup from the original HTML. Preserve literal dollar signs in JS.
  const markers = /<link rel="stylesheet"[^>]*>|<script src="[^"]+"><\/script>|(?:style|script)-src 'self'|<\/body>/g;
  const html = read('docs/index.html').replace(markers, marker => {
    if (!replacements.has(marker)) throw new Error('Unexpected or repeated marker: ' + marker);
    const content = replacements.get(marker);
    replacements.delete(marker);
    return content;
  });
  if (replacements.size) throw new Error('Missing HTML marker: ' + replacements.keys().next().value);
  return html;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const usage = 'Usage: node scripts/bundle.mjs <output.html>';
  const [output, ...extra] = process.argv.slice(2);
  if (output === '--help' || output === '-h') console.log(usage);
  else if (!output || extra.length || !/\.html$/i.test(output)) {
    console.error(usage);
    process.exitCode = 1;
  } else {
    try {
      writeFileSync(output, bundle(), { flag: 'wx' });
      console.log('Created', output);
    } catch (error) {
      console.error(error.code === 'EEXIST' ? 'Choose a new filename. File already exists: ' + output : error.message);
      process.exitCode = 1;
    }
  }
}
