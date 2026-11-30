#!/usr/bin/env node
// Builds Obsidian's component graph for graphify from three sources:
//   1. live.json: what the running app holds (ci/extract.e2e.mjs writes it);
//   2. the app's own code, read from its .asar: every event it triggers, every setting's
//      default, the command line, startup stages, URI actions, IPC, libraries, CSS variables;
//   3. the public typings (obsidian.d.ts), as graphify's own code graph, which marks each
//      live class and method as typed (public API) or not (internal).
//
//   node build-graph.mjs [--live obsidian-graph/live.json] [--asar <obsidian-x.y.z.asar>]
//                        [--dts <folder with obsidian.d.ts>] [--out obsidian-graph] [--no-cluster]
//
// Writes <out>/graph.json in graphify's node-link schema; with graphify installed it also
// runs `graphify cluster-only` (no model needed) for GRAPH_REPORT.md and graph.html.
// The .asar is found as the CI leaves it (.obsidian-cache/obsidian-app/), or in the app's
// own folder; the typings in node_modules/obsidian. Plain Node; graphify is optional.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { opt, flag, id, createGraph, hasGraphify, cluster } from './graph.mjs';

const out = path.resolve(opt('--out', 'obsidian-graph'));
const livePath = path.resolve(opt('--live', path.join(out, 'live.json')));
const dtsDir = path.resolve(opt('--dts', 'node_modules/obsidian'));
const graph = createGraph();
const { nodes, node, link } = graph;
const uniq = (src, re) => [...new Set([...src.matchAll(re)].map((m) => m[1]))].sort();

// ---- 1. The live app ----------------------------------------------------------------------
function fromLive(file) {
  if (!fs.existsSync(file)) { console.log(`live      none (${file}): run ci/extract.e2e.mjs first for the running app's components`); return null; }
  const live = JSON.parse(fs.readFileSync(file, 'utf8'));
  graph.absorb(live);
  console.log(`live      ${live.nodes.length} nodes (Obsidian ${live.inventory?.version ?? '?'})`);
  return live;
}

// ---- 2. The app's own code ---------------------------------------------------------------
// The newest obsidian-x.y.z.asar: given, in the CI's cache, or in the installed app's folder.
function findAsar() {
  const walk = (dir, hits = [], depth = 0) => {
    if (depth > 6 || !fs.existsSync(dir)) return hits;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, hits, depth + 1);
      else if (/^obsidian-[\d.]+\.asar$/.test(e.name)) hits.push(p);
    }
    return hits;
  };
  const ver = (p) => (path.basename(p).match(/[\d.]+(?=\.asar)/) || ['0'])[0].split('.').map(Number);
  const newest = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; };
  const found = opt('--asar') || process.env.OBSIDIAN_ASAR || [
    ...walk(path.resolve(process.env.OBSIDIAN_CACHE || '.obsidian-cache')),
    ...walk(path.join(os.homedir(), 'Library/Application Support/obsidian')),
    ...walk(path.join(os.homedir(), '.config/obsidian')),
  ].sort(newest)[0];
  return found && fs.existsSync(found) ? found : null;
}

// An .asar: a JSON header of the file tree, then the files' bytes.
function openAsar(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const json = Buffer.alloc(head.readUInt32LE(12));
  fs.readSync(fd, json, 0, json.length, 16);
  const root = JSON.parse(json.toString('utf8'));
  const list = (n = root, at = '') => Object.entries(n.files || {}).flatMap(([k, v]) => v.files ? list(v, `${at}${k}/`) : [`${at}${k}`]);
  const read = (want) => {
    let n = root;
    for (const part of want.split('/')) if (!(n = n.files?.[part])) return null;
    const buf = Buffer.alloc(n.size);
    fs.readSync(fd, buf, 0, n.size, 8 + head.readUInt32LE(4) + Number(n.offset));
    return buf.toString('utf8');
  };
  return { list, read };
}

