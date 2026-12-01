/* ------------------------------------------------------------------ */
/* The library's menus: what can be done to a folder, and to a note    */
/*                                                                     */
/* Obsidian's own menu, filled from one list a kind. Every feature's   */
/* actions on a folder or a note join it, and for a note so do other   */
/* plugins' entries (Obsidian's file-menu). Kin are fused into one     */
/* entry that opens them: New, Open as, Properties, Share, Sort by.    */
/* Each entry has its words and an icon, as Obsidian's own entries do. */
/* ------------------------------------------------------------------ */

import { Menu, TFolder } from 'obsidian';
import { addActionItems, submenu } from '../core/actions.js';
import { counted } from '../core/text.js';
import { chooseFolder } from '../ui/choose.js';
import { ask, confirm } from '../ui/sheet.js';
import { editFilter } from './filters.js';
import { SORTS, isPinned, setSort, sortOf, togglePin } from './order.js';

// An entry: its words, its icon (Obsidian's own set, as its own entries have), what it does.
const entry = (menu, title, icon, run, section = 'action', more) =>
  menu.addItem((item) => {
    item.setTitle(title).setIcon(icon).setSection(section).onClick(run);
    if (more) more(item);
  });

/** Entries fused into one that opens them: [short title, whole title, icon, run]. Where Obsidian gives no such entry, each stands alone, under its whole title. */
function fuse(menu, title, icon, section, entries) {
  let sub = null;
  menu.addItem((item) => {
    item.setTitle(title).setIcon(icon).setSection(section);
    sub = submenu(item);
    if (!sub) item.setTitle(entries[0][1]).setIcon(entries[0][2]).onClick(entries[0][3]);
  });
  (sub ? entries : entries.slice(1)).forEach(([short, whole, glyph, run]) => entry(sub || menu, sub ? short : whole, glyph, run, section));
}

// Each order's icon in Sort by.
const SORT_ICONS = { name: 'case-sensitive', modified: 'clock', created: 'calendar-plus', own: 'grip-vertical' };

/** Asks for a new name and renames. */
export async function renameEntry(plugin, target) {
  const isFolder = target instanceof TFolder;
  const name = await ask(plugin.app, {
    title: `Rename ${isFolder ? 'folder' : 'note'}`,
    value: isFolder ? target.name : target.basename,
    action: 'Rename',
    check: (v) => (/[\\/:]/.test(v) ? 'A name can’t hold a slash or a colon.' : null),
  });
  return name ? plugin.files.rename(target, name) : false;
}

/** Asks where to, and moves there with an Undo. */
export async function moveEntry(plugin, target) {
  const to = await chooseFolder(plugin, { except: (f) => f === target.parent || f === target || f.path.startsWith(`${target.path}/`) });
  return to ? plugin.files.move(target, to.path, { announce: true }) : false;
}

/** Asks, then sends to the bin. */
export async function deleteEntry(plugin, target) {
  const isFolder = target instanceof TFolder;
  const n = isFolder ? plugin.index.count(target) : 0;
  const yes = await confirm(plugin.app, {
    title: `Delete ${isFolder ? target.name : target.basename}`,
    text: isFolder ? `The folder and its ${counted(n, 'note')} go to the bin.` : 'The note goes to the bin.',
    action: isFolder ? 'Delete folder' : 'Delete note',
  });
  return yes ? plugin.files.trash(target) : false;
}

/** The menu of a folder. `screen` is the library screen it was asked from, if any. The vault's top has only what applies to it: new, and its order. */
/** Rename, move and delete, last in a folder's menu and a note's. */
function reorganise(menu, plugin, target) {
  entry(menu, 'Rename…', 'pencil', () => renameEntry(plugin, target), 'danger');
  entry(menu, 'Move to…', 'folder-input', () => moveEntry(plugin, target), 'danger');
  entry(menu, target instanceof TFolder ? 'Delete folder' : 'Delete note', 'trash-2', () => deleteEntry(plugin, target), 'danger', (item) => typeof item.setWarning === 'function' && item.setWarning(true));
}

/** Asks a new folder's name, makes it in `folder`, and shows it where it stands in the sidebar. */
export async function makeFolder(plugin, folder) {
  const name = await ask(plugin.app, { title: 'New folder', placeholder: 'Untitled', action: 'Make folder' });
  const made = name ? await plugin.files.newFolder(folder, name) : null;
  if (made) plugin.app.workspace.trigger('design-redux:reveal', made);
  return made;
}

export function folderMenu(plugin, folder, screen) {
  const menu = new Menu();
  const top = folder.path === '/';
  if (screen && !top) entry(menu, 'Open', 'folder-open', () => screen.go(folder), 'open');
  fuse(menu, 'New', 'plus', 'new', [['Note', 'New note', 'square-pen', () => plugin.files.newNote(folder)], ['Folder', 'New folder', 'folder-plus', () => makeFolder(plugin, folder)]]);
  if (!top) entry(menu, isPinned(plugin, folder) ? 'Unpin' : 'Pin', isPinned(plugin, folder) ? 'pin-off' : 'pin', () => togglePin(plugin, folder));
  if (screen) entry(menu, 'Filter…', 'filter', () => editFilter(plugin, screen), 'view');
  menu.addItem((item) => {
    item.setTitle('Sort by').setIcon('arrow-up-down').setSection('action');
    const sub = submenu(item);
    if (!sub) return void item.onClick(() => setSort(plugin, folder, 'name'));
    Object.keys(SORTS).forEach((by) => sub.addItem((s) => s.setTitle(SORTS[by]).setIcon(SORT_ICONS[by]).setChecked(sortOf(plugin, folder) === by).onClick(() => setSort(plugin, folder, by))));
  });
  if (top) return menu;
  addActionItems(menu, plugin.actions(), 'folder', { folder });
  reorganise(menu, plugin, folder);
  return menu;
}

/** The menu of a note. */
export function noteMenu(plugin, file) {
  const menu = new Menu();
  const open = (leaf) => plugin.app.workspace.getLeaf(leaf).openFile(file);
  entry(menu, 'Open', 'file', () => open(false), 'open');
  entry(menu, 'Open in a new tab', 'file-plus', () => open('tab'), 'open');
  entry(menu, isPinned(plugin, file) ? 'Unpin' : 'Pin', isPinned(plugin, file) ? 'pin-off' : 'pin', () => togglePin(plugin, file));
  addActionItems(menu, plugin.actions(), 'note', { file });
  reorganise(menu, plugin, file);
  plugin.app.workspace.trigger('file-menu', menu, file, 'design-redux-library');
  return menu;
}

/** Shows a menu where it was asked for: at the pointer, or by the element the keyboard is on. */
export function showMenu(menu, event) {
  if (event && typeof event.clientX === 'number' && (event.clientX || event.clientY)) return menu.showAtMouseEvent(event);
  const el = event && event.target && event.target.getBoundingClientRect ? event.target.getBoundingClientRect() : { left: 0, bottom: 0 };
  return menu.showAtPosition({ x: el.left, y: el.bottom });
}
