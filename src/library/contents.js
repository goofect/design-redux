/* ------------------------------------------------------------------ */
/* What a place in the library holds, drawn the one way it is drawn    */
/*                                                                     */
/* A folder's page: the path to it as words, then its notes in rows   */
/* parted by space, pinned first. Its folders are in the sidebar's     */
/* tree. The vault's page is the index: the notes at its top, then    */
/* each of its folders, its name over its notes, side by side as a     */
/* catalogue's sections. A folder may show one property's value before */
/* each name, as a catalogue's code. No covers, glyphs or counts.      */
/* ------------------------------------------------------------------ */

import { asButton, el, nameRegion } from '../core/dom.js';
import { row, rows } from '../ui/row.js';
import { sayso } from '../ui/state.js';
import { valuesOf } from '../core/notes.js';
import { listedNotes, pins } from './order.js';

/** The folders of `folder` that are shown: empty ones left out (but the one picked). */
export function shownFolders(plugin, folder) {
  const all = plugin.index.subfolders(folder);
  // An empty one, just made, is there to be filled; one holding only other files (attachments) is not.
  return all.filter((f) => plugin.index.count(f) > 0 || plugin.index.subfolders(f).length > 0 || !f.children.length || plugin.selection.is(f));
}

/**
 * A folder's notes in rows: one pressed opens; the one open is marked, and so is the one picked. Where the folder
 * shows a property beside the names, its value stands before each name, grey, in a column of its own.
 */
function noteRows(screen, host, notes, folder, codes) {
  const plugin = screen.plugin;
  // The property the folder shows beside its names ('' none), else its notes' codes where they (or, in the index, any
  // folder's) have them, so every column keeps the code's room.
  const chosen = folder ? (plugin.settings.besideNames || {})[folder.path] : undefined;
  const beside = chosen !== undefined ? chosen : codes || notes.some((n) => valuesOf(plugin.notes.get(n, 'code')).length) ? 'code' : null;
  const list = rows(host);
  if (beside) list.classList.add('dr-beside');
  notes.forEach((note) => {
    const open = screen.openFile() === note;
    const node = row(list, { name: note.basename, path: note.path, run: (e) => screen.openNote(note, e), current: open ? 'page' : false, selected: !open && plugin.selection.is(note) });
    if (beside) el(node, 'span', 'dr-row-beside dr-muted dr-clip', valuesOf(plugin.notes.get(note, beside)).join(', '));
  });
  screen.roving(list, '.dr-row', () => 1);
  return list;
}

/** A folder's own pinned entries first, in the person's order. A list holds only a folder's own, so a pin counts in its folder alone. */
export function pinnedFirst(plugin, folder, list) {
  const pinned = pins(plugin).map((e) => e.path);
  const at = (e) => pinned.indexOf(e.path);
  return list.filter((e) => at(e) >= 0).sort((x, y) => at(x) - at(y)).concat(list.filter((e) => at(e) < 0));
}

/** The path to a folder as words, "Vault / Politics": each goes there; the last, ink, is where you are. */
export function crumbs(screen, host, folder) {
  const nav = el(host, 'nav', 'dr-crumbs');
  nameRegion(nav, 'Path');
  const chain = [];
  for (let f = folder; f && f.path !== '/'; f = f.parent) chain.unshift(f);
  [null].concat(chain).forEach((f, i) => {
    if (i) el(nav, 'span', 'dr-muted', '/').setAttribute('aria-hidden', 'true');
    const crumb = asButton(el(nav, 'span', 'dr-crumb', f ? f.name : 'Vault'), null, () => screen.go(f));
    if (i === chain.length) crumb.setAttribute('aria-current', 'location');
  });
  return nav;
}

/** A folder's page: the path to it, then its notes. */
export function drawFolderPage(screen, host, folder) {
  crumbs(screen, host, folder);
  const notes = pinnedFirst(screen.plugin, folder, listedNotes(screen.plugin, folder));
  if (!notes.length) return void sayso(host, { label: 'No notes in this folder.', button: { text: 'New note', run: () => screen.plugin.files.newNote(folder) } });
  return noteRows(screen, host, notes, folder);
}

/** The index, the vault's page: its own notes, then each of its folders, its name (pressed, its page) over its notes. */
export function drawIndex(screen, host) {
  const plugin = screen.plugin;
  const root = screen.app.vault.getRoot();
  host.classList.add('dr-index-page');
  const index = el(host, 'div', 'dr-index');
  const folders = [root].concat(pinnedFirst(plugin, root, shownFolders(plugin, root)));
  const codes = folders.some((f) => plugin.index.notes(f).some((n) => valuesOf(plugin.notes.get(n, 'code')).length));
  folders.forEach((folder) => {
    const notes = pinnedFirst(plugin, folder, listedNotes(plugin, folder));
    if (folder === root && !notes.length) return;
    const section = el(index, 'section', 'dr-index-folder');
    // A section's title, a heading; a folder's name in it goes to its page.
    const name = el(el(section, 'h2', 'dr-index-name'), 'span', null, folder === root ? screen.app.vault.getName() : `${folder.name}/`);
    if (folder !== root) asButton(name, null, () => screen.go(folder));
    if (notes.length) noteRows(screen, section, notes, folder, codes);
  });
  if (!index.childElementCount) sayso(index, { label: 'No notes yet.', button: { text: 'New note', run: () => plugin.files.newNote(root) } });
  return index;
}
