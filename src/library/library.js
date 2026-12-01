/* ------------------------------------------------------------------ */
/* The library: the feature                                            */
/*                                                                     */
/* Registers the sidebar and the browse view, keeps every open screen  */
/* true to the vault, the pick and the open note, and lists what the   */
/* library can do.                                                     */
/* ------------------------------------------------------------------ */

import { Notice, View } from 'obsidian';
import { Feature } from '../core/feature.js';
import { iconId } from '../core/icons.js';
import { valuesOf } from '../core/notes.js';
import { choose } from '../ui/choose.js';
import { makeFolder } from './menus.js';
import { neighbours } from './order.js';
import { NoteSwipe } from './swipe.js';
import { BROWSE_VIEW, BrowseView, LIBRARY_VIEW, LibraryView, openScreens } from './views.js';

/** Is an element on screen: Obsidian's own isShown() where there is one, else whether it has a box. */
const shown = (el) => !!el && (typeof el.isShown === 'function' ? el.isShown() : !!el.offsetParent);

export class Library extends Feature {
  register() {
    this.registerView(LIBRARY_VIEW, (leaf) => new LibraryView(leaf, this.plugin));
    this.registerView(BROWSE_VIEW, (leaf) => new BrowseView(leaf, this.plugin));
  }

  enable() {
    const ws = this.app.workspace;
    const redraw = () => this.screens().forEach((s) => s.refresh());
    this.redrawOn(ws, ['design-redux:vault', 'design-redux:pick', 'design-redux:settings', 'file-open'], redraw);
    // A folder just made: the sidebar walks to where it stands, its row in focus.
    this.listen(ws, 'design-redux:reveal', (entry) => this.screens().forEach((s) => !s.opts.wide && s.reveal(entry)));
    // A new, empty tab shows the index, where the person asked for it.
    this.listen(ws, 'layout-change', () => this.indexInNewTabs());
    this.listen(ws, 'active-leaf-change', () => this.indexInNewTabs());
    // The tree follows the tab in front in the page: a folder's page or a note brought forward draws it again.
    this.listen(ws, 'active-leaf-change', (leaf) => leaf && leaf.getRoot && leaf.getRoot() === ws.rootSplit && this.screens().filter((s) => !s.opts.wide).forEach((s) => s.refresh()));
    // A note's properties show only in search and a filter's list: the tree and a folder's page are left be while one is typed.
    this.listen(ws, 'design-redux:props', () => this.screens().filter((s) => s.query !== null || s.filter).forEach((s) => s.refresh()));
    const ribbon = this.plugin.addRibbonIcon(iconId('library'), 'Open library', () => this.openSidebar());
    this.add(() => ribbon && ribbon.remove && ribbon.remove());
    // With the look on, Obsidian's tab strip and the sidebars' toggles are hidden, so nothing could bring the
    // library forward again: it is kept the tab the left sidebar shows, from the start and after any layout change.
    this.keepShown();
    this.fitSidebarOnce();
    this.listen(ws, 'layout-change', () => this.keepShown());
    // Two fingers sideways over a page go back and forward through the pages seen in that pane.
    new NoteSwipe(this).start();
  }

  /** Opens the library if it is gone and, with the look on, brings it to the front of the left sidebar. */
  keepShown() {
    if (this.plugin.unloading || this.keeping) return;
    const ws = this.app.workspace;
    // One library: a reload of the plugin can leave a second behind it, which goes.
    const leaves = ws.getLeavesOfType(LIBRARY_VIEW);
    const leaf = leaves.find((l) => shown(l.view && l.view.containerEl)) || leaves[0];
    leaves.filter((l) => l !== leaf).forEach((l) => l.detach());
    const look = this.settings.look !== 'theme';
    if (leaf && (!look || shown(leaf.view && leaf.view.containerEl))) return;
    this.keeping = true;
    const open = leaf ? Promise.resolve(leaf) : this.openSidebar(true);
    open.then((l) => (l && look ? ws.revealLeaf(l) : null)).finally(() => { this.keeping = false; });
  }

  /**
   * The left sidebar made thirty units wide, as the library is drawn, once: for a vault new to the plugin, or one
   * whose settings were written before it (113). After that its width is the person's, dragged where they like.
   */
  fitSidebarOnce() {
    const from = this.plugin.settingsFrom;
    if (from != null && from >= 113) return;
    this.plugin.settingsFrom = 113;
    const side = this.app.workspace.leftSplit;
    if (this.settings.look === 'theme' || !side || typeof side.setSize !== 'function') return;
    side.setSize(240);
    this.app.workspace.requestSaveLayout();
  }

  screens() {
    return Array.from(openScreens);
  }

  /** The screen an action means: the browse view if it has the page, else the sidebar's. */
  activeScreen() {
    const view = this.app.workspace.getActiveViewOfType(View);
    if (view && view.screen) return view.screen;
    return this.screens()[0] || null;
  }

  /** Shows the library in the left sidebar; `quiet` makes it without bringing it forward. */
  async openSidebar(quiet) {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(LIBRARY_VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeftLeaf(false);
      if (!leaf) return null;
      await leaf.setViewState({ type: LIBRARY_VIEW, active: !quiet });
    }
    if (!quiet) ws.revealLeaf(leaf);
    return leaf;
  }

