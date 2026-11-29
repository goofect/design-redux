// A module's functions, classes and constants, read one at a time: an MCP server
// on stdin and stdout (.mcp.json), so an agent reads a file's outline, then the
// one symbol it needs, never the whole file to find it.
//
//   outline      { file }        each top-level symbol and class member, with its lines
//   read_symbol  { name, file? } one symbol's text with line numbers; a member as Class.name;
//                                without a file, the one module that defines it
//   modules      { dir }         each module under dir (default src) with its header's title line
//
// Files are the repository's .js and .mjs, parsed with acorn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as acorn from 'acorn';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parse(file) {
  const abs = path.resolve(root, file);
  if (path.relative(root, abs).startsWith('..')) throw new Error(`${file} is outside the repository`);
  if (!/\.m?js$/.test(abs)) throw new Error(`${file}: only .js and .mjs files have symbols here`);
  return parseText(fs.readFileSync(abs, 'utf8'));
}

function parseText(text) {
  const comments = [];
  const opts = { ecmaVersion: 'latest', locations: true, allowHashBang: true, onComment: comments };
  let ast;
  try {
    ast = acorn.parse(text, { ...opts, sourceType: 'module' });
  } catch (err) {
    comments.length = 0;
    ast = acorn.parse(text, { ...opts, sourceType: 'script' });
  }
  return { text, lines: text.split('\n'), ast, comments };
}

const isFn = (n) => n && /^(Arrow)?Function(Expression|Declaration)$/.test(n.type);
const params = (text, fn) => (fn && fn.params.length ? text.slice(fn.params[0].start, fn.params.at(-1).end) : '');
const key = (k) => (k.type === 'Identifier' || k.type === 'PrivateIdentifier' ? (k.type === 'PrivateIdentifier' ? '#' : '') + k.name : k.type === 'Literal' ? String(k.value) : '[computed]');

/** Every top-level symbol, and each member of a top-level class: { name, label, node }. */
function symbols({ text, ast }) {
  const out = [];
  for (const stmt of ast.body) {
    const exported = /^Export(Named|Default)Declaration$/.test(stmt.type);
    const decl = exported ? stmt.declaration : stmt;
    const pre = exported ? (stmt.type === 'ExportDefaultDeclaration' ? 'export default ' : 'export ') : '';
    if (!decl) continue;
    if (decl.type === 'FunctionDeclaration' || (isFn(decl) && exported)) {
      const name = decl.id ? decl.id.name : 'default';
      out.push({ name, label: `${pre}${decl.async ? 'async ' : ''}function ${name}(${params(text, decl)})`, node: stmt });
    } else if (decl.type === 'ClassDeclaration' || decl.type === 'ClassExpression') {
      const name = decl.id ? decl.id.name : 'default';
      const base = decl.superClass ? ` extends ${text.slice(decl.superClass.start, decl.superClass.end)}` : '';
      out.push({ name, label: `${pre}class ${name}${base}`, node: stmt });
      for (const m of decl.body.body) {
        if (m.type !== 'MethodDefinition' && m.type !== 'PropertyDefinition') continue;
        const k = key(m.key);
        const fn = m.type === 'MethodDefinition' ? m.value : isFn(m.value) ? m.value : null;
        const kind = m.kind === 'get' || m.kind === 'set' ? `${m.kind} ` : '';
        const label = `  ${m.static ? 'static ' : ''}${fn && fn.async ? 'async ' : ''}${kind}${k}${fn ? `(${params(text, fn)})` : ''}`;
        out.push({ name: `${name}.${k}`, label, node: m });
      }
    } else if (decl.type === 'VariableDeclaration') {
      for (const d of decl.declarations) {
        if (d.id.type !== 'Identifier') continue;
        const fn = isFn(d.init) ? d.init : null;
        const label = `${pre}${decl.kind} ${d.id.name}${fn ? ` = ${fn.async ? 'async ' : ''}(${params(text, fn)}) =>` : ''}`;
        out.push({ name: d.id.name, label, node: decl.declarations.length === 1 ? stmt : d });
      }
    }
  }
  return out;
}

/** A symbol's first line, with the comment that sits right above it. */
function startLine(parsed, node) {
  let line = node.loc.start.line;
  for (const c of [...parsed.comments].reverse()) {
    if (c.loc.end.line === line - 1 || (c.loc.end.line === line && c.end <= node.start)) line = c.loc.start.line;
    else if (c.loc.end.line < line - 1) break;
  }
  return line;
}

function outline({ file }) {
  const parsed = parse(file);
  const list = symbols(parsed);
  if (!list.length) return `${file}: ${parsed.lines.length} lines, no top-level symbols`;
  const width = String(parsed.lines.length).length;
  const rows = list.map((s) => `${`${s.node.loc.start.line}-${s.node.loc.end.line}`.padEnd(width * 2 + 2)}${s.label}`);
  return `${file} (${parsed.lines.length} lines)\n${rows.join('\n')}`;
}

