#!/usr/bin/env node
// Joins a plugin's own graphify graph to Obsidian's component graph: each source file is
// linked to the Obsidian components it uses, so `graphify path` and `explain` can answer
// "what in Obsidian does this file touch" and "which of my files depend on X".
//
//   node link-plugin.mjs --plugin <plugin folder> [--plugin-graph <its graph.json>]
//                        [--obsidian obsidian-graph/graph.json] [--out obsidian-graph/with-plugin]
//                        [--all] [--no-cluster]
//
// The plugin's graph is graphify's code graph of its folder (`graphify update <folder>
// --no-cluster` makes one with no model; default <folder>/graphify-out/graph.json).
// Writes <out>/graph.json and, with graphify installed, clusters it (no model).
// What it finds, by reading each .js/.ts/.mjs/.css file:
//   imports from 'obsidian'             → uses_api     → the public class or function
//   app.<x>[.<y>]                       → uses         → the live object
//   .on('<event>') / trigger('<event>') → listens_to   → the event
//   executeCommandById('<id>')          → runs_command → the command
//   getLeavesOfType / setViewState type → uses_view    → the view type
//   getConfig('<key>')                  → reads_setting
//   internalPlugins.getPluginById('<id>') → uses_core_plugin
//   CSS: var(--x) of Obsidian's         → uses_css_var;  .class of Obsidian's DOM → styles_region

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { opt, flag, id, createGraph, hasGraphify, cluster } from './graph.mjs';

const plugin = path.resolve(opt('--plugin', '.'));
const pluginGraphPath = path.resolve(opt('--plugin-graph', path.join(plugin, 'graphify-out', 'graph.json')));
const obsidianPath = path.resolve(opt('--obsidian', 'obsidian-graph/graph.json'));
const out = path.resolve(opt('--out', path.join(path.dirname(obsidianPath), 'with-plugin')));
for (const [what, p] of [['plugin graph', pluginGraphPath], ['Obsidian graph', obsidianPath]])
  if (!fs.existsSync(p)) { console.error(`No ${what} at ${p}.`); process.exit(1); }

// ---- the two graphs, as they are -----------------------------------------------------------
const og = JSON.parse(fs.readFileSync(obsidianPath, 'utf8'));
const pg = JSON.parse(fs.readFileSync(pluginGraphPath, 'utf8'));
// The plugin graph's nodes from copies (a worktree, a test vault: any folder starting with a dot) are left out.
const copy = (f) => /(^|\/)\.[^/]+\//.test(String(f ?? '').replace(/\\/g, '/'));
const pgNodes = pg.nodes.filter((n) => !copy(n.source_file));
const kept = new Set(pgNodes.map((n) => n.id));
const graph = createGraph();
const { nodes } = graph;
graph.add(og);
graph.add({ nodes: pgNodes, links: (pg.links ?? pg.edges ?? []).filter((e) => kept.has(e.source) && kept.has(e.target)) });
// A use links to a component Obsidian's graph has; true when it is new.
const use = (s, t, relation, file) => nodes.has(t) && graph.link(s, t, relation, file);
if (nodes.has('ref_obsidian')) use('ref_obsidian', 'obsidian_module', 'same_as', 'obsidian');

// The plugin's file nodes, by path; a file graphify didn't index (CSS) gets one.
const fileNode = new Map();
for (const n of pgNodes) if (n.source_file && n.label === path.basename(n.source_file)) fileNode.set(n.source_file.replace(/\\/g, '/'), n.id);
const fileId = (rel) => {
  if (!fileNode.has(rel)) {
    const nid = id('plugin_file', rel);
    nodes.set(nid, { id: nid, label: path.basename(rel), file_type: 'code', source_file: rel, source_location: 'L1', type: 'plugin-file' });
    fileNode.set(rel, nid);
  }
  return fileNode.get(rel);
};

// ---- the plugin's own source ---------------------------------------------------------------
// git's files when it is a repository (so no copies in worktrees, test vaults or build output),
// every folder whose name starts with a dot left out either way, and its tests and tools only
// with --all (a test's stand-in for Obsidian is not a use of Obsidian).
function sourceFiles() {
  const skip = /(^|\/)(node_modules|graphify-out|obsidian-graph|dist|build|\.[^/]+)(\/|$)/;
  // Tests anywhere; tools and scripts at the top only (src/tools/ can be a feature).
  const notRuntime = /(^|\/)(tests?|__tests__|spec)\/|^(tools|scripts)\/|\.(test|spec|e2e)\.[mc]?[jt]s$/;
  const source = /\.([mc]?js|tsx?|jsx|css)$/;
  let listed = [];
  const git = spawnSync('git', ['-C', plugin, 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });
  if (git.status === 0) listed = git.stdout.split('\n').filter(Boolean);
  else (function scan(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = path.relative(plugin, path.join(dir, e.name)).replace(/\\/g, '/');
      if (skip.test(rel)) continue;
      if (e.isDirectory()) scan(path.join(dir, e.name));
      else if (!/^(main\.js|styles\.css)$/.test(rel)) listed.push(rel); // not the built bundles
    }
  })(plugin);
  return listed.filter((rel) => source.test(rel) && !skip.test(rel) && (flag('--all') || !notRuntime.test(rel)) && fs.existsSync(path.join(plugin, rel))).sort();
}