// The object literal whose text holds the index `at`.
function braceAt(src, at) {
  const a = src.lastIndexOf('{', at);
  for (let depth = 0, j = a; j < src.length; j++) {
    if (src[j] === '{') depth++;
    if (src[j] === '}' && --depth === 0) return src.slice(a, j + 1);
  }
  return null;
}

// Events: every name the app triggers; live listeners point at their name.
function events(app, APP) {
  const eventName = (ev) => node(id('obsidian_event_name', ev), `'${ev}' (event)`, 'event-name', 'app.js');
  for (const ev of uniq(app, /\.trigger\("([\w:-]+)"/g)) link(APP, eventName(ev), 'triggers', 'app.js');
  for (const n of [...nodes.values()].filter((x) => x.type === 'event')) {
    const ev = n.label.match(/on\('(.+)'\)/)?.[1];
    if (ev) link(n.id, eventName(ev), 'is_event', 'app.js');
  }
}

// Settings: every key of vault.getConfig, with its default.
function settings(app, APP) {
  let defaults = {};
  try { defaults = new Function(`return ${braceAt(app, app.indexOf('alwaysUpdateLinks:'))}`)(); } catch { /* the literal changed shape */ }
  const VAULT = nodes.has('obsidian_rt_app_vault') ? 'obsidian_rt_app_vault' : APP;
  for (const [key, value] of Object.entries(defaults))
    link(VAULT, node(id('obsidian_setting', key), key, 'setting', 'app.js', { default: JSON.stringify(value)?.slice(0, 120) }), 'has_setting', 'app.js');
}

// The command line, with each command's description.
function commandLine(app, APP) {
  const CLI = nodes.has('obsidian_rt_app_cli') ? 'obsidian_rt_app_cli' : APP;
  for (const m of app.matchAll(/register(?:Cli)?Handler\("([\w:-]+)","((?:[^"\\]|\\.)*)"/g))
    if (!m[1].startsWith('__')) link(CLI, node(id('obsidian_cli', m[1]), `obsidian ${m[1]}`, 'cli-command', 'app.js', { description: m[2] }), 'provides_cli', 'app.js');
}

// Startup stages, nested by their dotted names (the marks dev:startup reports).
function startup(app) {
  const mark = /function (\w+)\(\w\)\{\w+\.push\(\{key:\w,ts:performance\.now\(\)\}\)\}/.exec(app);
  if (!mark) return;
  const START = node('obsidian_startup', 'Startup', 'startup', 'app.js');
  link('obsidian', START, 'starts_with', 'app.js');
  const marks = [...app.matchAll(new RegExp(`\\b${mark[1]}\\("([\\w.:-]+)"\\)`, 'g'))].map((m) => m[1]);
  marks.forEach((name, order) => {
    const parts = name.split('.');
    parts.forEach((_, i) => {
      const full = parts.slice(0, i + 1).join('.');
      node(id('obsidian_startup', full), `startup: ${full}`, 'startup-stage', 'app.js', i === parts.length - 1 ? { order } : {});
      link(i ? id('obsidian_startup', parts.slice(0, i).join('.')) : START, id('obsidian_startup', full), 'contains', 'app.js');
    });
  });
}

// URI actions, modules a plugin can require(), IPC channels, config files, databases.
function interfaces(app, main, APP, MAIN) {
  const hook = app.indexOf('"hook-get-address"');
  if (hook !== -1) for (const a of uniq(app.slice(Math.max(0, hook - 12000), hook + 6000), /this\.register\("([\w-]+)"/g))
    link(APP, node(id('obsidian_uri', a), `obsidian://${a}`, 'uri-action', 'app.js'), 'handles_uri', 'app.js');
  const req = app.indexOf('"@codemirror/collab":');
  if (req !== -1) for (const name of uniq(braceAt(app, req) ?? '', /"?([@\w/-]+)"?:/g))
    link('obsidian_module', node(id('obsidian_requirable', name), `require('${name}')`, 'requirable-module', 'app.js'), 'provides_to_plugins', 'app.js');
  for (const ch of uniq(main, /ipcMain\.(?:on|handle)\("([\w:-]+)"/g))
    link(MAIN, node(id('obsidian_ipc', ch), `ipc: ${ch}`, 'ipc-channel', 'main.js'), 'handles_ipc', 'main.js');
  for (const f of uniq(app, /"\/?([\w-]+\.json)"/g))
    link(APP, node(id('obsidian_config_file', f), f, 'config-file', 'app.js'), 'uses_file', 'app.js');
  for (const db of uniq(app, /appId\+"(-[\w-]+)"/g))
    link(APP, node(id('obsidian_storage', db), `<appId>${db}`, 'storage', 'app.js'), 'stores_in', 'app.js');
}

// Libraries shipped in lib/, and the scripts beside app.js.
function libraries(pack) {
  for (const lib of [...new Set(pack.list().filter((f) => f.startsWith('lib/')).map((f) => f.split('/')[1].replace(/\.(min\.)?m?js$/, '')))])
    link('obsidian', node(id('obsidian_lib', lib), `lib: ${lib}`, 'library', 'lib'), 'bundles', 'lib');
  for (const f of pack.list().filter((f) => /^[\w-]+\.js$/.test(f) && !['app.js', 'main.js'].includes(f)))
    link('obsidian', node(id('obsidian_file', f), f, 'source-file', f), 'built_from', f);
}

// CSS variables, grouped by family (--background-*, --text-*, …).
function cssVariables(css, CSS) {
  const values = new Map();
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/g)) if (!values.has(m[1])) values.set(m[1], m[2].trim().slice(0, 80));
  for (const [name, value] of values) {
    const family = name.slice(2).split('-')[0];
    const fam = node(id('obsidian_css_family', family), `--${family}-*`, 'css-family', 'app.css');
    link(CSS, fam, 'defines', 'app.css');
    link(fam, node(id('obsidian_css', name), name, 'css-variable', 'app.css', { value }), 'contains', 'app.css');
  }
}

// What a selector names: classes, ids and attributes (`[data-type="pdf"]`, `[dir]`).
const KEY = /\.(-?[a-zA-Z_][\w-]*)|#([a-zA-Z_][\w-]*)|\[\s*([\w-]+)\s*(?:[~|^$*]?=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*)))?[^\]]*\]/g;
const keysIn = (s) => [...s.matchAll(KEY)].map((m) => m[1] ? { kind: 'class', name: m[1] }
  : m[2] ? { kind: 'id', name: m[2] } : { kind: 'attr', name: m[3], value: m[4] ?? m[5] ?? m[6] ?? null });
// A key's node: a class is the DOM's region (`obsidian_dom_<class>`); an attribute with a
// value also links to the attribute alone, so "every data-type" is one hop.
function keyNode(k) {
  if (k.kind === 'class') return node(id('obsidian_dom', k.name), `.${k.name}`, 'css-class', 'app.css');
  if (k.kind === 'id') return node(id('obsidian_css_id', k.name), `#${k.name}`, 'css-id', 'app.css');
  const bare = node(id('obsidian_css_attr', k.name), `[${k.name}]`, 'css-attribute', 'app.css');
  if (k.value == null) return bare;
  const valued = node(id('obsidian_css_attr', k.name, k.value), `[${k.name}="${k.value}"]`, 'css-attribute', 'app.css');
  link(valued, bare, 'value_of', 'app.css');
  return valued;
}

// A selector list's selectors; in each, what the rule styles apart from what it is only scoped
// by (ancestors, attributes beside a class, and :not(), :has(), :is()). What it styles is the
// last compound that names something of its own: its classes, else its ids, else its
// attributes (`.controls > *`: .controls; `[data-type=pdf]`: that attribute); else what is
// inside the last compound (`.x :is(.a, .b)`: .a and .b).
function selectors(list) {
  const blank = (open, close) => {                          // what is inside the brackets, blanked
    let depth = 0;
    return list.split('').map((c) => {
      if (open.includes(c)) { depth++; return '_'; }
      if (close.includes(c)) { depth--; return '_'; }
      return depth > 0 ? '_' : c;
    }).join('');
  };
  const flat = blank('([', ')]');
  const noParens = blank('(', ')');
  const own = (ks) => { for (const kind of ['class', 'id', 'attr']) { const of = ks.filter((k) => k.kind === kind); if (of.length) return of; } return []; };
  const out = [];
  let start = 0;
  for (const piece of flat.split(',')) {
    const at = start;
    const raw = list.slice(at, at + piece.length);          // the same selector, unblanked
    start += piece.length + 1;
    const text = raw.trim().replace(/\s+/g, ' ');
    const compounds = [...piece.matchAll(/[^\s>+~]+/g)].reverse();
    const span = (c, s) => s.slice(at + c.index, at + c.index + c[0].length);
    const named = compounds.map((c) => own(keysIn(span(c, noParens)))).find((ks) => ks.length);
    const target = named ?? (compounds[0] ? own(keysIn(span(compounds[0], list))) : []);
    if (!target.length) continue;
    const ids = new Set(target.map(keyNode));
    out.push({ text, target: [...ids], scope: [...new Set(keysIn(text).map(keyNode))].filter((n) => !ids.has(n)) });
  }
  return out;
}

// A stylesheet's rules with declarations, each with the @media, @container and @supports
// conditions it is under (CSS nesting aside: a nested rule counts as its own).
function cssRules(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '{') {
      const prelude = src.slice(start, i).trim();
      const close = src.indexOf('}', i);
      const open = src.indexOf('{', i + 1);
      if (!prelude.startsWith('@') && close !== -1 && (open === -1 || close < open)) {
        rules.push({ prelude, body: src.slice(i + 1, close), at: stack.filter((p) => /^@(media|container|supports)\b/.test(p)) });
        i = close;
      } else stack.push(prelude);
      start = i + 1;
    } else if (c === '}') { stack.pop(); start = i + 1; }
    else if (c === ';') start = i + 1;                       // @import, @charset, a declaration in an at-rule
  }
  return rules;
}

