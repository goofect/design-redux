// Runs inside a live Obsidian as the body of `async (app, obsidian, options) => { … }` and
// returns its components as graphify node-link JSON ({ nodes, links, inventory }).
// ci/extract.e2e.mjs runs it through WebdriverIO; it also works pasted into
// DevTools as `await (async function (app, obsidian, options) { … })(app, require('obsidian'), {})`.
// options: depth (the object walk, default 2), domDepth (default 16), census (false: no
// developer mode), defaultEnabled (the core plugins on by default, to record), content (true:
// walk the classes inside the person's notes too; only in a throwaway vault), snapshot (a
// step's name: only keep the DOM's regions now, for the final run to join).
//
// Ids follow graphify's code ids for obsidian.d.ts (obsidian_d_<class>[_<method>]), so
// public classes and methods merge with a code graph of the typings; everything only the
// running app has is under obsidian_rt_*, obsidian_internal_*, obsidian_core_plugin_*, …
// The sections run in order at the bottom; each adds to one graph.

// ---- The graph -------------------------------------------------------------------------------
const SOURCE = 'obsidian-runtime';
const nodes = new Map();
const links = [];
const linked = new Set();
const id = (...parts) => parts.join('_').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const short = (v) => { try { const s = JSON.stringify(v); return s && s.length > 120 ? `${s.slice(0, 117)}…` : s; } catch { return String(v); } };

// A node is made once; a later call adds to its metadata.
function node(nid, label, kind, metadata = {}) {
  if (!nodes.has(nid)) nodes.set(nid, { id: nid, label, file_type: 'code', source_file: SOURCE, source_location: kind, type: kind, metadata: { kind, ...metadata } });
  else Object.assign(nodes.get(nid).metadata, metadata);
  return nid;
}
function link(source, target, relation, confidence = 'EXTRACTED') {
  const key = `${source}|${relation}|${target}`;
  if (source === target || linked.has(key)) return;
  linked.add(key);
  links.push({ source, target, relation, confidence, source_file: SOURCE, weight: 1 });
}

// ---- What every section shares ---------------------------------------------------------------
const MODULE = node('obsidian_module', 'obsidian (module)', 'module');
const publicName = new Map();                             // exported constructor → its name
const isPublic = (ctor) => publicName.has(ctor);
const publicId = (ctor) => id('obsidian_d', publicName.get(ctor));
const internalClass = new Map();                          // internal constructor → its node (the walk's, then the census's)
const corePlugins = app.internalPlugins?.plugins ?? {};
const isFile = (o) => !!obsidian.TAbstractFile && o instanceof obsidian.TAbstractFile; // the person's, not Obsidian's
const isDom = (v) => v instanceof Node || v instanceof Window || (typeof v === 'object' && v && 'nodeType' in v && 'ownerDocument' in v);
const notAnObject = (v) => !v || typeof v !== 'object' || isDom(v) || ArrayBuffer.isView(v);
const keysOf = (o) => (o instanceof Map ? [...o.keys()] : o && typeof o === 'object' ? Object.keys(o) : []);

const methodsOf = (proto) => Object.getOwnPropertyNames(proto).filter((m) => {
  if (m === 'constructor') return false;
  const d = Object.getOwnPropertyDescriptor(proto, m);
  return d && typeof d.value === 'function';
});
// The methods an object's classes declare below its nearest public class: no typing has them.
const internalMethodsOf = (obj) => {
  const found = new Set();
  for (let p = Object.getPrototypeOf(obj); p && p !== Object.prototype && !isPublic(p.constructor); p = Object.getPrototypeOf(p))
    methodsOf(p).forEach((m) => found.add(m));
  return found;
};
// The nearest public class in an object's prototype chain, and its own class when that is internal.
function classOf(obj) {
  let proto = Object.getPrototypeOf(obj);
  const own = proto && proto.constructor;
  while (proto && proto !== Object.prototype) {
    if (isPublic(proto.constructor)) return { pub: proto.constructor, internal: proto.constructor !== own ? own : null };
    proto = Object.getPrototypeOf(proto);
  }
  return { pub: null, internal: own && own !== Object ? own : null };
}

