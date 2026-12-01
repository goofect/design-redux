/* ------------------------------------------------------------------ */
/* The sidebar: the vault as a tree of its folders and notes           */
/*                                                                     */
/* No head; the vault's folders, then its own notes. One holding more  */
/* (folders or notes) ends in a slash, "Politics/", as a path does.    */
/* The tree follows what is in front in the page: the folder shown     */
/* there, else the open note's. Every folder on the way down to it is  */
/* unfolded, its folders then its notes, as a file tree shows an open  */
/* folder; nothing else is, and there is nothing to open or close.     */
/* Pinned first; grey, the folder in front or the open note ink.       */
/* ------------------------------------------------------------------ */

import { TFile } from 'obsidian';
import { el, nameRegion } from '../core/dom.js';
import { row, rows } from '../ui/row.js';
import { pinnedFirst, shownFolders } from './contents.js';
import { listedNotes } from './order.js';

/**
 * What is in front in the page, the tab last used there: { folder (the one shown, or the open note's; null at the
 * vault's top), shown (the folder is the page's, not a note's), note }.
 */
function inFront(screen) {
  const ws = screen.app.workspace;
  const leaf = typeof ws.getMostRecentLeaf === 'function' ? ws.getMostRecentLeaf(ws.rootSplit) : null;
  const view = leaf ? leaf.view : null;
  if (view && view.screen && view.screen.opts && view.screen.opts.wide) {
    const folder = view.screen.folder();
    return { folder: folder.path === '/' ? null : folder, shown: true, note: null };
  }
  const note = view && view.file instanceof TFile ? view.file : screen.openFile();
  if (note) return { folder: note.parent && note.parent.path !== '/' ? note.parent : null, shown: false, note };
  const open = screen.plugin.selection.folder;
  return { folder: open, shown: !!open, note: null };
}

/** Draws the tree into `host`: the vault's folders and notes, every folder down to the one in front unfolded. */
export function drawTree(screen, host) {
  const plugin = screen.plugin;
  const root = screen.app.vault.getRoot();
  const front = inFront(screen);
  const unfolded = new Set();
  for (let f = front.folder; f && f.path !== '/'; f = f.parent) unfolded.add(f.path);
  const list = rows(host, { outline: true });
  list.classList.add('dr-tree');
  list.setAttribute('role', 'tree');
  nameRegion(list, 'Folders', host);
  const item = (node, depth) => {
    node.classList.add('dr-tree-row');
    node.setAttribute('role', 'treeitem');
    node.setAttribute('aria-level', String(depth + 1));
    node.style.setProperty('--dr-depth', String(depth));
    return node;
  };
  const notesOf = (folder, depth) => pinnedFirst(plugin, folder, listedNotes(plugin, folder)).forEach((n) => {
    const current = n === front.note;
    item(row(list, { name: n.basename, path: n.path, run: (e) => screen.openNote(n, e), current: current && 'page', selected: !current && plugin.selection.is(n) }), depth);
  });
  const branch = (folder, depth) => {
    const kids = pinnedFirst(plugin, folder, shownFolders(plugin, folder));
    const isOpen = unfolded.has(folder.path);
    const current = front.shown && front.folder === folder;
    const node = item(row(list, { name: folder.name, path: folder.path, run: () => plugin.showFolder(folder), current: current && 'location', selected: !current && plugin.selection.is(folder) }), depth);
    // It holds more: folders, or notes; unfolded, they stand under it, its folders first.
    if (kids.length || plugin.index.notes(folder).length) {
      el(node.firstChild, 'span', 'dr-muted', '/').setAttribute('aria-hidden', 'true'); // aria-expanded says it holds more
      node.setAttribute('aria-expanded', String(isOpen));
    }
    if (!isOpen) return;
    kids.forEach((k) => branch(k, depth + 1));
    notesOf(folder, depth + 1);
  };
  pinnedFirst(plugin, root, shownFolders(plugin, root)).forEach((f) => branch(f, 0));
  // The vault's own notes, at the top, after its folders: the vault is always open.
  notesOf(root, 0);
  screen.roving(list, '.dr-tree-row', () => 1);
  return list;
}
