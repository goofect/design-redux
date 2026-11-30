/* ------------------------------------------------------------------ */
/* Linked from: the notes that link to this one, at its foot           */
/*                                                                     */
/* Under the note's text, in its own column, wherever it is laid out:  */
/* a label, then a row for each note that links here, its folder grey  */
/* and its name ink; pressed, it opens. Read from the index's links,   */
/* never the vault. When nothing links here, nothing is drawn.         */
/* ------------------------------------------------------------------ */

import { Keymap } from 'obsidian';
import { clear, el } from '../core/dom.js';
import { row, rows, sectionTitle } from '../ui/row.js';

/** Where a note's foot goes: the editor's sizer and reading view's footer. The note's own, not an embed's. */
function footsOf(view) {
  const own = (node) => !node.parentElement || !node.parentElement.closest('.cm-sizer, .markdown-preview-sizer, .embedded-backlinks');
  const root = view.contentEl;
  const editing = Array.from(root.querySelectorAll('.markdown-source-view .cm-sizer')).filter(own);
  const reading = Array.from(root.querySelectorAll('.markdown-preview-view .markdown-preview-sizer')).filter(own)
    .map((sizer) => sizer.querySelector(':scope > .mod-footer')).filter(Boolean);
  return editing.concat(reading);
}

let named = 0;

const footOf = (place) => Array.from(place.children).find((c) => c.classList.contains('dr-note-foot')) || null;

/** Draws, or takes away, the notes that link to the view's note, at the foot of each place it is laid out. */
export function drawLinkedFrom(plugin, view) {
  const file = view.file;
  const from = plugin.index.incoming(file).filter((f) => f !== file).sort((a, b) => a.basename.localeCompare(b.basename));
  footsOf(view).forEach((place) => {
    let foot = footOf(place);
    if (!from.length) return void (foot && foot.remove());
    if (!foot) {
      foot = place.ownerDocument.createElement('section');
      foot.className = 'dr dr-note-foot';
      // After the text, before Obsidian's own backlinks when the person shows them in the note.
      const backlinks = Array.from(place.children).find((c) => c.classList.contains('embedded-backlinks'));
      place.insertBefore(foot, place.classList.contains('mod-footer') ? place.firstChild : backlinks || null);
    }
    clear(foot);
    // A region, named by its own heading (no aria-label, over which Obsidian would draw a tooltip).
    const title = sectionTitle(foot, { title: 'Linked from' });
    title.id = `dr-linked-from-${++named}`;
    foot.setAttribute('aria-labelledby', title.id);
    const list = rows(foot);
    from.forEach((note) => {
      const folder = note.parent && note.parent.path !== '/' ? `${note.parent.name}/` : '';
      row(list, { name: note.basename, end: folder, path: note.path, run: (e) => (e && Keymap.isModEvent(e) ? plugin.app.workspace.getLeaf('tab') : view.leaf).openFile(note) });
    });
  });
}

/** Takes the foot away from a view. */
export function clearLinkedFrom(view) {
  footsOf(view).forEach((place) => {
    const foot = footOf(place);
    if (foot) foot.remove();
  });
}