// A runtime object's id, from its path: unique even when two paths normalise alike.
const idOfPath = new Map();
const pathOfId = new Map();
const rt = (path) => {
  if (idOfPath.has(path)) return idOfPath.get(path);
  let nid = id('obsidian_rt', path);
  for (let n = 2; pathOfId.has(nid) && pathOfId.get(nid) !== path; n++) nid = `${id('obsidian_rt', path)}_${n}`;
  pathOfId.set(nid, path);
  idOfPath.set(path, nid);
  return nid;
};
const rtNode = (path) => node(rt(path), path, 'runtime-object');
const viewNode = (type) => node(id('obsidian_view', type), `${type} (view)`, 'view-type');

// ---- 1. The public API: every export of the obsidian module ----------------------------------
function publicClass(name, ctor) {
  const cid = node(id('obsidian_d', name), name, 'public-class');
  link(MODULE, cid, 'exports');
  for (const m of methodsOf(ctor.prototype)) link(cid, node(id('obsidian_d', name, m), `.${m}()`, 'method'), 'method');
  // Getters and setters on the prototype, and the class's own static methods.
  for (const m of Object.getOwnPropertyNames(ctor.prototype)) {
    const d = Object.getOwnPropertyDescriptor(ctor.prototype, m);
    if (d && (d.get || d.set)) link(cid, node(id('obsidian_d', name, m), `.${m}`, 'property', { get: !!d.get, set: !!d.set }), 'property');
  }
  for (const m of Object.getOwnPropertyNames(ctor)) {
    if (/^(length|name|prototype|arguments|caller)$/.test(m)) continue;
    const d = Object.getOwnPropertyDescriptor(ctor, m);
    if (d && typeof d.value === 'function') link(cid, node(id('obsidian_d', name, m), `${name}.${m}()`, 'static-method'), 'static_method');
  }
  const parent = Object.getPrototypeOf(ctor);
  if (parent && parent !== Function.prototype)
    link(cid, isPublic(parent) ? publicId(parent) : node(id('obsidian_internal_class', parent.name || 'anonymous', name), `${parent.name || '(anonymous)'} (internal base of ${name})`, 'internal-class'), 'inherits');
}

function publicApi() {
  const exported = Object.getOwnPropertyNames(obsidian).filter((k) => k !== '__esModule' && k !== 'default')
    .map((k) => { try { return [k, obsidian[k]]; } catch { return [k, undefined]; } });
  for (const [name, value] of exported)
    if (typeof value === 'function' && /^[A-Z]/.test(name) && value.prototype && !isPublic(value)) publicName.set(value, name);
  for (const [name, value] of exported) {
    if (publicName.get(value) === name) publicClass(name, value);
    else if (typeof value === 'function') link(MODULE, node(id('obsidian_d', name), `${name}()`, 'public-function'), 'exports');
    else if (value && typeof value === 'object') link(MODULE, node(id('obsidian_d', name), name, 'public-object', { keys: Object.keys(value).slice(0, 40) }), 'exports');
  }
  return exported.length;
}

// ---- 2. The running app: app and the objects it holds ----------------------------------------
// The main services are walked two levels deeper than the rest.
const DEEPER = /^app\.(workspace|vault|metadataCache|internalPlugins|plugins|customCss|setting|metadataTypeManager|viewRegistry|embedRegistry|keymap|hotkeyManager)\b/;
// The vault's own data (keyed by a file path or a file name) is counted, never listed.
// So are content hashes, and the records a service keeps (caches, hotkeys, each settings row).
const dataKey = (k) => typeof k === 'string' && (/[/\\]/.test(k) || /\.[a-z0-9]{1,6}$/i.test(k) || /^[0-9a-f]{32,}$/.test(k));
const DATA = /^(metadataCache|fileCache|resolvedLinks|unresolvedLinks|defaultKeys|customKeys|bakedHotkeys|bakedIds|settingItems|tabNavItems|fileMap|properties)$/;
const isRecord = (x) => { const p = Object.getPrototypeOf(x); return p === Object.prototype || p === null || Array.isArray(x); };
const ITEMS = 40;                                           // a list or map longer than this is counted

// An internal class, once per constructor, named by the first path it was met at.
function walkedClass(ctor, path, pub, methods) {
  if (internalClass.has(ctor)) return internalClass.get(ctor);
  const ic = node(id('obsidian_internal', path), `${path} (internal class)`, 'internal-class', { minified: ctor.name || null, extends: pub ? publicName.get(pub) : null });
  internalClass.set(ctor, ic);
  for (const m of methods) link(ic, node(id(ic, m), `.${m}()`, 'internal-method', { owner: path }), 'method');
  if (pub) link(ic, publicId(pub), 'inherits');
  return ic;
}

