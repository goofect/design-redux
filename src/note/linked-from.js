/* ------------------------------------------------------------------ */
/* Mentions: the notes that name this one, at its foot                 */
/*                                                                     */
/* Under the note's text, in its own column, wherever it is laid out:  */
/* "Linked mentions", each note that links here by name, and under it  */
/* the line that links, grey, the link's own words ink; pressed, it    */
/* opens. Read from the index's links and the linking notes alone.    */
/* Then "Unlinked mentions", folded: unfolded, the notes that name     */
/* this one without a link, found then (and only then) in every note,  */
/* each with its line. No counts, no glyphs.                           */
/* ------------------------------------------------------------------ */

import { Keymap } from 'obsidian';
import { asButton, clear, el, nameRegion } from '../core/dom.js';
import { lineWords } from '../core/text.js';
import { row, rowLine, rows, sectionTitle } from '../ui/row.js';

/** Where a note's foot goes: the editor's sizer and reading view's footer. The note's own, not an embed's. */
function footsOf(view) {
  const own = (node) => !node.parentElement || !node.parentElement.closest('.cm-sizer, .markdown-preview-sizer, .embedded-backlinks');
  const root = view.contentEl;
  const editing = Array.from(root.querySelectorAll('.markdown-source-view .cm-sizer')).filter(own);
  const reading = Array.from(root.querySelectorAll('.markdown-preview-view .markdown-preview-sizer')).filter(own)
    .map((sizer) => sizer.querySelector(':scope > .mod-footer')).filter(Boolean);
  return editing.concat(reading);
}

const footOf = (place) => Array.from(place.children).find((c) => c.classList.contains('dr-note-foot')) || null;

// The notes whose unlinked mentions are unfolded, by path: kept while the plugin runs, as a fold is.
const unfolded = new Set();

/** The first link in `from` to `file`: { line (its number), words (what it shows) }, or null. */
function linkIn(app, from, file) {
  const cache = app.metadataCache.getFileCache(from) || {};
  const link = (cache.links || []).find((l) => app.metadataCache.getFirstLinkpathDest(l.link, from.path) === file);
  return link && link.position ? { line: link.position.start.line, words: link.displayText || link.link.split('/').pop() } : null;
}

/** The names a note goes by: its own and its aliases. */
function namesOf(app, file) {
  const fm = (app.metadataCache.getFileCache(file) || {}).frontmatter || {};
  const aliases = [].concat(fm.aliases || fm.alias || []).filter((a) => typeof a === 'string' && a.trim());
  return [file.basename].concat(aliases);
}

/** The first line of `text` that names one of `names` as words of their own, outside a link: { words, name }, or null. */
export function mentionIn(text, names) {
  const body = String(text).replace(/^---\n[\s\S]*?\n---\n?/, '');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const raw of body.split('\n')) {
    const bare = raw.replace(/!?\[\[[^\]]*\]\]/g, ' ');
    const name = names.find((n) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(n)}($|[^\\p{L}\\p{N}])`, 'iu').test(bare));
    if (name) return { words: lineWords(raw), name };
  }
  return null;
}

/** A list of the notes that mention one: each its name, then its line. */
function mentionRows(plugin, foot, view, found) {
  const list = rows(foot);
  list.classList.add('dr-mentions');
  found.forEach(({ note, words, marked }) => {
    const node = row(list, { name: note.basename, path: note.path, run: (e) => (e && Keymap.isModEvent(e) ? plugin.app.workspace.getLeaf('tab') : view.leaf).openFile(note) });
    if (words) rowLine(node, words, marked);
  });
  return list;
}

/** Draws the foot of a note in each place it is laid out: its linked mentions with their lines, and the unlinked folded. */
export function drawLinkedFrom(plugin, view) {
  const app = plugin.app;
  const file = view.file;
  const from = plugin.index.incoming(file).filter((f) => f !== file).sort((a, b) => a.basename.localeCompare(b.basename));
  const drawn = view.drMentions = (view.drMentions || 0) + 1;
  footsOf(view).forEach((place) => {
    let foot = footOf(place);
    if (!foot) {
      foot = place.ownerDocument.createElement('section');
      foot.className = 'dr dr-note-foot';
      // After the text, before Obsidian's own backlinks when the person shows them in the note.
      const backlinks = Array.from(place.children).find((c) => c.classList.contains('embedded-backlinks'));
      place.insertBefore(foot, place.classList.contains('mod-footer') ? place.firstChild : backlinks || null);
    }
    clear(foot);
    // A region, named by unseen words (no aria-label, over which Obsidian would draw a tooltip).
    nameRegion(foot, `Mentions of ${file.basename}`);
    if (from.length) {
      sectionTitle(foot, { title: 'Linked mentions' });
      const found = from.map((note) => ({ note, link: linkIn(app, note, file) }));
      const list = mentionRows(plugin, foot, view, found.map(({ note }) => ({ note })));
      // Each linking line read from its note, and drawn under its name once it is in.
      found.forEach(({ note, link }, i) => link && app.vault.cachedRead(note).then((text) => {
        if (view.drMentions !== drawn) return;
        const node = list.children[i];
        if (node && !node.querySelector('.dr-row-line')) rowLine(node, lineWords(String(text).split('\n')[link.line] || ''), link.words);
      }));
    }
    const open = unfolded.has(file.path);
    const toggle = asButton(el(foot, 'span', 'dr-mentions-toggle', 'Unlinked mentions'), null, () => {
      if (open) unfolded.delete(file.path);
      else unfolded.add(file.path);
      drawLinkedFrom(plugin, view);
    });
    toggle.setAttribute('aria-expanded', String(open));
    if (open) drawUnlinked(plugin, foot, view, from, drawn);
  });
  liftFeet(view);
}

/** The notes that name this one without linking to it, each with its line: read from every note, once unfolded. */
async function drawUnlinked(plugin, foot, view, linking, drawn) {
  const app = plugin.app;
  const file = view.file;
  const names = namesOf(app, file);
  const notes = plugin.index.markdown().filter((n) => n !== file && !linking.includes(n));
  const found = [];
  for (const note of notes) {
    const hit = mentionIn(await app.vault.cachedRead(note), names);
    if (hit) found.push({ note, words: hit.words, marked: hit.name });
  }
  if (view.drMentions !== drawn || !foot.isConnected) return;
  found.sort((a, b) => a.note.basename.localeCompare(b.note.basename));
  if (found.length) mentionRows(plugin, foot, view, found);
  else el(foot, 'span', 'dr-mentions-none dr-muted', 'No unlinked mentions.');
}

/**
 * Lifts the foot in the editor over the room it leaves past the text's end, so it stands under the text, as in reading
 * view: that room measured as the editor sets it (script-set geometry, on the plugin's own foot).
 */
export function liftFeet(view) {
  footsOf(view).forEach((place) => {
    const foot = footOf(place);
    const content = place.querySelector(':scope > .cm-contentContainer > .cm-content');
    if (!foot || !content) return;
    const past = parseFloat(content.ownerDocument.defaultView.getComputedStyle(content).paddingBottom) || 0;
    foot.style.setProperty('--dr-past-end', `${Math.round(past)}px`);
  });
}

/** Takes the foot away from a view. */
export function clearLinkedFrom(view) {
  footsOf(view).forEach((place) => {
    const foot = footOf(place);
    if (foot) foot.remove();
  });
}
