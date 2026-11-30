// The plugin's own parts as a graph layer, for graphify: what the code graph can't see, read from the plugin as it
// runs (in the tests' stand-in for Obsidian, so nothing opens) and from its styles.
//
//   node tools/plugin-graph.mjs [out]      writes graphify-out/plugin-layer.json (or out)
//
// Nodes: each feature (by its title), command (by its name), setting, view, style part, dr- class, --dr- variable
// and glyph. Links: a feature implemented_by its class, provides_command, switched_by its setting; a module
// reads_setting, defines_view, uses_class, uses_glyph; a command shows_glyph; a style part styles a class,
// defines_css_var and uses_css_var. A link to code names it as code:<path> (its file) or code:<path>#<name> (a
// class in it): graphify-out/rebuild.py and the obsidian-graphify skill's link-plugin.mjs give it the code graph's id.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createGraph, id } from '../.claude/skills/obsidian-graphify/scripts/graph.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(root, process.argv[2] || 'graphify-out/plugin-layer.json');
const rel = (f) => path.relative(root, f).split(path.sep).join('/');
const walk = (dir, ext) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const f = path.join(dir, d.name);
  return d.isDirectory() ? walk(f, ext) : f.endsWith(ext) ? [f] : [];
});
const lineOf = (text, at) => `L${text.slice(0, at).split('\n').length}`;

const g = createGraph();
const sources = walk(path.join(root, 'src'), '.js').map((f) => ({ file: rel(f), text: fs.readFileSync(f, 'utf8') }));
const code = (file, name) => `code:${file}${name ? `#${name}` : ''}`;

// The plugin as it runs: its features, their commands, its settings and views.
const require = createRequire(import.meta.url);
const { world } = require('../tests/harness.js');
const w = await world({});
const { plugin, app, dr } = w;
const classFile = new Map();
for (const s of sources) for (const m of s.text.matchAll(/export class (\w+) extends Feature\b/g)) classFile.set(m[1], { file: s.file, at: lineOf(s.text, m.index) });

const settingNode = (key) => g.node(id('dr_setting', key), key, 'dr-setting', 'src/core/settings.js', {
  default: JSON.stringify(dr.DEFAULTS[key]).slice(0, 80), pathKeyed: dr.PATH_KEYED.includes(key),
});
Object.keys(dr.DEFAULTS).forEach(settingNode);

const glyphs = new Set(fs.readdirSync(path.join(root, 'assets/icons/actions')).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)));
const glyphNode = (name) => g.node(id('dr_glyph', name), name, 'dr-glyph', `assets/icons/actions/${name}.svg`);
glyphs.forEach(glyphNode);

for (const f of plugin.features) {
  const C = f.constructor;
  const where = classFile.get(C.name);
  if (!where) continue;
  const fid = g.node(id('dr_feature', C.name), C.title || C.name, 'dr-feature', where.file, { section: C.section || null, about: C.about || null, class: C.name });
  g.link(fid, code(where.file, C.name), 'implemented_by', where.file, 'EXTRACTED', { source_location: where.at });
  if (C.key) g.link(fid, settingNode(C.key), 'switched_by', where.file, 'EXTRACTED', { source_location: where.at });
  const actions = typeof f.actions === 'function' ? f.actions() || [] : [];
  for (const a of actions) {
    if (!a || !a.id) continue;
    const at = where && (() => { const s = sources.find((x) => x.file === where.file); const i = s.text.indexOf(`'${a.id}'`); return i >= 0 ? lineOf(s.text, i) : where.at; })();
    const cid = g.node(id('dr_command', a.id), a.name || a.id, 'dr-command', where.file, { commandId: `design-redux:${a.id}`, on: a.on || null, menu: a.menu !== false, palette: a.palette !== false });
    g.link(fid, cid, 'provides_command', where.file, 'EXTRACTED', { source_location: at });
    if (a.glyph && glyphs.has(a.glyph)) g.link(cid, glyphNode(a.glyph), 'shows_glyph', where.file, 'EXTRACTED', { source_location: at });
  }
}

