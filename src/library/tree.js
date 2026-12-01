/* ------------------------------------------------------------------ */
/* The sidebar: a level of folders, one of them open                   */
/*                                                                     */
/* The folders beside the open note's (or the one walked to): those    */
/* before it, it open, ink, and under it its list in a box of its own  */
/* that scrolls while they stay; then those after. ".." over them goes */
/* up a level. In the box its folders, its pinned notes, then its notes */
/* under their first letter, kept at the top as they scroll by, the    */
/* open note in its middle. At the vault's top, its folders, each with */
/* its first pinned note's name as its title, then its own notes. A    */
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
  const pinned = pins(plugin);
  const titleOf = (folder) => { const first = pinned.find((p) => p instanceof TFile && p.parent === folder); return first ? first.basename : ''; };
  const folderRow = (parentList, folder, open) => {
    const current = !open && front.folder && (front.folder === folder || front.folder.path.startsWith(`${folder.path}/`));
    const node = row(parentList, { name: `${folder.name}/`, end: titleOf(folder), path: folder.path, run: () => walk(open ? (folder.parent && folder.parent.path !== '/' ? folder.parent : null) : folder, folder.path), current: current && 'location', selected: !current && plugin.selection.is(folder) });
    node.classList.add('dr-tree-row', 'dr-side-folder');
    if (open) {
      node.classList.add('dr-side-open');
      node.setAttribute('aria-expanded', 'true');
    }
    return node;
  };
  // Over the folders, ".." up a level, where the folder open is not one of the vault's own.
  const level = top ? root : here.parent || root;
  if (!top && level !== root && !filtering) {
    const up = rows(side);
    up.classList.add('dr-side-step', 'dr-side-up');
    const node = row(up, { name: '..', path: level.path, run: () => walk(level, level.path) });
    node.classList.add('dr-tree-row');
    node.setAttribute('aria-label', `Up to ${level.name}`);
  }
  // The folders of its level: those before the one open, it open, its list in a box of its own, those after.
  const siblings = top ? [] : pinnedFirst(plugin, level, shownFolders(plugin, level));
  const at = siblings.indexOf(here);
  const levelRows = (folders, cls) => {
    if (!folders.length) return;
    const each = rows(side);
    each.classList.add('dr-side-step', cls);
    folders.forEach((f) => folderRow(each, f, false));
  };
  levelRows(siblings.slice(0, Math.max(0, at)), 'dr-side-before');
  if (!top) {
    const open = rows(side);
    open.classList.add('dr-side-step');
    folderRow(open, here, true);
  }

  const list = rows(side, { outline: true });
  list.classList.add('dr-side-list');
  if (!top) list.classList.add('dr-side-box');
  // In it, its folders; at the vault's top, each with its first pinned note's name beside it, as a title.
  const folders = pinnedFirst(plugin, here, shownFolders(plugin, here)).filter((f) => hit(`${f.name} ${titleOf(f)}`));
  folders.forEach((folder) => folderRow(list, folder, false));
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
    const none = el(list, 'li', 'dr-side-none');
    none.setAttribute('role', 'listitem');
    el(none, 'div', 'dr-muted', 'No matches.');
    const all = rows(none);
    row(all, { name: 'Search all notes', run: () => screen.search(query) }).classList.add('dr-link-row');
  }
  levelRows(at >= 0 ? siblings.slice(at + 1) : [], 'dr-side-after');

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