  /** Shows a folder (or the whole vault) in the browse view, in the page. */
  async browse(folder) {
    const ws = this.app.workspace;
    const leaf = ws.getLeavesOfType(BROWSE_VIEW)[0] || ws.getLeaf(false);
    await leaf.setViewState({ type: BROWSE_VIEW, active: true, state: { at: folder ? folder.path : '/' } });
    ws.revealLeaf(leaf);
    return leaf;
  }

  /** The library's page, opened in the vault if it isn't the one in front: its screen. */
  async pageScreen() {
    const active = this.activeScreen();
    if (active && active.opts.wide) return active;
    const leaf = await this.browse(null);
    return (leaf.view && leaf.view.screen) || null;
  }

  /** Asks which property a folder's lists show before each name: one of its form's, or none (its codes, where it has them, unless told none). */
  async besideNames(folder) {
    const kept = (this.settings.besideNames || {})[folder.path];
    const now = kept !== undefined ? kept : this.plugin.index.notes(folder).some((n) => valuesOf(this.plugin.notes.get(n, 'code')).length) ? 'code' : '';
    const keys = this.plugin.index.form(folder).map((f) => f.key);
    const offered = (now ? ['Nothing'] : []).concat(keys.filter((k) => k !== now));
    if (!offered.length) return void new Notice('No property is on most of this folder’s notes yet.');
    const picked = await choose(this.app, offered, { placeholder: `Beside the names in ${folder.path === '/' ? 'the vault' : folder.name}…` });
    if (!picked) return;
    const all = Object.assign({}, this.settings.besideNames);
    all[folder.path] = picked === 'Nothing' ? '' : picked;
    this.settings.besideNames = all;
    await this.plugin.saveSettings();
  }

  /** Every empty tab in the page made the index, where the setting says so. */
  indexInNewTabs() {
    if (!this.settings.newTabIndex) return;
    const ws = this.app.workspace;
    ws.getLeavesOfType('empty').filter((l) => !l.getRoot || l.getRoot() === ws.rootSplit).forEach((leaf) => leaf.setViewState({ type: BROWSE_VIEW, active: leaf === ws.activeLeaf, state: { at: '/' } }));
  }

  /** Steps to the note before or after the open one in its folder. */
  /** Opens the note `by` places from `file` in its folder (-1 the one before, 1 the next), in `leaf` or the active one. */
  step(file, by, leaf) {
    const [previous, next] = neighbours(this.plugin, file);
    const to = by < 0 ? previous : next;
    if (to) (leaf || this.app.workspace.getLeaf(false)).openFile(to);
    return to;
  }

  actions() {
    const screen = () => this.activeScreen();
    return [
      { id: 'open-library', name: 'Open library', run: () => this.openSidebar() },
      { id: 'browse-vault', name: 'Open index', run: () => this.browse(null) },
      // Search fills the sidebar, as the design has it; Escape gives the tree back.
      { id: 'search-library', name: 'Search the library', run: async () => { const leaf = await this.openSidebar(); const screen = leaf && leaf.view && leaf.view.screen; if (screen) screen.search(''); } },
      { id: 'reset-layout', name: 'Put the library back in place', run: async () => {
        this.app.workspace.detachLeavesOfType(LIBRARY_VIEW);
        await this.openSidebar();
      } },
      { id: 'go-back', name: 'Go back', when: () => !!screen(), run: () => screen().back() },
      { id: 'go-forward', name: 'Go forward', when: () => !!screen() && screen().ahead.length > 0, run: () => screen().forward() },
      { id: 'new-note-here', name: 'New note in the current folder', on: 'folder', menu: false, run: (ctx) => this.plugin.files.newNote(ctx.folder) },
      { id: 'new-folder-here', name: 'New folder in the current folder', on: 'folder', menu: false, run: (ctx) => makeFolder(this.plugin, ctx.folder) },
      // On a property's row: the notes that share its value, or the notes beside it that lack it, in the page.
      { id: 'property-notes-with', icon: 'filter', name: 'Notes with this value', on: 'property', palette: false, section: 'view', when: (ctx) => ctx.present && valuesOf(ctx.value).length === 1, run: (ctx) => this.plugin.showFiltered({ prop: `${ctx.key}=${valuesOf(ctx.value)[0]}` }, `${ctx.key}: ${valuesOf(ctx.value)[0]}`) },
      { id: 'property-notes-without', icon: 'filter-x', name: 'Notes here without it', on: 'property', palette: false, section: 'view', run: (ctx) => this.plugin.showFiltered({ folder: ctx.file.parent && ctx.file.parent.path !== '/' ? ctx.file.parent.path : '', prop: `!${ctx.key}` }, `Without ${ctx.key}`) },
      // A folder's notes listed with one of its properties before each name, as a catalogue's codes.
      { id: 'show-beside-names', icon: 'columns-2', name: 'Show a property beside the names…', on: 'folder', group: 'Properties', menu: 'Beside the names…', run: (ctx) => this.besideNames(ctx.folder) },
      { id: 'previous-in-album', name: 'Previous note in folder', on: 'note', menu: false, when: (ctx) => !!neighbours(this.plugin, ctx.file)[0], run: (ctx) => this.step(ctx.file, -1) },
      { id: 'next-in-album', name: 'Next note in folder', on: 'note', menu: false, when: (ctx) => !!neighbours(this.plugin, ctx.file)[1], run: (ctx) => this.step(ctx.file, 1) },
    ];
  }
}
Library.key = 'library';
Library.title = 'Library';
Library.section = 'Library';
Library.about = 'Folders and notes: a tree in the sidebar, the index and a folder\'s notes in the page.';
