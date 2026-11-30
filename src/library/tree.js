/* ------------------------------------------------------------------ */
/* The sidebar: the vault as a tree of its folders, and the notes of   */
/* the one you are in                                                  */
/*                                                                     */
/* No head; the vault's folders. One holding more (folders or notes)   */
/* ends in a slash, "Politics/", as a path does. The tree follows     */
/* where you are: the folder open in the page, else the open note's.   */
/* Its subfolders and the folders above it are shown, then its notes   */
/* under it; nothing else is unfolded, and there is nothing to open or */
/* close. Pinned first; grey, the open folder or note ink.             */
/* ------------------------------------------------------------------ */

import { el, nameRegion } from '../core/dom.js';
import { row, rows } from '../ui/row.js';
import { pinnedFirst, shownFolders } from './contents.js';
import { listedNotes } from './order.js';

/** Draws the tree into `host`: the vault's folders, the path down to where you are, its subfolders and its notes. */
export function drawTree(screen, host) {
  const plugin = screen.plugin;
  const root = screen.app.vault.getRoot();
  const open = plugin.selection.folder;
  const note = screen.openFile();
  // Where you are: the folder open in the page, else the folder of the note open in it.
  const here = open || (note && note.parent) || null;
  const unfolded = new Set();
  for (let f = here; f && f.path !== '/'; f = f.parent) unfolded.add(f.path);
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
    const current = n === note;
    item(row(list, { name: n.basename, path: n.path, run: (e) => screen.openNote(n, e), current: current && 'page', selected: !current && plugin.selection.is(n) }), depth);
  });
  const branch = (folder, depth) => {
    const kids = pinnedFirst(plugin, folder, shownFolders(plugin, folder));
    const isOpen = unfolded.has(folder.path);
    const current = !!open && open.path === folder.path;
    const node = item(row(list, { name: folder.name, path: folder.path, run: () => plugin.showFolder(folder), current: current && 'location', selected: !current && plugin.selection.is(folder) }), depth);
    // It holds more: folders, or notes, which show under it when you are in it.
    if (kids.length || plugin.index.notes(folder).length) {
      el(node.firstChild, 'span', 'dr-muted', '/').setAttribute('aria-hidden', 'true'); // aria-expanded says it holds more
      node.setAttribute('aria-expanded', String(isOpen));
    }
    if (isOpen) kids.forEach((k) => branch(k, depth + 1));
    if (here === folder) notesOf(folder, depth + 1);
  };
  pinnedFirst(plugin, root, shownFolders(plugin, root)).forEach((f) => branch(f, 0));
  // A note at the vault's top: its neighbours under the folders, at their level.
  if (here === root) notesOf(root, 0);
  screen.roving(list, '.dr-tree-row', () => 1);
  return list;
}