// Event name → the live listeners' nodes, so a file listening to 'x' reaches each emitter of it.
const liveEvents = new Map();
for (const n of og.nodes) if (n.type === 'event') {
  const ev = n.label.match(/on\('(.+)'\)/)?.[1];
  if (ev) liveEvents.set(ev, [...(liveEvents.get(ev) ?? []), n.id]);
}

// A stylesheet: Obsidian's variables it reads, and Obsidian's elements it styles.
function linkCss(src, me, rel, count) {
  for (const m of src.matchAll(/var\((--[\w-]+)/g)) count(use(me(), id('obsidian_css', m[1]), 'uses_css_var', rel));
  for (const m of src.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-z][\w-]+)/g)) count(use(me(), id('obsidian_dom', m[1]), 'styles_region', rel));
  for (const m of src.matchAll(/body\.([\w-]+)/g)) count(use(me(), id('obsidian_body_class', m[1]), 'styles_region', rel));
}

// A script: the API it imports, the live objects, events, commands, views, icons, code blocks,
// settings and core plugins it names.
function linkScript(src, me, rel, count) {
  // import { A, B as C } from 'obsidian', const { A } = require('obsidian'), obsidian.A / import * as obsidian
  for (const m of src.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]obsidian['"]|(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"]obsidian['"]\s*\)/g))
    for (const name of (m[1] ?? m[2]).split(',').map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+|\s*:\s*/)[0]).filter(Boolean)) count(use(me(), id('obsidian_d', name), 'uses_api', rel));
  const ns = src.match(/import\s*\*\s*as\s*(\w+)\s*from\s*['"]obsidian['"]|(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"]obsidian['"]\s*\)/);
  if (ns) for (const m of src.matchAll(new RegExp(`\\b${ns[1] ?? ns[2]}\\.(\\w+)`, 'g'))) count(use(me(), id('obsidian_d', m[1]), 'uses_api', rel));
  // app.x, app.x.y, app.x.y.z: the deepest live object it names.
  for (const m of src.matchAll(/\bapp\.(\w+)(?:\.(\w+))?(?:\.(\w+))?/g)) {
    const parts = [m[1], m[2], m[3]].filter(Boolean);
    while (parts.length && !nodes.has(id('obsidian_rt', `app.${parts.join('.')}`))) parts.pop();
    if (parts.length) count(use(me(), id('obsidian_rt', `app.${parts.join('.')}`), 'uses', rel));
  }
  for (const m of src.matchAll(/\.(?:on|off|trigger|tryTrigger)\(\s*['"]([\w:-]+)['"]/g)) {
    count(use(me(), id('obsidian_event_name', m[1]), 'listens_to', rel));
    for (const ev of liveEvents.get(m[1]) ?? []) use(me(), ev, 'listens_to', rel);
  }
  for (const m of src.matchAll(/executeCommandById\(\s*['"]([\w:-]+)['"]/g)) count(use(me(), id('obsidian_command', m[1]), 'runs_command', rel));
  for (const m of src.matchAll(/(?:getLeavesOfType|detachLeavesOfType)\(\s*['"]([\w-]+)['"]|(?:getViewType\(\)|viewType)\s*[!=]==?\s*['"]([\w-]+)['"]|type:\s*['"]([\w-]+)['"]/g)) count(use(me(), id('obsidian_view', m[1] ?? m[2] ?? m[3]), 'uses_view', rel));
  for (const m of src.matchAll(/(?:setIcon\([^,()]*,\s*|addRibbonIcon\(\s*|setIcon\(\s*|icon:\s*)['"]([\w-]+)['"]/g)) count(use(me(), id('obsidian_icon', m[1]), 'uses_icon', rel));
  for (const m of src.matchAll(/registerMarkdownCodeBlockProcessor\(\s*['"]([\w-]+)['"]/g)) count(use(me(), id('obsidian_code_block', m[1]), 'renders_code_block', rel));
  for (const m of src.matchAll(/getConfig\(\s*['"](\w+)['"]/g)) count(use(me(), id('obsidian_setting', m[1]), 'reads_setting', rel));
  for (const m of src.matchAll(/getPluginById\(\s*['"]([\w-]+)['"]/g)) count(use(me(), id('obsidian_core_plugin', m[1]), 'uses_core_plugin', rel));
}

// ---- link, write, cluster ------------------------------------------------------------------
const files = sourceFiles();
const counts = {};
for (const rel of files) {
  const src = fs.readFileSync(path.join(plugin, rel), 'utf8');
  const count = (ok) => { if (ok) counts[rel] = (counts[rel] || 0) + 1; };
  (rel.endsWith('.css') ? linkCss : linkScript)(src, () => fileId(rel), rel, count);
}

const json = graph.toJSON({ source: 'obsidian-graphify link-plugin' });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'graph.json'), JSON.stringify(json));
const total = Object.values(counts).reduce((a, b) => a + b, 0);
const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([f, n]) => `${f} ${n}`).join(', ');
console.log(`linked    ${total} uses of Obsidian from ${Object.keys(counts).length} of ${files.length} files → ${path.join(out, 'graph.json')}`);
console.log(`          most: ${top}`);
if (hasGraphify() && !flag('--no-cluster')) console.log(cluster(out, json.nodes.length));