// Breadth first from app; returns every Events object met, with its path, for section 5, and
// each object's path, for the run's trace (section 11).
function walkApp() {
  const maxDepth = options.depth ?? 2;
  const limit = (p) => maxDepth + (DEEPER.test(p) ? 2 : 0);
  const pathOf = new WeakMap();                             // object → its first path
  const emitters = [];
  const queue = [['app', app, 0]];
  while (queue.length) {
    const [path, obj, depth] = queue.shift();
    if (pathOf.has(obj) && pathOf.get(obj) !== path) continue;
    pathOf.set(obj, path);
    const { pub, internal } = classOf(obj);
    const own = Object.keys(obj);
    const methods = internalMethodsOf(obj);
    const nid = node(rt(path), path, 'runtime-object', {
      class: pub ? publicName.get(pub) : null,
      internalMethods: [...methods].slice(0, 80),
      fields: own.filter((k) => obj[k] === null || typeof obj[k] !== 'object').slice(0, 60),
    });
    const meta = nodes.get(nid).metadata;
    if (pub) link(nid, publicId(pub), 'instance_of');
    if (internal && methods.size) {
      link(nid, pub ? publicId(pub) : MODULE, 'extends_internally', 'INFERRED');
      link(nid, walkedClass(internal, path, pub, methods), 'instance_of');
    }
    const table = obj._;                                      // an Events object's listeners
    if (table && typeof table === 'object' && !Array.isArray(table) && Object.values(table).every(Array.isArray)) emitters.push([path, obj]);
    if (depth >= limit(path) || isFile(obj)) continue;
    const follow = (v, child) => {
      link(nid, rt(child), 'has');
      if (!pathOf.has(v)) { pathOf.set(v, child); queue.push([child, v, depth + 1]); }
    };
    for (const key of own) {
      const v = obj[key];
      if (key === '_' || notAnObject(v)) continue;           // `_`: read in section 5
      if (depth > 0 && DATA.test(key)) { meta[`${key}.size`] = v.length ?? v.size ?? Object.keys(v).length; continue; }
      if (Array.isArray(v) || v instanceof Map || v instanceof Set) {
        const size = v.length ?? v.size;
        meta[`${key}.size`] = size;
        const items = v instanceof Map ? [...v.entries()] : [...v].map((x, i) => [i, x]);
        if (items.some(([k]) => dataKey(k))) continue;
        // A list's class instances are components, its plain records data; a long list is
        // sampled, one instance of each class.
        const sampled = new Set();
        if (size > ITEMS) meta[`${key}.sampled`] = true;
        for (const [k, x] of items) {
          if (notAnObject(x) || isRecord(x)) continue;
          if (size > ITEMS) { if (sampled.has(x.constructor)) continue; sampled.add(x.constructor); }
          follow(x, pathOf.get(x) ?? (typeof k === 'number' ? `${path}.${key}[${k}]` : `${path}.${key}.${k}`));
        }
        continue;
      }
      const keys = Object.keys(v);
      if (Object.getPrototypeOf(v) === Object.prototype && (keys.length > 150 || keys.some(dataKey))) { meta[`${key}.size`] = keys.length; continue; } // files, caches
      follow(v, pathOf.get(v) ?? `${path}.${key}`);
    }
  }
  return { emitters, pathOf };
}

// ---- 3. Core plugins, community plugins, views and file types --------------------------------
function pluginsAndViews() {
  const views = app.viewRegistry?.viewByType ? Object.keys(app.viewRegistry.viewByType) : [];
  for (const type of views) viewNode(type);
  for (const [ext, type] of Object.entries(app.viewRegistry?.typeByExtension ?? {}))
    link(node(id('obsidian_extension', ext), `.${ext}`, 'file-extension'), viewNode(type), 'opens_in');
  for (const [pid, p] of Object.entries(corePlugins)) {
    const cp = node(id('obsidian_core_plugin', pid), `${pid} (core plugin)`, 'core-plugin', {
      enabled: !!p.enabled, name: p.instance?.name ?? null, description: p.instance?.description ?? null,
      ...(options.defaultEnabled ? { enabledByDefault: options.defaultEnabled.includes(pid) } : {}),
    });
    link(rt('app.internalPlugins'), cp, 'contains');
    for (const type of Object.keys(p.views ?? {})) link(cp, viewNode(type), 'registers_view');
  }
  for (const [pid, m] of Object.entries(app.plugins?.manifests ?? {})) {
    const pl = node(id('obsidian_plugin', pid), `${m.name ?? pid} (plugin)`, 'community-plugin', {
      version: m.version, minAppVersion: m.minAppVersion, enabled: !!app.plugins.enabledPlugins?.has?.(pid),
    });
    link(rt('app.plugins'), pl, 'contains');
    const inst = app.plugins.plugins?.[pid];
    for (const type of views) if (inst && app.viewRegistry.viewByType[type] && String(type).startsWith(pid)) link(pl, id('obsidian_view', type), 'registers_view', 'INFERRED');
  }
}

