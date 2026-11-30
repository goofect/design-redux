// Starts a real Obsidian (wdio-obsidian-service), makes every component it can exist, runs
// scripts/extract-live.js inside it, and writes the live components as graphify JSON to
// <OBSIDIAN_GRAPH_OUT or obsidian-graph>/live.json. browser and expect are WebdriverIO's globals.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.env.OBSIDIAN_GRAPH_OUT || 'obsidian-graph');
const source = fs.readFileSync(path.join(here, '..', 'scripts', 'extract-live.js'), 'utf8');

// Each step runs inside Obsidian, so it is sent as its own source: no closures.

// Every core plugin on (this is a throwaway vault), so each one's commands, views and events
// exist. Returns the ones on by default.
async function enableCorePlugins({ app }) {
  const all = app.internalPlugins?.plugins ?? {};
  const before = Object.keys(all).filter((id) => all[id].enabled);
  for (const p of Object.values(all))
    if (!p.enabled && typeof p.enable === 'function') { try { await p.enable(true); } catch { /* one that needs an account */ } }
  return before;
}

// Each kind of file opened, and every view that needs none, then a note in front.
async function openEveryView({ app }) {
  const settle = () => new Promise((r) => setTimeout(r, 150));
  const files = app.vault.getFiles();
  for (const ext of ['md', 'canvas', 'base', 'png', 'pdf', 'wav']) {
    const file = files.find((f) => f.extension === ext);
    if (file) { try { await app.workspace.getLeaf('tab').openFile(file); } catch { /* skip */ } await settle(); }
  }
  const byFile = new Set(Object.values(app.viewRegistry.typeByExtension ?? {}));
  for (const type of Object.keys(app.viewRegistry.viewByType ?? {})) {
    if (byFile.has(type) || type === 'empty' || app.workspace.getLeavesOfType(type).length) continue;
    try { await app.workspace.getLeaf('tab').setViewState({ type, active: false }); } catch { /* skip */ }
    await settle();
  }
  const md = files.find((f) => f.extension === 'md');
  if (md) await app.workspace.getLeaf('tab').openFile(md);
  await settle();
}

// Before anything else: every event fired (on which object), every menu shown (with its items)
// and every modal opened is recorded in window.__obsidianGraphifyTrace for the extractor's
// section 11, which puts the prototypes back.
async function startTrace({ obsidian }) {
  const t = window.__obsidianGraphifyTrace = { emitted: new Map(), menus: [], modals: [], open: [], openMenus: [], step: null, lastMenuEvent: null };
  const { Events, Menu, Modal } = obsidian;
  const trigger = Events.prototype.trigger;
  const show = Menu.prototype.showAtPosition;
  const open = Modal.prototype.open;
  Events.prototype.trigger = function (name, ...args) {
    if (typeof name === 'string') {
      if (!t.emitted.has(this)) t.emitted.set(this, new Map());
      const seen = t.emitted.get(this);
      seen.set(name, (seen.get(name) ?? 0) + 1);
      if (/menu$/.test(name)) t.lastMenuEvent = name;
    }
    return trigger.call(this, name, ...args);
  };
  const iconOf = (el) => [...(el?.querySelector('svg')?.classList ?? [])].find((c) => c !== 'svg-icon') ?? null;
  Menu.prototype.showAtPosition = function (...a) {
    t.menus.push({ event: t.lastMenuEvent, step: t.step, items: (this.items ?? []).map((i) => ({ title: i.titleEl?.textContent?.trim() || null, section: i.section ?? null, icon: iconOf(i.iconEl) })) });
    t.lastMenuEvent = null;
    t.openMenus.push(this);
    return show.apply(this, a);
  };
  Modal.prototype.open = function (...a) {
    t.modals.push({ modal: this, step: t.step });
    t.open.push(this);
    return open.apply(this, a);
  };
  t.restore = () => { Events.prototype.trigger = trigger; Menu.prototype.showAtPosition = show; Modal.prototype.open = open; };
}

// What exists only while it is open: menus, modals, suggestions, popovers, notices, the find
// bar. Each step opens one and has the extractor keep a snapshot of the DOM; closeTransient
// shuts it. A command that isn't there does nothing.
const TRANSIENT = [
  'file-menu', 'files-menu', 'editor-menu', 'tab-menu', 'link-suggest', 'tag-suggest', 'hover-preview', 'notice',
  'command-palette:open', 'switcher:open', 'file-recovery:open', 'workspaces:open-modal', 'templates:insert-template',
  'note-composer:merge-file', 'file-explorer:move-file', 'workspace:export-pdf', 'editor:open-search',
  'editor:open-search-replace', 'markdown:add-metadata-property', 'bookmarks:bookmark-current-view',
];
async function openTransient({ app, obsidian }, step, src) {
  const t = window.__obsidianGraphifyTrace;
  t.step = step;
  const settle = (ms) => new Promise((r) => setTimeout(r, ms));
  const md = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
  const files = app.vault.getMarkdownFiles();
  const menu = (event, ...args) => { const m = new obsidian.Menu(); app.workspace.trigger(event, m, ...args); m.showAtPosition({ x: 200, y: 200 }); };
  const type = (text) => {
    if (!md) return;
    t.text = md.editor.getValue();
    md.editor.setCursor(md.editor.lastLine(), md.editor.getLine(md.editor.lastLine()).length);
    md.editor.replaceSelection(text);
  };
  try {
    switch (step) {
      case 'file-menu': menu('file-menu', files[0], 'file-explorer'); break;
      case 'files-menu': menu('files-menu', files.slice(0, 2), 'file-explorer'); break;
      case 'editor-menu': if (md) menu('editor-menu', md.editor, md); break;
      case 'tab-menu': document.querySelector('.workspace-tab-header')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 })); break;
      case 'link-suggest': type('\n[['); break;
      case 'tag-suggest': type('\n#t'); break;
      case 'hover-preview':
        if (md) app.workspace.trigger('hover-link', { event: new MouseEvent('mouseover', { clientX: 300, clientY: 300 }), source: 'editor', hoverParent: md, targetEl: md.contentEl, linktext: files[1]?.basename ?? '', sourcePath: md.file?.path ?? '' });
        await settle(900);
        break;
      case 'notice': new obsidian.Notice('graphify'); break;
      default: app.commands.executeCommandById(step);
    }
  } catch { /* a step that can't run here */ }
  await settle(300);
  // The snapshot in this same call: a menu or suggestion closes once the driver moves on.
  await new (async () => {}).constructor('app', 'obsidian', 'options', src)(app, obsidian, { snapshot: step, content: true });
}

