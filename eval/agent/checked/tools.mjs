// The original workspace server is frozen. This variant returns an optional
// public check with a successful save, without changing available tools.
// Only the harness supplies paths and public checks. This is not a sandbox
// for hostile code or a general filesystem server.
import {
  closeSync, constants, fstatSync, ftruncateSync, lstatSync, openSync, readFileSync,
  realpathSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { gradeCode } from '../code-grade.mjs';
import { createSaveCheck } from '../../../profiles/save-check.mjs';

const root = realpathSync(process.cwd());
const pathField = { type: 'string', description: 'Exact project-relative path from list_files.' };
const line = { type: 'integer', minimum: 1 };
const tool = (name, description, properties = {}, required = []) => ({
  name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false },
});
const tools = [
  tool('list_files', 'List the project files.'),
  tool('search', 'Find a literal, case-sensitive string across files, with file names and line numbers.',
    { query: { type: 'string', minLength: 1 } }, ['query']),
  tool('read_file', 'Read a file or an inclusive range of lines numbered from 1.',
    { path: pathField, start: line, end: line }, ['path']),
  tool('write_file', 'Replace the editable JavaScript file with one complete function solve. No Markdown.',
    { path: pathField, content: { type: 'string', minLength: 1 } }, ['path', 'content']),
  tool('check', 'Run the public tests on the current function in the editable file.'),
];

function outside(path) {
  if (!isAbsolute(path)) throw new Error();
  const target = join(realpathSync(dirname(path)), basename(path));
  const fromRoot = relative(root, target);
  if (!isAbsolute(fromRoot) && !fromRoot.startsWith('..' + sep)) throw new Error();
  return target;
}

// Open without truncating. Compare the regular file before and after opening
// so a link or substituted file cannot be overwritten as a side effect.
function regular(path, flags) {
  const before = lstatSync(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n) throw new Error();
  const fd = openSync(path, flags);
  const after = fstatSync(fd, { bigint: true });
  if (after.isFile() && after.nlink === 1n && after.ino === before.ino && after.dev === before.dev) return fd;
  closeSync(fd);
  throw new Error();
}

function fixture(name, content) {
  let path = root;
  const parts = name.split('/');
  for (const part of parts.slice(0, -1)) {
    path = join(path, part);
    if (!lstatSync(path).isDirectory()) throw new Error();
  }
  const fd = regular(join(path, parts.at(-1)), content === undefined ? 'r' : 'r+');
  try {
    if (fstatSync(fd).size > 65536) throw new Error();
    if (content === undefined) return readFileSync(fd, 'utf8');
    ftruncateSync(fd);
    writeFileSync(fd, content, 'utf8');
  } finally {
    closeSync(fd);
  }
}

function configure() {
  const config = outside(process.env.APE_WORKSPACE_CONFIG);
  const fd = regular(config, 'r');
  let settings;
  try { settings = JSON.parse(readFileSync(fd, 'utf8')); } finally { closeSync(fd); }
  const { files, file, publicTests, log, feedback } = settings;
  if (typeof feedback !== 'boolean') throw new Error();
  if (!Array.isArray(files) || !files.length || files.length > 128 ||
      new Set(files.map(f => f.toLowerCase())).size !== files.length) throw new Error();
  for (const name of files) {
    if (name.split('/').some(part => !/^[a-z0-9_-][a-z0-9_.-]*$/i.test(part) || part.endsWith('.') ||
        /^(con|aux|prn|nul|lpt\d|com\d)(\.|$)/i.test(part)) ||
        /^(agents|claude|gemini)\.md$/i.test(basename(name))) throw new Error();
    fixture(name);
  }
  if (file === undefined ? publicTests !== undefined :
    !files.includes(file) || !/\.m?js$/.test(file) || !Array.isArray(publicTests) ||
    ![1, 2].includes(publicTests.length) || publicTests.some(t => !Object.hasOwn(t, 'input') ||
      !Object.hasOwn(t, 'expected'))) throw new Error();
  const path = outside(log);
  if (path.toLowerCase() === config.toLowerCase()) throw new Error();
  let ledger;
  try { ledger = openSync(path, 'ax', 0o600); } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    ledger = regular(path, constants.O_APPEND | constants.O_WRONLY);
  }
  return { files: files.sort(), file, publicTests, ledger, feedback };
}

const result = (text, ok = true) => ({ text, ok });
const fail = text => result(text, false);
const lines = text => text.replace(/\r?\n$/, '').split(/\r?\n/);