// ---- 4. Commands, by owner -------------------------------------------------------------------
function commands() {
  for (const [cid, c] of Object.entries(app.commands?.commands ?? {})) {
    const prefix = cid.includes(':') ? cid.slice(0, cid.indexOf(':')) : 'app';
    const owner = corePlugins[prefix] ? id('obsidian_core_plugin', prefix)
      : app.plugins?.manifests?.[prefix] ? id('obsidian_plugin', prefix)
      : node(id('obsidian_command_group', prefix), `${prefix}: (commands)`, 'command-group');
    const hotkeys = app.hotkeyManager?.getDefaultHotkeys?.(cid) ?? app.hotkeyManager?.defaultKeys?.[cid] ?? [];
    const kinds = ['callback', 'checkCallback', 'editorCallback', 'editorCheckCallback'].filter((k) => typeof c[k] === 'function');
    link(owner, node(id('obsidian_command', cid), cid, 'command', { name: c.name, kinds, hotkeys: short(hotkeys) }), 'provides_command');
  }
}

// ---- 5. Events each part listens to now (Events keeps them in `_`) ---------------------------
// Every Events object the walk met, not only the main services.
function events(emitters) {
  for (const [path, em] of emitters) {
    const name = path.replace(/^app\.?/, '') || 'app';
    for (const [ev, handlers] of Object.entries(em._))
      link(rt(path), node(id('obsidian_event', name, ev), `${name}.on('${ev}')`, 'event', { emitter: name, listeners: Array.isArray(handlers) ? handlers.length : null }), 'emits');
  }
}

// ---- 6. Settings (the vault's config, as set now) --------------------------------------------
function settings() {
  for (const [key, value] of Object.entries(app.vault?.config ?? {}))
    link(rt('app.vault'), node(id('obsidian_setting', key), key, 'setting', { value: short(value) }), 'has_setting');
}

// ---- 7. The DOM's regions, and the body's classes --------------------------------------------
// Every element with a class of its own is a region, inside the nearest region above it; an
// element with none is passed through. All of body is walked, so modals, menus, popovers and
// notices are found beside .app-container, and views are walked inside. What the person wrote
// (a note's rendering, the editor's lines) is left out unless options.content (a throwaway
// vault): then its classes, never its text, show the syntax tokens and the editor's parts.
// The run takes a snapshot while a menu, modal or suggestion is open (options.snapshot); those
// regions are kept in the window and join the tree at the end, marked with what opened them.
const DOM_KEY = '__obsidianGraphifyDom';
const PERSONS = '.markdown-preview-sizer, .markdown-rendered, .cm-content, .canvas-node-content';
function dom() {
  const domId = (cls) => id('obsidian_dom', cls);
  const mods = (el) => [...el.classList].filter((c) => /^(mod-|is-)/.test(c)).slice(0, 8);
  const walk = (el, parentCls, depth) => {
    if (depth > (options.domDepth ?? 16)) return;
    for (const child of el.children) {
      const own = [...child.classList].filter((c) => !/^(is-|mod-|svg-icon|lucide)/.test(c));
      const cls = own[0];                                   // the region; its other classes go with it
      for (const c of own) node(domId(c), `.${c}`, 'dom-region', { tag: child.tagName.toLowerCase(), mods: mods(child), ...(options.snapshot ? { openedBy: options.snapshot } : {}) });
      if (cls && parentCls) link(domId(parentCls), domId(cls), 'contains_dom');
      for (const c of own.slice(1)) link(domId(cls), domId(c), 'also_class');
      if (!options.content && child.matches(PERSONS)) continue;
      walk(child, cls ?? parentCls, depth + 1);
    }
  };
  node(domId('body'), 'body', 'dom-region');
  walk(document.body, 'body', 0);
  if (options.snapshot) return;
  for (const cls of document.body.classList) link(domId('body'), node(id('obsidian_body_class', cls), `body.${cls}`, 'body-class'), 'has_class');
  // The regions the run's snapshots found, first met there.
  const kept = window[DOM_KEY];
  for (const n of kept?.nodes ?? []) if (!nodes.has(n.id)) nodes.set(n.id, n);
  for (const e of kept?.links ?? []) link(e.source, e.target, e.relation);
}