/** The repository's modules that define a symbol by this name (src, tools, tests). */
function whereIs(name) {
  const files = spawnSync('git', ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', 'src', 'tools', 'tests'], { encoding: 'utf8' }).stdout.split('\n').filter((f) => /\.m?js$/.test(f));
  return files.filter((f) => {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    return text.includes(name.split('.').pop()) && symbolsIn(text).some((s) => s.name === name || s.name.endsWith(`.${name}`));
  });
}

function readSymbol({ file, name }) {
  if (!file && name.includes('::')) [file, name] = name.split('::');
  if (!file) {
    const found = whereIs(name);
    if (!found.length) throw new Error(`no module defines ${name}`);
    if (found.length > 1) throw new Error(`${name} is in ${found.length} modules: ${found.join(', ')}; give the file`);
    file = found[0];
  }
  if (!fs.existsSync(path.resolve(root, file))) {
    const like = whereIs(name).filter((f) => f === file || f.endsWith(`/${file}`));
    if (like.length !== 1) throw new Error(like.length ? `${file} could be ${like.join(', ')}` : `no ${file} defines ${name}`);
    file = like[0];
  }
  const parsed = parse(file);
  const list = symbols(parsed);
  const found = list.filter((s) => s.name === name || s.name.endsWith(`.${name}`));
  if (!found.length) throw new Error(`${file} has no ${name}. Its symbols: ${list.map((s) => s.name).join(', ')}`);
  if (found.length > 1) throw new Error(`${name} is ambiguous in ${file}: ${found.map((s) => s.name).join(', ')}`);
  const { node } = found[0];
  const from = startLine(parsed, node);
  const to = node.loc.end.line;
  return parsed.lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(5)}\t${l}`).join('\n');
}

/** A module's title: the first words of its opening comment, its rules and frames taken off. */
function title(text) {
  for (const line of text.split('\n')) {
    if (!/^\s*(\/\*|\*|\/\/|#!)/.test(line)) return '';
    const words = line.replace(/^\s*(#!.*|\/\*+|\*+\/?|\/\/+)/, '').replace(/\*+\/\s*$/, '').trim();
    if (words && !/^[-=*\s]+$/.test(words)) return words;
  }
  return '';
}

function modules({ dir = 'src' } = {}) {
  const base = path.resolve(root, dir);
  if (path.relative(root, base).startsWith('..')) throw new Error(`${dir} is outside the repository`);
  const files = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.m?js$/.test(e.name)) files.push(p);
  });
  walk(base);
  return files.map((f) => `${path.relative(root, f)}: ${title(fs.readFileSync(f, 'utf8')) || '(no header)'}`).join('\n');
}

const TOOLS = [
  {
    name: 'modules',
    description: 'Each JS module under a folder (default src) with its one-line title, to find a file by what it does before reading any.',
    inputSchema: { type: 'object', properties: { dir: { type: 'string', description: 'Folder from the repository root, e.g. src/note' } } },
    run: modules,
  },
  {
    name: 'outline',
    description: "A JS module's top-level functions, classes (with their members) and constants, each with its line range. Read this before reading a file to find something in it.",
    inputSchema: { type: 'object', properties: { file: { type: 'string', description: 'Path from the repository root, e.g. src/note/ledger.js' } }, required: ['file'] },
    run: outline,
  },
  {
    name: 'read_symbol',
    description: 'One function, class, class member (Class.method, or just method) or constant from a JS module, with the comment above it and line numbers.',
    inputSchema: {
      type: 'object',
      properties: { file: { type: 'string', description: 'Path from the repository root; left out, the module that defines the name is found' }, name: { type: 'string', description: 'The symbol, e.g. addRow, Ledger.render or src/note/ledger.js::addRow' } },
      required: ['name'],
    },
    run: readSymbol,
  },
];

/** A module's symbols in its text, for tools: [{ name, start, end }] (lines), [] when it doesn't parse. */
function symbolsIn(text) {
  try {
    return symbols(parseText(text)).map((s) => ({ name: s.name, start: s.node.loc.start.line, end: s.node.loc.end.line }));
  } catch (err) {
    return [];
  }
}

export { outline, readSymbol, symbolsIn, modules };

function serve() {
  const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  const handle = (req) => {
    const { id, method, params: p = {} } = req;
    if (id === undefined) return; // a notification
    if (method === 'initialize') {
      return send({ id, result: { protocolVersion: p.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'symbols', version: '1.0.0' } } });
    }
    if (method === 'ping') return send({ id, result: {} });
    if (method === 'tools/list') return send({ id, result: { tools: TOOLS.map(({ run, ...t }) => t) } });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === p.name);
      if (!tool) return send({ id, error: { code: -32602, message: `no tool ${p.name}` } });
      try {
        return send({ id, result: { content: [{ type: 'text', text: tool.run(p.arguments || {}) }] } });
      } catch (err) {
        return send({ id, result: { content: [{ type: 'text', text: err.message }], isError: true } });
      }
    }
    send({ id, error: { code: -32601, message: `no method ${method}` } });
  };
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let at;
    while ((at = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, at).trim();
      buf = buf.slice(at + 1);
      if (!line) continue;
      try {
        handle(JSON.parse(line));
      } catch (err) {
        send({ id: null, error: { code: -32700, message: 'parse error' } });
      }
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , cmd, file, name] = process.argv;
  if (cmd === 'outline') console.log(outline({ file }));
  else if (cmd === 'read') console.log(name ? readSymbol({ file, name }) : readSymbol({ name: file }));
  else if (cmd === 'modules') console.log(modules({ dir: file }));
  else serve();
}