// Everything app.css styles (the live DOM's regions are among them): its classes, ids and
// attributes, the variables each uses and sets, what it is styled under (`.is-mobile .x`: .x
// scoped_by .is-mobile) and the @media / @container / @supports it is styled when: so "where is
// --tab-* used" reaches the elements, and "what does .is-mobile change" its rules. A link's
// source_location is the selector it was found in, an unscoped one first; a variable set only
// under a scope keeps every selector in `selectors`. Returns the classes it styles.
function cssClasses(css, CSS) {
  const before = nodes.size;
  const known = (v) => nodes.has(id('obsidian_css', v));
  const styled = new Set();
  const vars = new Map();                                   // target|relation|variable → where it was found
  for (const { prelude, body, at } of cssRules(css)) {
    const uses = [...new Set([...body.matchAll(/var\(\s*(--[\w-]+)/g)].map((v) => v[1]))].filter(known);
    const sets = [...new Set([...body.matchAll(/(?:^|;)\s*(--[\w-]+)\s*:/g)].map((v) => v[1]))].filter(known);
    const when = at.map((p) => node(id('obsidian_css_at', p), p.replace(/\s+/g, ' ').slice(0, 120), 'css-condition', 'app.css'));
    for (const { text, target, scope } of selectors(prelude)) {
      const where = { source_location: text.slice(0, 100) };
      for (const t of target) {
        if (t.startsWith('obsidian_dom_')) styled.add(t);
        link(CSS, t, 'styles', 'app.css');
        for (const s of scope) link(t, s, 'scoped_by', 'app.css', 'EXTRACTED', where);
        for (const w of when) link(t, w, 'styled_when', 'app.css', 'EXTRACTED', where);
        for (const [relation, list] of [['uses_css_var', uses], ['sets_css_var', sets]])
          for (const v of list) {
            const k = `${t}|${relation}|${v}`;
            if (!vars.has(k)) vars.set(k, { t, v, relation, found: [] });
            vars.get(k).found.push({ text, scoped: scope.length > 0 || when.length > 0 });
          }
      }
    }
  }
  for (const { t, v, relation, found } of vars.values()) {
    const plain = found.find((f) => !f.scoped);
    const extra = { source_location: (plain ?? found[0]).text.slice(0, 100) };
    if (!plain) extra.selectors = [...new Set(found.map((f) => f.text))].slice(0, 8);
    link(t, id('obsidian_css', v), relation, 'app.css', 'EXTRACTED', extra);
  }
  console.log(`app.css   ${nodes.size - before} classes, ids, attributes and conditions beyond the live DOM's`);
  return styled;
}

// What app.js builds: the classes it gives the elements it makes (cls:, createDiv, addClass,
// toggleClass), the menu sections it files items under, and what it keeps in local storage.
// Returns the classes.
function builds(app, APP) {
  const made = new Set();
  for (const m of app.matchAll(/(?:\bcls:\s*\[?|\b(?:createDiv|createSpan|addClass|addClasses|toggleClass|removeClass)\(\s*\[?)"([a-zA-Z][\w -]*)"/g))
    for (const c of m[1].split(' ')) if (c) made.add(c);
  for (const c of made) link(APP, node(id('obsidian_dom', c), `.${c}`, 'css-class', 'app.js'), 'creates_class', 'app.js');
  for (const s of uniq(app, /setSection\("([\w.-]+)"/g))
    link(APP, node(id('obsidian_menu_section', s), `${s} (menu section)`, 'menu-section', 'app.js'), 'has_menu_section', 'app.js');
  for (const k of uniq(app, /(?:load|save)LocalStorage\("([\w:.-]+)"/g))
    link(APP, node(id('obsidian_local_storage', k), `localStorage: ${k}`, 'storage', 'app.js'), 'stores_in', 'app.js');
  return [...made].map((c) => id('obsidian_dom', c));
}

// How much of what the app's code names the live run found: the classes app.js makes and
// app.css styles, the events app.js fires, the commands it registers. Written to
// <out>/coverage.json with the first of each that is missing, so a change to the run can be
// measured, not guessed.
function coverage(app, made, styled) {
  // A state class (is-active, mod-cta) is no region of its own: live when a region wore it.
  const worn = new Set([...nodes.values()].flatMap((n) => n.type === 'dom-region' ? n.metadata?.mods ?? [] : []).map((c) => id('obsidian_dom', c)));
  const live = (nid) => nodes.get(nid)?.source_file === 'obsidian-runtime' || worn.has(nid);
  const liveLabels = (type) => new Set([...nodes.values()].filter((n) => n.type === type && live(n.id)).map((n) => n.label));
  const commands = liveLabels('command');
  const listened = new Set([...liveLabels('event')].map((l) => l.match(/on\('(.+)'\)$/)?.[1]));
  const report = {};
  const add = (name, all, found) => {
    const missing = all.filter((x) => !found(x));
    report[name] = { inCode: all.length, live: all.length - missing.length, missing: missing.slice(0, 60) };
  };
  add('classes app.js makes', made, live);
  add('classes app.css styles', [...styled], live);
  add('events app.js fires', uniq(app, /\.trigger\("([\w:-]+)"/g), (ev) => listened.has(ev));
  add('commands app.js registers', uniq(app, /(?:addCommand|registerGlobalCommand)\(\{id:"([\w:-]+)"/g),
    (c) => commands.has(c) || [...commands].some((l) => l.endsWith(`:${c}`)));
  fs.writeFileSync(path.join(out, 'coverage.json'), JSON.stringify(report, null, 1));
  for (const [name, r] of Object.entries(report)) console.log(`coverage  ${name}: ${r.live} of ${r.inCode} live`);
}

function fromAppCode(asarPath) {
  const pack = openAsar(asarPath);
  const app = pack.read('app.js');
  const main = pack.read('main.js') ?? '';
  const css = pack.read('app.css') ?? '';
  const version = JSON.parse(pack.read('package.json') ?? '{}').version;
  const before = nodes.size;
  const APP = node('obsidian_file_app_js', 'app.js', 'source-file', 'app.js');
  const MAIN = node('obsidian_file_main_js', 'main.js (Electron main process)', 'source-file', 'main.js');
  const CSS = node('obsidian_file_app_css', 'app.css', 'source-file', 'app.css');
  for (const f of [APP, MAIN, CSS]) link('obsidian', f, 'built_from', 'obsidian');
  if (version) node('obsidian', `Obsidian ${version}`, 'app', 'obsidian', { version });
  events(app, APP);
  settings(app, APP);
  commandLine(app, APP);
  startup(app);
  interfaces(app, main, APP, MAIN);
  libraries(pack);
  cssVariables(css, CSS);
  const styled = cssClasses(css, CSS);
  const made = builds(app, APP);
  coverage(app, made, styled);
  console.log(`app code  ${nodes.size - before} nodes from ${path.basename(asarPath)}`);
}

// ---- 3. The public typings, as graphify's code graph -------------------------------------
function fromTypings(dir, live) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-typings-'));
  for (const f of ['obsidian.d.ts', 'canvas.d.ts', 'publish.d.ts']) if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(tmp, f));
  execFileSync('graphify', ['update', tmp, '--no-cluster'], { stdio: 'ignore', env: { ...process.env, GRAPHIFY_BACKEND: 'none' } });
  const typed = JSON.parse(fs.readFileSync(path.join(tmp, 'graphify-out', 'graph.json'), 'utf8'));
  const typedIds = new Set(typed.nodes.map((n) => n.id));
  // A property is typed when its class declares the field.
  const fieldsOf = new Map(typed.nodes.filter((n) => n._ts_fields).map((n) => [n.id, new Set(Object.keys(n._ts_fields))]));
  const owner = new Map(live ? live.links.filter((e) => e.relation === 'property').map((e) => [e.target, e.source]) : []);
  for (const n of nodes.values()) {
    if (/^(public-class|method|static-method|public-function|public-object)$/.test(n.type)) n.metadata.typed = typedIds.has(n.id);
    else if (n.type === 'property') n.metadata.typed = typedIds.has(n.id) || !!fieldsOf.get(owner.get(n.id))?.has(n.label.slice(1));
    else if (/^internal-(class|method)$/.test(n.type)) n.metadata.typed = false;
  }
  graph.absorb(typed);
  link('obsidian_module', 'obsidian_d', 'declared_in', 'obsidian.d.ts');
  const untyped = [...nodes.values()].filter((n) => n.metadata?.typed === false && !/^internal-/.test(n.type)).length;
  console.log(`typings   ${typed.nodes.length} nodes from ${dir}; ${untyped} live members of the public API are not in them (internal)`);
}

// ---- the build -----------------------------------------------------------------------------
fs.mkdirSync(out, { recursive: true });
const live = fromLive(livePath);
node('obsidian', `Obsidian${live?.inventory?.version ? ` ${live.inventory.version}` : ''}`, 'app', 'obsidian');

const asarPath = findAsar();
if (asarPath) fromAppCode(asarPath);
else console.log('app code  no .asar found (pass --asar, or set OBSIDIAN_CACHE): skipped');

const graphify = hasGraphify();
if (graphify && fs.existsSync(path.join(dtsDir, 'obsidian.d.ts'))) fromTypings(dtsDir, live);
else console.log(`typings   skipped (${graphify ? `no obsidian.d.ts in ${dtsDir}` : 'graphify is not installed'})`);

// Every link's ends exist, then write, count and cluster.
for (const e of graph.links) for (const end of [e.source, e.target]) if (!nodes.has(end)) node(end, end, 'unresolved', 'obsidian');
const json = graph.toJSON({ source: 'obsidian-graphify', built: new Date().toISOString() });
fs.writeFileSync(path.join(out, 'graph.json'), JSON.stringify(json));
const kinds = json.nodes.reduce((m, n) => ((m[n.type ?? n.file_type] = (m[n.type ?? n.file_type] || 0) + 1), m), {});
console.log(`graph     ${json.nodes.length} nodes, ${json.links.length} links → ${path.join(out, 'graph.json')}`);
console.log(`          ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
if (graphify && !flag('--no-cluster')) console.log(cluster(out, json.nodes.length));
