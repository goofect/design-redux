/* ------------------------------------------------------------------ */
/* Search: in the sidebar, notes by name and by what they say          */
/*                                                                     */
/* Folders and notes whose name has the words come at once, from the  */
/* index; then the notes whose text has them, each with the line it    */
/* is in, the words ink, read from the notes as the typing pauses. A   */
/* grey list, the open note ink. The last few searches are offered     */
/* again while nothing is typed.                                       */
/* ------------------------------------------------------------------ */

import { clear, el } from '../core/dom.js';
import { lineWords } from '../core/text.js';
import { field } from '../ui/field.js';
import { row, rowLine, rows, sectionTitle } from '../ui/row.js';
import { sayso } from '../ui/state.js';

const LIMIT = 60;

/** What matches `query` by name: { folders, notes }, those it starts first. */
export function searchLibrary(plugin, query) {
  const want = query.trim().toLowerCase();
  const out = { folders: [], notes: [] };
  if (!want) return out;
  const rank = (name) => { const at = name.toLowerCase().indexOf(want); return at < 0 ? -1 : at === 0 ? 0 : 1; };
  const ranked = (list, name) => list.map((x) => [rank(name(x)), x]).filter((r) => r[0] >= 0).sort((a, b) => a[0] - b[0]).map((r) => r[1]);
  out.folders = ranked(plugin.index.folders(), (f) => f.name).slice(0, LIMIT);
  out.notes = ranked(plugin.index.markdown(), (f) => f.basename).slice(0, LIMIT);
  return out;
}

/** The notes whose text has `query`, but those in `skip`: [{ file, words (the line it is first in, as it reads) }], by name. */
export async function searchText(plugin, query, skip = new Set()) {
  const want = query.trim().toLowerCase();
  const out = [];
  if (!want) return out;
  const notes = plugin.index.markdown().filter((f) => !skip.has(f)).sort((a, b) => a.basename.localeCompare(b.basename));
  for (const file of notes) {
    if (out.length >= LIMIT) break;
    const line = String(await plugin.app.vault.cachedRead(file)).split('\n').find((l) => l.toLowerCase().includes(want));
    if (line !== undefined) out.push({ file, words: lineWords(line) });
  }
  return out;
}
/** Keeps a search among the last few, newest first. */
export function rememberSearch(plugin, query) {
  const q = query.trim();
  if (!q) return;
  plugin.settings.recentSearches = [q].concat((plugin.settings.recentSearches || []).filter((x) => x !== q)).slice(0, 8);
  plugin.saveData(plugin.settings);
}

/** The search field and what it finds; while nothing is typed, the last few searches. */
export function drawSearch(screen, host) {
  const plugin = screen.plugin;
  const top = el(host, 'search', 'dr-search');
  const results = el(host, 'div', 'dr-search-results');
  let asked = 0;
  let wait = null;
  const show = (query) => {
    const now = ++asked;
    clearTimeout(wait);
    clear(results);
    if (!query.trim()) {
      const recent = plugin.settings.recentSearches || [];
      if (!recent.length) return;
      sectionTitle(results, { title: 'Recent' });
      const list = rows(results);
      recent.forEach((q) => row(list, { name: q, run: () => { input.drInput.value = q; screen.query = q; show(q); } }));
      return;
    }
    const done = () => rememberSearch(plugin, query);
    const found = searchLibrary(plugin, query);
    const list = rows(results);
    list.classList.add('dr-search-list');
    const open = screen.openFile();
    const note = (file, words) => {
      const node = row(list, { name: file.basename, path: file.path, current: file === open && 'page', run: (e) => { done(); screen.openNote(file, e); } });
      if (words) rowLine(node, words, query.trim());
      return node;
    };
    found.folders.forEach((f) => row(list, { name: `${f.path}/`, path: f.path, run: () => { done(); screen.go(f); } }));
    found.notes.forEach((f) => note(f));
    screen.roving(list, '.dr-row', () => 1);
    // What the notes say, once the typing pauses: each under its name, the words ink in its line; a note found by its
    // name too, its line under it where it has one.
    wait = setTimeout(async () => {
      const inside = await searchText(plugin, query);
      if (now !== asked || !results.isConnected) return;
      inside.forEach(({ file, words }) => {
        const named = Array.from(list.children).find((node) => node.dataset.path === file.path);
        if (named) rowLine(named, words, query.trim());
        else note(file, words);
      });
      if (!list.childElementCount) sayso(results, { label: 'No matches found.' });
    }, 150);
  };
  // No name over the field: what it is for is the sidebar it fills.
  const input = field(top, { value: screen.query || '', placeholder: 'Search', onInput: (v) => { screen.query = v; show(v); }, onEnter: () => { const first = results.querySelector('.dr-row'); if (first) first.click(); } });
  input.drInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') screen.search(null);
    if (e.key === 'ArrowDown') { const first = results.querySelector('.dr-row'); if (first) { e.preventDefault(); first.focus(); } }
  });
  screen.searchInput = input.drInput;
  show(screen.query || '');
}