// A snapshot: the regions now in the DOM, kept in the window for the final run.
function snapshot() {
  dom();
  const kept = (window[DOM_KEY] ??= { nodes: [], links: [], steps: [] });
  const known = new Set(kept.nodes.map((n) => n.id));
  for (const n of nodes.values()) if (!known.has(n.id)) kept.nodes.push(n);
  kept.links.push(...links);
  kept.steps.push(options.snapshot);
  return { snapshot: options.snapshot, regions: nodes.size };
}

// ---- 8. Command line handlers, and the globals Obsidian adds ---------------------------------
function commandLine() {
  const cli = app.cli?.handlers ?? null;                    // a Map of name → { description, flags, … }
  if (!cli || typeof cli !== 'object') return;
  for (const [name, h] of cli instanceof Map ? cli.entries() : Object.entries(cli))
    link(rt('app.cli'), node(id('obsidian_cli', name), `obsidian ${name}`, 'cli-command', { description: h?.description ?? h?.desc ?? null, flags: h?.flags ? Object.keys(h.flags) : [] }), 'provides_cli');
}

function globals() {
  const frame = document.createElement('iframe');           // a plain window, to tell Obsidian's globals from the browser's
  document.body.appendChild(frame);
  const plain = new Set(Object.getOwnPropertyNames(frame.contentWindow));
  frame.remove();
  for (const key of Object.getOwnPropertyNames(window)) {
    if (plain.has(key) || /^(webkit|on|__|\$)/.test(key) || /^\d/.test(key)) continue;
    link(node('obsidian_window', 'window', 'global-scope'), node(id('obsidian_global', key), `window.${key}`, 'global', { typeof: typeof window[key] }), 'defines_global');
  }
}

// ---- 9. Registries: icons, code block languages, embeds, property types, settings tabs, ribbon --
function registries() {
  const icons = typeof obsidian.getIconIds === 'function' ? obsidian.getIconIds() : [];
  if (icons.length) {
    const set = node('obsidian_icons', 'icons (getIconIds)', 'icon-set', { count: icons.length });
    link(MODULE, set, 'contains');
    for (const icon of icons) link(set, node(id('obsidian_icon', icon), `icon: ${icon}`, 'icon'), 'has_icon');
  }
  const renderer = obsidian.MarkdownPreviewRenderer;
  const RENDERER = id('obsidian_d', 'MarkdownPreviewRenderer');
  for (const lang of keysOf(renderer?.codeBlockPostProcessors))
    link(RENDERER, node(id('obsidian_code_block', lang), `\`\`\`${lang}`, 'code-block-language'), 'renders_code_block');
  if (Array.isArray(renderer?.postProcessors)) node(RENDERER, 'MarkdownPreviewRenderer', 'public-class', { postProcessors: renderer.postProcessors.length });
  for (const ext of keysOf(app.embedRegistry?.embedByExtension))
    link(rtNode('app.embedRegistry'), node(id('obsidian_extension', ext), `.${ext}`, 'file-extension'), 'embeds');
  const types = app.metadataTypeManager?.registeredTypeWidgets;
  for (const type of keysOf(types))
    link(rtNode('app.metadataTypeManager'), node(id('obsidian_property_type', type), `${type} (property type)`, 'property-type', { name: types[type]?.name ?? null }), 'registers_type');
  for (const [list, tabs] of [['settingTabs', app.setting?.settingTabs], ['pluginTabs', app.setting?.pluginTabs]])
    for (const tab of Array.isArray(tabs) ? tabs : [])
      if (tab?.id) link(rtNode('app.setting'), node(id('obsidian_settings_tab', tab.id), `${tab.name ?? tab.id} (settings tab)`, 'settings-tab', { id: tab.id, core: list === 'settingTabs' }), 'has_tab');
  for (const side of ['leftRibbon', 'rightRibbon'])
    for (const item of app.workspace?.[side]?.items ?? [])
      if (item?.id) link(rtNode(`app.workspace.${side}`), node(id('obsidian_ribbon', item.id), `${item.title ?? item.id} (ribbon)`, 'ribbon-action', { icon: item.icon ?? null }), 'has_action');
}

