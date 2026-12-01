/* ------------------------------------------------------------------ */
/* The sidebar: one folder at a time                                   */
/*                                                                     */
/* It stands in a folder, the open note's unless it is walked: ".."    */
/* over it goes up, the folder before it over its name and the one     */
/* after under its list step along; its name, ink; then its folders,   */
/* its pinned notes, and its notes under their first letter, which    */
/* stays at the top while its notes scroll by. At the vault's top, its */
/* folders, each with its first pinned note's name beside it as its    */
/* title, then its own notes. Grey, the open note or folder ink. A     */
/* letter typed filters the list; Enter opens the first; Escape ends   */
/* it; none found offers the search. Read from the index alone.        */
/* ------------------------------------------------------------------ */

import { TFile } from 'obsidian';
import { el, nameRegion } from '../core/dom.js';
import { readCode, valuesOf } from '../core/notes.js';
import { field } from '../ui/field.js';
import { row, rows } from '../ui/row.js';
import { pinnedFirst, shownFolders } from './contents.js';
import { listedNotes, pins } from './order.js';

/** What is in front in the page, the tab last used there: { folder (shown there, or the open note's; null at the vault's top), shown, note }. */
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

const vaultOrFolder = (app, path) => (path && path !== '/' ? app.vault.getAbstractFileByPath(path) : null);

