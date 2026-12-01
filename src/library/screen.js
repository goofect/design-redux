/* ------------------------------------------------------------------ */
/* The library screen: one place, one view of it                       */
/*                                                                     */
/* The sidebar is a pane with no head holding the vault's folders as  */
/* a tree. The browse view is a place you are in (`at`), headed by the */
/* path to it, grey words and its own name ink, then its notes in      */
/* rows; the vault's own is the index. No buttons at rest; search is a */
/* command. Drawing reads the index and nothing else, and is put off   */
/* to one turn however many things changed at once.                    */
/* ------------------------------------------------------------------ */

import { Keymap, TFile, TFolder } from 'obsidian';
import { clear, el, menuSubject, nameRegion } from '../core/dom.js';
import { headRow } from '../ui/head.js';
import { rove } from '../ui/keys.js';
import { drawFolderPage, drawIndex } from './contents.js';
import { folderMenu, noteMenu, showMenu } from './menus.js';
import { drawFiltered, isFiltering } from './filters.js';
import { enableDrop, entryAt } from './drop.js';
import { drawSearch } from './search.js';
import { drawTree } from './tree.js';

export class LibraryScreen {
  /** `opts`: { wide (the page, not the sidebar), onGo(folder) }. */
  constructor(plugin, host, opts = {}) {
    this.plugin = plugin;
    this.host = host;
    this.opts = opts;
    this.at = '/';
    this.past = [];
    this.ahead = [];
    this.scrolls = new Map();
    this.query = null;
    this.filter = null;
    this.filterName = null;
    this.pending = false;
    this.stops = [];
    host.classList.add('dr', 'dr-library');
  }

  get app() {
    return this.plugin.app;
  }

  /** The folder being shown: the vault itself when the one remembered is gone. */
  folder() {
    const f = this.app.vault.getAbstractFileByPath(this.at);
    return f instanceof TFolder ? f : this.app.vault.getRoot();
  }

  /** Goes into a folder (or back out to the vault with null). */
  go(folder, quiet) {
    const path = folder ? folder.path : '/';
    if (path === this.at) return;
    this.remember();
    if (!quiet) {
      this.past.push(this.at);
      this.ahead.length = 0;
    }
    this.at = path;
    this.query = null;
    if (this.opts.onGo) this.opts.onGo(this.folder());
    this.draw();
  }

  /** Shows the notes a filter lets through in place of the folder; null puts the folder back. */
  setFilter(filter, name) {
    this.filter = isFiltering(filter) ? filter : null;
    this.filterName = this.filter ? name || null : null;
    this.query = null;
    this.draw();
  }

  back() {
    if (this.query !== null) return void this.search(null);
    if (this.filter) return void this.setFilter(null);
    if (this.past.length) {
      this.ahead.push(this.at);
      return this.go(this.app.vault.getAbstractFileByPath(this.past.pop()), true);
    }
    const here = this.folder();
    if (here.path !== '/') this.go(here.parent && here.parent.path !== '/' ? here.parent : null, true);
  }

  forward() {
    if (!this.ahead.length) return;
    this.past.push(this.at);
    this.go(this.app.vault.getAbstractFileByPath(this.ahead.pop()), true);
  }

  /** Opens or closes the search: a string (even empty) shows it, null puts the folder back. */
  search(query) {
    this.query = query;
    this.draw();
    if (query !== null && this.searchInput) this.searchInput.focus();
  }

  /** Opens a note: in the page, or in a new tab with the modifier held. */
  openNote(file, event, subpath) {
    if (!(file instanceof TFile)) return;
    const leaf = this.app.workspace.getLeaf(event && Keymap.isModEvent(event) ? 'tab' : false);
    return leaf.openFile(file, subpath ? { eState: { subpath } } : undefined);
  }

  pick(entry) {
    this.plugin.selection.pick(entry);
  }

  /** The note open in the page, if it is one. */
  openFile() {
    const file = this.app.workspace.getActiveFile();
    return file instanceof TFile ? file : null;
  }

  remember() {
    if (this.body) this.scrolls.set(this.at, this.body.scrollTop);
  }