// ---- 10. Developer mode: every live instance in memory (Chrome DevTools Protocol) ------------
// The walk reaches what `app` holds. The debugger Electron gives each window can ask V8 for
// every object whose prototype chain holds a class (Runtime.queryObjects): views in other
// windows, a plugin's private components, modals made ahead of time, renderers, menus. Each
// public class gets its live count; each class only the census found gets a node, named by
// what it is (a view's type, its element's class), with the methods no typing declares.
const CENSUS_KEY = '__obsidianGraphifyCensus';

// One heap query per root class (one whose parent isn't public): a subclass's instances come
// back with its root's. Returns each instance once, without prototypes or the person's files.
async function queryHeap(send, census) {
  const roots = [...publicName.keys()].filter((c) => !isPublic(Object.getPrototypeOf(c)));
  const started = performance.now();
  window[CENSUS_KEY] = { protos: roots.map((c) => c.prototype), found: [] };
  for (let i = 0; i < roots.length; i++) {
    const proto = await send('Runtime.evaluate', { expression: `window.${CENSUS_KEY}.protos[${i}]` });
    const found = await send('Runtime.queryObjects', { prototypeObjectId: proto.result.objectId });
    await send('Runtime.callFunctionOn', { objectId: found.objects.objectId, functionDeclaration: `function () { window.${CENSUS_KEY}.found[${i}] = this; }` });
  }
  census.queries = roots.length;
  census.ms = Math.round(performance.now() - started);
  const met = new Set();
  for (const list of window[CENSUS_KEY].found)
    for (const o of list ?? [])
      if (!met.has(o) && !isFile(o) && !Object.prototype.hasOwnProperty.call(o, 'constructor')) met.add(o);
  // In a fixed order (the heap's changes from run to run), so the same class gets the same
  // id and name every run: by minified name, then methods, then what the instance is.
  const ofClass = new Map();
  const key = new Map();
  for (const o of met) {
    if (!ofClass.has(o.constructor)) ofClass.set(o.constructor, `${o.constructor?.name ?? ''}|${[...internalMethodsOf(o)].sort().join(',')}`);
    key.set(o, `${ofClass.get(o.constructor)}|${hintOf(o) ?? ''}`);
  }
  return [...met].sort((a, b) => (key.get(a) < key.get(b) ? -1 : key.get(a) > key.get(b) ? 1 : 0));
}

// Each public class's live instances, its subclasses' included.
function countPublic(instances) {
  const live = new Map();
  for (const o of instances)
    for (let p = Object.getPrototypeOf(o); p && p !== Object.prototype; p = Object.getPrototypeOf(p))
      if (isPublic(p.constructor)) live.set(p.constructor, (live.get(p.constructor) ?? 0) + 1);
  for (const [ctor, n] of live) node(publicId(ctor), publicName.get(ctor), 'public-class', { liveInstances: n });
}

// What an instance is, in words: a view's type, its element's class, the field a suggester
// serves, the view it belongs to, its type, or else the first things it holds.
function hintOf(o) {
  try { if (typeof o.getViewType === 'function') return `${o.getViewType()} view`; } catch { /* not yet a view */ }
  for (const k of ['modalEl', 'containerEl', 'contentEl', 'el', 'dom']) {
    const cls = o[k]?.classList && [...o[k].classList].find((c) => !/^(is-|mod-|modal-container|workspace-leaf|view-content)/.test(c));
    if (cls) return cls;
  }
  const input = o.inputEl ?? o.textInputEl;
  const field = input?.closest?.('.setting-item')?.querySelector?.('.setting-item-name')?.textContent?.trim();
  if (field || input?.placeholder) return `suggest for "${(field || input.placeholder).slice(0, 40)}"`;
  try { const t = (o.view ?? o.owner ?? o.parent)?.getViewType?.(); if (t) return `${t} view part`; } catch { /* none */ }
  if (typeof o.type === 'string') return o.type;
  const keys = Object.keys(o).filter((k) => !k.startsWith('_') && typeof o[k] !== 'function').slice(0, 3);
  return keys.length ? `{${keys.join(', ')}}` : null;
}