async function execute({ files, file, publicTests }, definition, args) {
  const { properties, required } = definition.inputSchema;
  if (!args || typeof args !== 'object' || Array.isArray(args) ||
      required.some(k => !Object.hasOwn(args, k)) || Object.entries(args).some(([k, v]) =>
        !Object.hasOwn(properties, k) || (properties[k].type === 'integer'
          ? !Number.isSafeInteger(v) || v < 1 : typeof v !== 'string' || !v))) {
    return fail('Invalid tool arguments.');
  }
  if (args.path !== undefined && !files.includes(args.path)) return fail('Unknown project file.');
  switch (definition.name) {
    case 'list_files': return result(files.join('\n'));
    case 'search': {
      const hits = [];
      for (const name of files) {
        for (const [i, line] of lines(fixture(name)).entries()) {
          if (line.includes(args.query)) hits.push(name + ':' + (i + 1) + ':' + line);
        }
      }
      // Empty searches are valid MCP calls but reveal no project content.
      return hits.length ? result(hits.join('\n')) : { ...result('No matches.'), empty: true };
    }
    case 'read_file': {
      const text = fixture(args.path);
      if (!args.start && !args.end) return result(text);
      const start = args.start ?? 1;
      const rows = lines(text);
      if (start > rows.length || args.end < start) return fail('Invalid line range.');
      return result(rows.slice(start - 1, args.end).join('\n'));
    }
    case 'write_file': {
      if (args.path !== file) return fail('This file is read-only.');
      if (args.content.length > 16384 || !/^\s*function\s+solve\s*\([\s\S]*\}\s*;?\s*$/.test(args.content)) {
        return fail('Supply one complete function solve without Markdown.');
      }
      fixture(file, args.content);
      return result('Saved.');
    }
    case 'check': {
      if (!file) return fail('No editable file or public tests in this project.');
      const source = fixture(file);
      for (const [i, example] of publicTests.entries()) {
        if (!await gradeCode(source, [example])) {
          return fail('FAIL public test ' + (i + 1) + ' ' + JSON.stringify(example));
        }
      }
      return result('PASS ' + publicTests.length + ' public tests.');
    }
  }
}

const response = ({ text, ok }) => ({ content: [{ type: 'text', text }], isError: !ok });

async function call(settings, params) {
  const definition = tools.find(t => t.name === params?.name);
  let answer;
  try {
    answer = definition ? await execute(settings, definition, params.arguments === undefined ? {} : params.arguments)
      : fail('Unknown tool.');
  } catch {
    answer = fail('Project file unavailable.');
  }
  const tool = definition?.name ?? 'invalid';
  let output = response(answer);
  const entry = { tool, ok: answer.ok && !answer.empty };
  if (tool === 'write_file' && answer.ok && settings.afterWrite) {
    const feedback = await settings.afterWrite({ name: tool, path: params.arguments.path, result: output });
    output = feedback.result;
    entry.checked = feedback.checked ?? 'unavailable';
  }
  entry.bytes = Buffer.byteLength(output.content[0].text);
  writeFileSync(settings.ledger, JSON.stringify(entry) + '\n');
  return output;
}

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...result }) + '\n');
}

async function serve(settings) {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let initialized = false;
  try {
    if (settings.feedback && settings.file) {
      // Reuse the manual check on the saved file. Only call() records a model action.
      const check = tools.find(t => t.name === 'check');
      settings.afterWrite = createSaveCheck({
        target: settings.file,
        check: async () => response(await execute(settings, check, {})),
      });
    }
    for await (const line of input) {
      let message;
      try { message = JSON.parse(line); } catch {
        reply(null, { error: { code: -32700, message: 'Parse error' } });
        continue;
      }
      const { jsonrpc, id, method, params } = message ?? {};
      if (jsonrpc !== '2.0' || typeof method !== 'string' ||
          (id !== undefined && typeof id !== 'string' && !Number.isSafeInteger(id))) {
        reply(null, { error: { code: -32600, message: 'Invalid request' } });
        continue;
      }
      if (id === undefined) continue;
      if (method === 'initialize' && !initialized) {
        const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
        const version = params?.protocolVersion;
        initialized = true;
        reply(id, { result: { protocolVersion: versions.includes(version) ? version : versions[0],
          capabilities: { tools: {} }, serverInfo: { name: 'ape-workspace', version: '1.0.0' } } });
      } else if (method === 'ping') reply(id, { result: {} });
      else if (!initialized) reply(id, { error: { code: -32600, message: 'Initialize first' } });
      else if (method === 'tools/list') reply(id, { result: { tools } });
      else if (method === 'tools/call') reply(id, { result: await call(settings, params) });
      else reply(id, { error: { code: -32601, message: 'Method not found' } });
    }
  } finally {
    closeSync(settings.ledger);
  }
}

try { await serve(configure()); } catch {
  console.error('Workspace tool server stopped.');
  process.exitCode = 1;
}