  /** Asks for a redraw; many asks in one turn are one redraw. */
  /** Walks the sidebar to the level `entry` stands in, its row in focus. */
  reveal(entry) {
    const parent = entry.parent;
    this.sideAt = parent && parent.path !== '/' ? parent.path : '/';
    this.sideIn = false;
    this.sideFilter = null;
    this.sideReveal = true;
    this.sideFocus = entry.path;
    this.refresh();
  }

  refresh() {
    if (this.pending) return;
    this.pending = true;
    Promise.resolve().then(() => {
      this.pending = false;
      if (this.host.isConnected) this.draw();
    });
  }

  draw() {
    const host = this.host;
    const hadFocus = host.contains(host.ownerDocument.activeElement) ? host.ownerDocument.activeElement.dataset.path : undefined;
    this.stops.splice(0).forEach((stop) => stop());
    clear(host);
    const folder = this.folder();
    const top = folder.path === '/' && !this.filter;
    const side = !this.opts.wide;
    // The head: the pane's name, a label, only over search and a filter's notes.
    const name = this.query !== null ? 'Search' : this.filter ? this.filterName || 'Filtered' : top ? 'Index' : folder.name;
    // The sidebar is the library's navigation; the page is the library's main matter. Named by unseen words, not an
    // aria-label, over which Obsidian would draw a tooltip.
    const pane = el(host, side ? 'nav' : 'main', 'dr-pane');
    // The sidebar has no head: its folders are it (Obsidian's settings are Cmd-, and the palette's). A folder's page has
    // none either: its path says where it is.
    if (!side && (this.query !== null || this.filter)) headRow(pane, { label: name });
    this.body = el(pane, 'div', 'dr-library-body');
    if (this.query !== null) drawSearch(this, this.body);
    else if (side) drawTree(this, this.body);
    else if (this.filter) drawFiltered(this, this.body);
    else if (top) drawIndex(this, this.body);
    else drawFolderPage(this, this.body, folder);
    this.body.addEventListener('contextmenu', (e) => this.menuFor(e));
    this.body.addEventListener('keydown', (e) => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) this.menuFor(e);
      else if (e.key === 'Backspace' && e.target.tagName !== 'INPUT') this.back();
    });
    nameRegion(pane, side ? 'Library' : name);
    enableDrop(this, this.body);
    if (this.menuOn) this.rowsOf(this.menuOn).forEach((node) => node.classList.add('dr-menu-subject'));
    this.keepPlace(hadFocus);
  }

  /** The rows drawn for a path. */
  rowsOf(path) {
    return Array.from(this.host.querySelectorAll('.dr-row[data-path]')).filter((node) => node.dataset.path === path);
  }

  /** One Tab stop a list in what was drawn; `selector` is what the arrows move among. */
  roving(container, selector, columns) {
    this.stops.push(rove(container, selector, { columns, jump: true }));
  }

  /** After a draw: what is open or picked is brought into sight; failing that, where the list was left. */
  keepPlace(focusPath) {
    const body = this.body;
    const find = (path) => (path == null ? null : Array.from(body.querySelectorAll('[data-path]')).find((n) => n.dataset.path === path));
    const open = this.openFile();
    const marked = find(focusPath) || find(this.plugin.selection.path) || (open ? find(open.path) : null);
    const kept = this.scrolls.get(this.at);
    if (kept != null) body.scrollTop = kept;
    else if (marked && typeof marked.scrollIntoView === 'function') marked.scrollIntoView({ block: 'nearest' });
    if (focusPath !== undefined && marked) marked.focus();
  }

  menuFor(event) {
    const [, entry] = entryAt(this.app, event.target);
    if (!entry) return;
    event.preventDefault();
    this.pick(entry);
    const menu = entry instanceof TFolder ? folderMenu(this.plugin, entry, this) : noteMenu(this.plugin, entry);
    // Its subject marked by its path: picking it draws the lists again, and every drawing marks it while the menu is open.
    this.menuOn = entry.path;
    menuSubject(menu, this.host.ownerDocument, () => this.rowsOf(entry.path), () => { if (this.menuOn === entry.path) this.menuOn = null; });
    showMenu(menu, event);
  }
}