/** Draws the sidebar into `host`: the folder it stands in, or the vault's top, with what is in it, filtered while a filter is typed. */
export function drawTree(screen, host) {
  const plugin = screen.plugin;
  const app = screen.app;
  const root = app.vault.getRoot();
  const front = inFront(screen);
  // It follows what comes in front; walked, it stays where it was walked to until something else does.
  const frontKey = front.note ? front.note.path : front.folder ? `${front.folder.path}/` : '';
  if (screen.sideFront !== frontKey) {
    screen.sideFront = frontKey;
    screen.sideAt = front.folder ? front.folder.path : '/';
    screen.sideFilter = null;
    screen.sideReveal = true;
  }
  const here = vaultOrFolder(app, screen.sideAt) || root;
  if (here !== root && here.path !== screen.sideAt) screen.sideAt = '/';
  const top = here === root;
  const query = screen.sideFilter;
  const filtering = query !== null && query !== undefined;
  const hit = (text) => !filtering || text.toLowerCase().includes(query.toLowerCase());
  const walk = (folder, focusPath) => {
    screen.sideAt = folder ? folder.path : '/';
    screen.sideFilter = null;
    screen.sideReveal = true;
    screen.sideFocus = focusPath;
    screen.draw();
  };

  const side = el(host, 'div', 'dr-side');
  nameRegion(side, 'Folders', host);
  side.setAttribute('role', 'navigation');
  if (filtering) {
    const input = field(side, { value: query, placeholder: 'Filter', onInput: (v) => { screen.sideFilter = v; screen.sideKeepFilter = true; screen.draw(); }, onEnter: () => { const first = side.querySelector('.dr-side-list .dr-row'); if (first) first.click(); } });
    input.classList.add('dr-side-filter');
    input.drInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); screen.sideFilter = null; screen.sideFocus = front.note ? front.note.path : here.path; screen.draw(); }
    });
    screen.sideInput = input.drInput;
  }
  const step = (folder, words, cls, label) => {
    const list = rows(side);
    list.classList.add('dr-side-step', cls);
    const node = row(list, { name: words, path: folder ? folder.path : '/', run: () => walk(folder, folder ? folder.path : null) });
    node.classList.add('dr-tree-row');
    if (label) node.setAttribute('aria-label', label);
    return node;
  };
  const parent = here.parent && here.parent.path !== '/' ? here.parent : null;
  const siblings = top ? [] : pinnedFirst(plugin, here.parent || root, shownFolders(plugin, here.parent || root));
  const at = siblings.indexOf(here);
  if (!top && !filtering) step(parent, '..', 'dr-side-up', `Up to ${parent ? parent.name : app.vault.getName()}`);
  if (!filtering && at > 0) step(siblings[at - 1], `${siblings[at - 1].name}/`, 'dr-side-prev');
  el(side, 'div', 'dr-side-title dr-clip', `${top ? app.vault.getName() : here.name}/`);

  const list = rows(side, { outline: true });
  list.classList.add('dr-side-list');
  // Its folders: at the top, each its name and its first pinned note's beside it, as a title.
  const pinned = pins(plugin);
  const titleOf = (folder) => { const first = pinned.find((p) => p instanceof TFile && p.parent === folder); return first ? first.basename : ''; };
  const folders = pinnedFirst(plugin, here, shownFolders(plugin, here)).filter((f) => hit(`${f.name} ${titleOf(f)}`));
  folders.forEach((folder) => {
    const current = front.folder && (front.folder === folder || front.folder.path.startsWith(`${folder.path}/`));
    const node = row(list, { name: `${folder.name}/`, end: top ? titleOf(folder) : '', path: folder.path, run: () => walk(folder, front.note && front.note.parent === folder ? front.note.path : null), current: current && 'location', selected: !current && plugin.selection.is(folder) });
    node.classList.add('dr-tree-row', 'dr-side-folder');
  });
  // Its notes: those pinned first, no letter; the rest under their first letter, but where they go by their codes.
  const notes = listedNotes(plugin, here).filter((n) => hit(n.basename));
  const isPinned = (n) => pinned.includes(n);
  const lettered = !notes.some((n) => readCode(plugin.notes.get(n, 'code')) || valuesOf(plugin.notes.get(n, 'code')).length);
  const noteRow = (parentList, note) => {
    const current = note === front.note;
    const node = row(parentList, { name: note.basename, path: note.path, run: (e) => screen.openNote(note, e), current: current && 'page', selected: !current && plugin.selection.is(note) });
    node.classList.add('dr-tree-row', 'dr-side-note');
    return node;
  };
  let group = null;
  notes.forEach((note) => {
    const letter = isPinned(note) || !lettered ? '' : note.basename.charAt(0).toUpperCase();
    if (!group || group.letter !== letter) {
      const holder = el(list, 'li', 'dr-side-group');
      holder.setAttribute('role', 'listitem');
      el(holder, 'span', 'dr-side-letter', letter).setAttribute('aria-hidden', 'true');
      group = { letter, rows: rows(holder) };
    }
    noteRow(group.rows, note);
  });
  if (filtering && !folders.length && !notes.length) {
    const none = el(side, 'div', 'dr-side-none');
    el(none, 'div', 'dr-muted', 'No matches.');
    const all = rows(none);
    row(all, { name: 'Search all notes', run: () => screen.search(query) }).classList.add('dr-link-row');
  }
  if (!filtering && at >= 0 && at < siblings.length - 1) step(siblings[at + 1], `${siblings[at + 1].name}/`, 'dr-side-next');

  // The arrows move through all of it; a letter typed starts the filter, and goes on into it.
  screen.roving(side, '.dr-row', () => 1);
  side.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return;
    if (e.key.length === 1 && e.key !== ' ') {
      e.preventDefault();
      screen.sideFilter = (screen.sideFilter || '') + e.key;
      screen.sideKeepFilter = true;
      screen.draw();
    }
  });
  if (screen.sideKeepFilter && screen.sideInput && filtering) {
    screen.sideKeepFilter = false;
    const input = screen.sideInput;
    // At once, so the next letter typed goes into it.
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  // Drawn where it was walked to, the open note in the middle of the list.
  if (screen.sideReveal) {
    screen.sideReveal = false;
    const mark = list.querySelector('.dr-row[aria-current]');
    setTimeout(() => { if (mark && list.clientHeight) list.scrollTop = mark.offsetTop - list.offsetTop - list.clientHeight / 2; }, 0);
  }
  if (screen.sideFocus !== undefined) {
    const want = screen.sideFocus;
    screen.sideFocus = undefined;
    setTimeout(() => {
      const target = Array.from(side.querySelectorAll('.dr-row[data-path]')).find((n) => n.dataset.path === want) || side.querySelector('.dr-side-list .dr-row[aria-current]') || side.querySelector('.dr-side-list .dr-row');
      if (target) target.focus();
    }, 0);
  }
  return side;
}
