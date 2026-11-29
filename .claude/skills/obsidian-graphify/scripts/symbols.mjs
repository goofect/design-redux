#!/usr/bin/env node
// An MCP server (stdio, no dependencies) with one tool, read_symbol: one function, method or
// class of the plugin's code, by name, instead of its whole file. Where each symbol starts
// comes from the graph serve.mjs keeps (<plugin>/.claude-cache/graph/graph.json); where it
// ends, from its braces.
//
//   node symbols.mjs [--plugin <folder, default: here>]

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { opt } from './graph.mjs';

const plugin = path.resolve(opt('--plugin', '.'));
const graphFile = path.join(plugin, '.claude-cache', 'graph', 'graph.json');
const MAX = 200;                                            // lines, at most

let symbols = [];                                           // { name, file, line }
let loaded = 0;
function load() {
  const mtime = fs.existsSync(graphFile) ? fs.statSync(graphFile).mtimeMs : 0;
  if (mtime === loaded) return;
  loaded = mtime;
  const g = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
  symbols = g.nodes
    .filter((n) => /^L\d+$/.test(n.source_location ?? '') && n.source_file && !path.isAbsolute(n.source_file) && fs.existsSync(path.join(plugin, n.source_file)))
    .map((n) => ({ name: n.label.replace(/^\./, '').replace(/\(\)$/, ''), file: n.source_file.replace(/\\/g, '/'), line: Number(n.source_location.slice(1)) }))
    .filter((s) => s.line > 1 || !/\.[mc]?[jt]s$/.test(s.name));
}

// From the symbol's first line to the brace that closes its body (strings and comments skipped).
function body(lines, start) {
  let depth = 0, opened = false, quote = null, block = false;
  for (let i = start; i < lines.length && i < start + MAX; i++) {
    const l = lines[i];
    for (let j = 0; j < l.length; j++) {
      const c = l[j], n = l[j + 1];
      if (block) { if (c === '*' && n === '/') { block = false; j++; } continue; }
      if (quote) { if (c === '\\') j++; else if (c === quote) quote = null; continue; }
      if (c === '/' && n === '/') break;
      if (c === '/' && n === '*') { block = true; j++; continue; }
      if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
      if (c === '{') { depth++; opened = true; }
      if (c === '}' && --depth === 0 && opened) return i;
    }
    if (!opened && /;\s*$/.test(l)) return i;                 // a one-line declaration
  }
  return Math.min(lines.length - 1, start + MAX - 1);
}

function readSymbol({ symbol = '' }) {
  load();
  const [where, name] = symbol.includes('::') ? symbol.split('::') : [null, symbol];
  const want = name.replace(/^\./, '').replace(/\(\)$/, '');
  const hits = symbols.filter((s) => s.name === want && (!where || s.file.endsWith(where)));
  if (!hits.length) return `No symbol "${symbol}" in the graph. Grep for it, or check the name.`;
  const files = [...new Set(hits.map((h) => `${h.file}:${h.line}`))];
  if (files.length > 1) return `"${want}" is in ${files.length} places; ask again as <path>::${want}:\n${files.join('\n')}`;
  const { file, line } = hits[0];
  const lines = fs.readFileSync(path.join(plugin, file), 'utf8').split('\n');
  const end = body(lines, line - 1);
  return `${file}:${line}-${end + 1}\n${lines.slice(line - 1, end + 1).join('\n')}`;
}

const TOOL = {
  name: 'read_symbol',
  description: 'One function, method or class of the plugin\'s code by name, instead of its whole file. "name", or "path::name" when the name is in several files. Returns path:start-end and the lines.',
  inputSchema: { type: 'object', properties: { symbol: { type: 'string', description: 'e.g. "drawAll" or "src/note/pages.js::drawAll"' } }, required: ['symbol'] },
};
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
readline.createInterface({ input: process.stdin }).on('line', (raw) => {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (m.id === undefined) return;                           // a notification
  if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'symbols', version: '1' } } });
  else if (m.method === 'tools/list') send({ id: m.id, result: { tools: [TOOL] } });
  else if (m.method === 'tools/call' && m.params?.name === TOOL.name) {
    let text;
    try { text = readSymbol(m.params.arguments ?? {}); } catch (e) { text = `read_symbol failed: ${e.message}`; }
    send({ id: m.id, result: { content: [{ type: 'text', text }] } });
  } else if (m.method === 'ping') send({ id: m.id, result: {} });
  else send({ id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
});