for (const type of Object.keys(app.viewRegistry).filter((t) => t.startsWith('design-redux'))) {
  const vid = g.node(id('dr_view', type), type, 'dr-view', null);
  for (const s of sources) {
    const i = s.text.indexOf(`'${type}'`);
    if (i >= 0) g.link(code(s.file), vid, 'defines_view', s.file, 'EXTRACTED', { source_location: lineOf(s.text, i) });
  }
}

// What each module reads, draws with and is drawn by.
const keys = Object.keys(dr.DEFAULTS);
for (const s of sources) {
  for (const key of keys) {
    const m = new RegExp(`settings(?:\\.${key}\\b|\\[\\s*['"]${key}['"]\\s*\\])`).exec(s.text);
    if (m) g.link(code(s.file), id('dr_setting', key), 'reads_setting', s.file, 'EXTRACTED', { source_location: lineOf(s.text, m.index) });
  }
  for (const m of s.text.matchAll(/['"`\s.](dr-[a-z0-9]+(?:-[a-z0-9]+)*)(?=['"`\s.,:[)\]])/g)) {
    const name = m[1];
    if (name === 'dr-region' || name.endsWith('-')) continue;
    g.node(id('dr_class', name), `.${name}`, 'dr-class', null);
    g.link(code(s.file), id('dr_class', name), 'uses_class', s.file, 'EXTRACTED', { source_location: lineOf(s.text, m.index) });
  }
  for (const m of s.text.matchAll(/glyph\(\s*[\w.]+\s*,\s*['"]([a-z-]+)['"]|glyph:\s*['"]([a-z-]+)['"]/g)) {
    const name = m[1] || m[2];
    if (glyphs.has(name)) g.link(code(s.file), id('dr_glyph', name), 'uses_glyph', s.file, 'EXTRACTED', { source_location: lineOf(s.text, m.index) });
  }
}

// The styles: each part, the plugin's classes it styles, the variables it sets and reads.
for (const f of fs.readdirSync(path.join(root, 'styles')).filter((x) => x.endsWith('.css')).sort()) {
  const file = `styles/${f}`;
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const title = (/\/\*\s*([^*\n][^\n]*?)\s*(?:\*\/|\n)/.exec(text) || [])[1] || null;
  const pid = g.node(id('plugin_file', file), f, 'plugin-file', file, { title });
  for (const rule of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const at = lineOf(bare, rule.index + rule[1].search(/\S/));
    for (const m of rule[1].matchAll(/\.(dr-[a-z0-9]+(?:-[a-z0-9]+)*)/g)) {
      g.node(id('dr_class', m[1]), `.${m[1]}`, 'dr-class', null);
      g.link(pid, id('dr_class', m[1]), 'styles', file, 'EXTRACTED', { source_location: at });
    }
    for (const m of rule[2].matchAll(/(--dr-[a-z0-9-]+)\s*:/g)) {
      g.node(id('dr_css_var', m[1]), m[1], 'dr-css-var', null);
      g.link(pid, id('dr_css_var', m[1]), 'defines_css_var', file, 'EXTRACTED', { source_location: at });
    }
    for (const m of rule[2].matchAll(/var\(\s*(--dr-[a-z0-9-]+)/g)) {
      g.node(id('dr_css_var', m[1]), m[1], 'dr-css-var', null);
      g.link(pid, id('dr_css_var', m[1]), 'uses_css_var', file, 'EXTRACTED', { source_location: at });
    }
  }
}

const json = g.toJSON({ name: 'Design Redux: its parts' });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(json));
const count = (k) => json.nodes.filter((n) => n.metadata && n.metadata.kind === k).length;
console.log(`plugin layer: ${count('dr-feature')} features, ${count('dr-command')} commands, ${count('dr-setting')} settings, ${count('dr-view')} views, `
  + `${count('plugin-file')} style parts, ${count('dr-class')} classes, ${count('dr-css-var')} variables, ${count('dr-glyph')} glyphs; ${json.links.length} links → ${rel(out)}`);
process.exit(0);