async function closeTransient({ app, obsidian }) {
  const t = window.__obsidianGraphifyTrace;
  for (const m of t.open.splice(0)) { try { m.close(); } catch { /* gone */ } }
  for (const m of t.openMenus.splice(0)) { try { m.hide(); } catch { /* gone */ } }
  try { app.workspace.editorSuggest?.currentSuggest?.close(); } catch { /* none */ }
  const md = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
  if (md && t.text != null) md.editor.setValue(t.text);
  t.text = null;
  t.step = null;
  await new Promise((r) => setTimeout(r, 100));
}

// Settings open and every tab visited, so each tab's components exist for the census; each
// tab's rows (name, description, the control it has) are kept for the extractor's section 12,
// and its DOM as a snapshot.
// The hotkeys tab is left out: its rows are the commands.
async function visitSettings({ app, obsidian }, src) {
  const settle = () => new Promise((r) => setTimeout(r, 100));
  if (typeof app.setting?.open !== 'function') return;
  if (window.__obsidianGraphifyTrace) window.__obsidianGraphifyTrace.step = 'settings';
  const rows = window.__obsidianGraphifySettings = {};
  const controlOf = (c) => !c ? null
    : c.querySelector('.checkbox-container') ? 'toggle' : c.querySelector('select') ? 'dropdown'
    : c.querySelector('input[type=range]') ? 'slider' : c.querySelector('input[type=color]') ? 'color'
    : c.querySelector('textarea') ? 'text-area' : c.querySelector('input') ? 'text'
    : c.querySelector('button, .clickable-icon') ? 'button' : null;
  app.setting.open();
  await settle();
  for (const tab of [...(app.setting.settingTabs ?? []), ...(app.setting.pluginTabs ?? [])]) {
    if (!tab?.id) continue;
    try { app.setting.openTabById(tab.id); } catch { /* skip */ }
    await settle();
    await new (async () => {}).constructor('app', 'obsidian', 'options', src)(app, obsidian, { snapshot: `settings: ${tab.id}`, content: true });
    if (tab.id === 'hotkeys' || !tab.containerEl) continue;
    rows[tab.id] = [...tab.containerEl.querySelectorAll('.setting-item')].slice(0, 200).map((row) => ({
      name: row.querySelector('.setting-item-name')?.textContent?.trim() || null,
      desc: row.querySelector('.setting-item-description')?.textContent?.trim().slice(0, 160) || null,
      heading: row.classList.contains('setting-item-heading'),
      control: controlOf(row.querySelector('.setting-item-control')),
    })).filter((r) => r.name);
  }
  if (window.__obsidianGraphifyTrace) window.__obsidianGraphifyTrace.step = null;    // left open: the census counts its parts
}

// The note in front again, so the editor's parts are the extractor's to read.
async function frontNote({ app }) {
  const md = app.vault.getMarkdownFiles().find((f) => f.basename === 'Syntax') ?? app.vault.getMarkdownFiles()[0];
  if (md) await app.workspace.getLeaf('tab').openFile(md);
  await new Promise((r) => setTimeout(r, 300));
}

// The extractor, as an async function's body. Returned as text: WebDriver's own
// serialisation drops some values of a graph this size.
function extract({ app, obsidian }, src, options) {
  return (async () => JSON.stringify(await new (async () => {}).constructor('app', 'obsidian', 'options', src)(app, obsidian, options)))();
}

describe('Obsidian components', function () {
  it('extracts the live app', async function () {
    await browser.setTimeout({ script: 600000 });         // the census scans the heap once per root class
    await browser.executeObsidian(({ app }) => new Promise((r) => app.workspace.onLayoutReady(r)));
    await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.metadataCache.inProgressTaskCount === 0), { timeout: 60000 });
    await browser.executeObsidian(startTrace);
    const defaultEnabled = await browser.executeObsidian(enableCorePlugins);
    await browser.executeObsidian(openEveryView);
    for (const step of TRANSIENT) {
      await browser.executeObsidian(openTransient, step, source);
      await browser.executeObsidian(closeTransient);
    }
    await browser.executeObsidian(visitSettings, source);
    await browser.executeObsidian(frontNote);
    const options = { depth: Number(process.env.OBSIDIAN_GRAPH_DEPTH || 2), defaultEnabled, content: true };
    const graph = JSON.parse(await browser.executeObsidian(extract, source, options));
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'live.json'), JSON.stringify(graph, null, 1));
    const { census, trace, settingsRows, cmPlugins, snapshots, counts } = graph.inventory;
    console.log(`live.json: ${graph.nodes.length} nodes, ${graph.links.length} links`, JSON.stringify({ census, trace, settingsRows, cmPlugins, snapshots: snapshots.length }), JSON.stringify(counts));
    expect(graph.nodes.length).toBeGreaterThan(500);
  });
});