// An instance's class node: public, the walk's, or a new one the census found.
function censusClass(o) {
  const ctor = o.constructor;
  if (isPublic(ctor)) return publicId(ctor);
  if (internalClass.has(ctor)) return internalClass.get(ctor);
  const { pub } = classOf(o);
  const base = pub ? publicName.get(pub) : 'Object';
  const hint = hintOf(o) ?? ctor.name ?? 'anonymous';
  let nid = id('obsidian_internal', base, hint);
  if (nodes.has(nid)) nid = id(nid, ctor.name || 'x');
  node(nid, `${hint} (internal ${base})`, 'internal-class', { minified: ctor.name || null, extends: base, foundBy: 'census' });
  if (pub) link(nid, id('obsidian_d', base), 'inherits');
  for (const m of internalMethodsOf(o)) link(nid, node(id(nid, m), `.${m}()`, 'internal-method', { owner: hint }), 'method');
  const type = hint.endsWith(' view') ? hint.slice(0, -5) : null;
  if (type && nodes.has(id('obsidian_view', type))) link(nid, id('obsidian_view', type), 'implements_view');
  internalClass.set(ctor, nid);
  return nid;
}

// The scripts, stylesheets and fonts the page loaded (plugins' and themes' included).
async function loadedResources(send, census) {
  const tree = await send('Page.getResourceTree');
  const group = node('obsidian_census', 'Loaded resources', 'resource-group');
  link('obsidian', group, 'has');
  for (const r of (tree.frameTree?.resources ?? []).filter((x) => /Script|Stylesheet|Font/.test(x.type))) {
    const name = decodeURIComponent(r.url.split(/[?#]/)[0].split('/').pop() || r.url);
    link(group, node(id('obsidian_resource', r.type, name), name, 'loaded-resource', { type: r.type.toLowerCase(), url: r.url.replace(/^app:\/\/[^/]+\//, 'app://…/').slice(0, 160), size: r.contentSize ?? null }), 'loads');
    census.resources++;
  }
}

async function developerMode() {
  const census = { attached: false, classes: 0, instances: 0, resources: 0 };
  const dbg = options.census === false ? null : window.electron?.remote?.getCurrentWebContents?.()?.debugger;
  if (!dbg) return census;
  const wasAttached = dbg.isAttached();
  const send = (method, params = {}) => dbg.sendCommand(method, { objectGroup: 'graphify', ...params });
  try {
    if (!wasAttached) dbg.attach('1.3');
    census.attached = true;
    const instances = await queryHeap(send, census);
    countPublic(instances);
    census.instances = instances.length;
    const counts = new Map();                               // class node → instances
    for (const o of instances) {
      const nid = censusClass(o);
      counts.set(nid, (counts.get(nid) ?? 0) + 1);
      for (const child of Array.isArray(o._children) ? o._children : []) // Component's own tree
        if (child && typeof child === 'object') link(nid, censusClass(child), 'contains_component');
    }
    for (const [nid, n] of counts) if (nodes.has(nid)) nodes.get(nid).metadata.liveInstances ??= n;
    census.classes = counts.size;
    await loadedResources(send, census);
  } catch (e) {
    census.error = String(e?.message ?? e).slice(0, 200);
  } finally {
    try { await send('Runtime.releaseObjectGroup'); } catch { /* gone */ }
    if (!wasAttached) try { dbg.detach(); } catch { /* gone */ }
    delete window[CENSUS_KEY];
  }
  return census;
}

// ---- 11. What the run saw happen: events fired, menus shown, modals opened --------------------
// ci/extract.e2e.mjs wraps Events.trigger, Menu.showAtPosition and Modal.open before its steps
// (window.__obsidianGraphifyTrace), so an event no one listens to still has its emitter, and a
// menu its items. An emitter the walk reached is named by its path; else by its class.
const TRACE_KEY = '__obsidianGraphifyTrace';
function traced(pathOf) {
  const t = window[TRACE_KEY];
  if (!t) return { traced: false };
  const eventName = (ev) => node(id('obsidian_event_name', ev), `'${ev}' (event)`, 'event-name');
  let fired = 0;
  for (const [em, names] of t.emitted) {
    const path = pathOf.get(em);
    for (const [ev, n] of names) {
      fired++;
      if (path) {
        const name = path.replace(/^app\.?/, '') || 'app';
        link(rt(path), node(id('obsidian_event', name, ev), `${name}.on('${ev}')`, 'event', { emitter: name, triggered: n }), 'emits');
      } else {
        const { pub } = classOf(em);
        const owner = internalClass.get(em.constructor) ?? (pub ? publicId(pub) : null);
        if (owner) link(owner, eventName(ev), 'triggers', 'INFERRED');
      }
    }
  }
  for (const m of t.menus) {
    const name = m.event ?? m.step ?? 'menu';
    const mid = node(id('obsidian_menu', name), `${name} (menu)`, 'menu', { openedBy: m.step ?? null });
    if (m.event) link(eventName(m.event), mid, 'opens_menu');
    for (const it of m.items) {
      if (!it.title) continue;
      const iid = node(id('obsidian_menu_item', name, it.title), `${it.title} (menu item)`, 'menu-item', { section: it.section, icon: it.icon });
      link(mid, iid, 'has_item');
      if (it.section) link(iid, node(id('obsidian_menu_section', it.section), `${it.section} (menu section)`, 'menu-section'), 'in_section');
      const icon = [it.icon, it.icon?.replace(/^lucide-/, '')].find((x) => x && nodes.has(id('obsidian_icon', x)));
      if (icon) link(iid, id('obsidian_icon', icon), 'uses_icon');
    }
  }
  for (const { modal, step } of t.modals) {
    const cid = censusClass(modal);
    nodes.get(cid).metadata.openedBy ??= step;
    link(cid, id('obsidian_d', 'Modal'), 'inherits');
  }
  t.restore?.();
  return { traced: true, events: fired, menus: t.menus.length, modals: t.modals.length };
}

// ---- 12. Settings rows: each tab's settings, as the run saw them ------------------------------
// The run visits every tab and keeps its rows (name, description, control) in the window.
const SETTINGS_KEY = '__obsidianGraphifySettings';
function settingRows() {
  let count = 0;
  for (const [tab, rows] of Object.entries(window[SETTINGS_KEY] ?? {})) {
    const tid = node(id('obsidian_settings_tab', tab), `${tab} (settings tab)`, 'settings-tab');
    let group = null;
    for (const r of rows) {
      if (r.heading) { group = node(id('obsidian_setting_group', tab, r.name), `${r.name} (settings heading)`, 'setting-heading', { tab }); link(tid, group, 'has_row'); continue; }
      link(group ?? tid, node(id('obsidian_setting_row', tab, r.name), `${r.name} (setting)`, 'setting-row', { tab, control: r.control, description: r.desc }), 'has_row');
      count++;
    }
  }
  return count;
}

// ---- 13. The editor's CodeMirror view plugins (the note in front) -----------------------------
function editorParts() {
  const cm = app.workspace.activeEditor?.editor?.cm;
  if (!cm || !Array.isArray(cm.plugins)) return 0;
  const MD = id('obsidian_d', 'MarkdownView');
  let count = 0;
  for (const p of cm.plugins) {
    const v = p?.value;
    if (!v || typeof v !== 'object') continue;
    const methods = [...internalMethodsOf(v)].filter((m) => !/^(update|destroy|docViewUpdate)$/.test(m));
    const hint = hintOf(v) ?? (methods.length ? methods.slice(0, 3).join(', ') : v.constructor?.name || 'anonymous');
    link(MD, node(id('obsidian_cm_plugin', hint), `${hint} (editor view plugin)`, 'editor-extension', { minified: v.constructor?.name || null, methods: methods.slice(0, 40) }), 'uses_cm_extension');
    count++;
  }
  return count;
}

// ---- The run ---------------------------------------------------------------------------------
if (options.snapshot) return snapshot();
const exported = publicApi();
const { emitters, pathOf } = walkApp();
pluginsAndViews();
commands();
events(emitters);
settings();
dom();
commandLine();
globals();
registries();
const settingsRows = settingRows();
const cmPlugins = editorParts();
const census = await developerMode();
const trace = traced(pathOf);

const inventory = {
  version: obsidian.apiVersion ?? null,
  exports: exported,
  appId: app.appId,
  census,
  trace,
  settingsRows,
  cmPlugins,
  snapshots: window[DOM_KEY]?.steps ?? [],
  counts: [...nodes.values()].reduce((m, n) => ((m[n.type] = (m[n.type] || 0) + 1), m), {}),
};
node('obsidian', `Obsidian ${inventory.version ?? ''}`.trim(), 'app', inventory);
link('obsidian', rt('app'), 'has');
link('obsidian', MODULE, 'exports');
return { directed: true, multigraph: false, graph: { source: 'obsidian-graphify', obsidian: inventory.version }, nodes: [...nodes.values()], links, inventory };
