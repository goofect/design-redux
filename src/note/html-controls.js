/* ------------------------------------------------------------------ */
/* Controls in a note that write back, and totals drawn from it        */
/*                                                                     */
/* A box ticked, a radio picked, a choice made from a list or a fold   */
/* opened or closed, in reading view or live preview, is written into  */
/* the note's text (checked, selected, open), so it is so when the     */
/* note is opened again and wherever it is read. A control's place in  */
/* the text is found from where it is drawn: the block of reading      */
/* view, the widget of live preview, and its order among its kind      */
/* there (html-edit.js). Totals are drawn, not written: a progress bar */
/* of the note's tasks done (<progress data-of="tasks">), the sum of   */
/* a column of its tables (<output data-sum="Price">), drawn again as  */
/* the note changes. Commands open or close every fold of a note.      */
/* ------------------------------------------------------------------ */

import { ViewPlugin } from '@codemirror/view';
import { Feature } from '../core/feature.js';
import { applyChanges, columnSum, controlChanges, controlsOf, flagChange, tasksOf } from './html-edit.js';

const CONTROLS = 'input[type="checkbox"]:not(.task-list-item-checkbox), input[type="radio"], select, details';
const TOTALS = 'progress[data-of="tasks"], output[data-sum]';
const kindOf = (el) => (el.tagName === 'SELECT' ? 'select' : el.tagName === 'DETAILS' ? 'details' : el.type);
const valueOf = (el, kind) => (kind === 'select' ? el.selectedIndex : kind === 'details' ? el.open : el.checked);

/** The totals drawn in `root`, filled from the note's `text`. */
export function fillTotals(root, text) {
  const totals = root.querySelectorAll(TOTALS);
  if (!totals.length) return;
  const tasks = tasksOf(text);
  totals.forEach((el) => {
    if (el.tagName === 'OUTPUT') return void (el.textContent = String(columnSum(text, el.getAttribute('data-sum'))));
    el.max = Math.max(1, tasks.all);
    el.value = tasks.done;
    el.setAttribute('aria-valuetext', `${tasks.done} of ${tasks.all} done`);
  });
}

/** Which of its kind a control is among those drawn in `within`, a note embedded in it passed over. */
function indexIn(within, el) {
  const kind = kindOf(el);
  const embed = within.closest('.markdown-embed');
  return Array.from(within.querySelectorAll(CONTROLS)).filter((c) => kindOf(c) === kind && c.closest('.markdown-embed') === embed).indexOf(el);
}

/** Live preview: a control set in an editor's widget written into the editor's text. */
const liveControls = (feature) => ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.on = (e) => {
      const el = e.target;
      if (!feature.on || !el || typeof el.matches !== 'function' || !el.matches(CONTROLS)) return;
      const widget = el.closest('.cm-html-embed, .cm-embed-block');
      if (!widget || !view.dom.contains(widget)) return;
      const kind = kindOf(el);
      const changes = controlChanges(view.state.doc.toString(), kind, indexIn(widget, el), valueOf(el, kind), view.posAtDOM(widget));
      if (changes.length) view.dispatch({ changes });
    };
    view.dom.addEventListener('change', this.on);
    view.dom.addEventListener('toggle', this.on, true);
    this.fill();
  }

  update(u) {
    if (u.docChanged || u.viewportChanged) this.fill();
  }

  fill() {
    this.view.requestMeasure({ read: () => null, write: () => fillTotals(this.view.contentDOM, this.view.state.doc.toString()) });
  }

  destroy() {
    this.view.dom.removeEventListener('change', this.on);
    this.view.dom.removeEventListener('toggle', this.on, true);
  }
});

export class NoteControls extends Feature {
  register() {
    this.registerEditor();
    this.plugin.registerMarkdownPostProcessor((el, ctx) => {
      if (!this.on) return;
      const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(el) : null;
      if (info) fillTotals(el, info.text);
      else if (el.querySelector(TOTALS)) this.fillFromFile(el, ctx && ctx.sourcePath);
      this.listenIn(el, ctx);
    });
  }

  enable() {
    this.useEditor(liveControls(this));
    // Reading view draws again only the blocks that changed: its totals follow the rest of the note.
    this.listen(this.app.metadataCache, 'changed', (file, text) => {
      this.app.workspace.getLeavesOfType('markdown').forEach((leaf) => {
        const view = leaf.view;
        if (view && view.file === file && view.containerEl) view.containerEl.querySelectorAll('.markdown-reading-view').forEach((r) => fillTotals(r, text));
      });
    });
  }

  /** Totals drawn where the block's place is not known (a note drawn for export): filled from the note on disk. */
  async fillFromFile(el, path) {
    const file = path && this.app.vault.getAbstractFileByPath(path);
    if (file && file.extension === 'md') fillTotals(el, await this.app.vault.cachedRead(file));
  }

  /** Reading view: a control set in a block written into the note, at its place among its kind from the block on. */
  listenIn(root, ctx) {
    if (!ctx || typeof ctx.getSectionInfo !== 'function') return;
    const on = async (e) => {
      const el = e.target;
      // A block drawn inside another (an element holding Markdown) is not a block of the note: the one round it writes.
      if (e.drWritten || !el || typeof el.matches !== 'function' || !el.matches(CONTROLS)) return;
      if (!root.parentElement || !root.parentElement.classList.contains('markdown-preview-section')) return;
      // A control of a note embedded in this block is that note's: its own block writes it.
      const index = indexIn(root, el);
      if (index < 0) return;
      e.drWritten = true;
      const info = ctx.getSectionInfo(root);
      const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
      if (!info || !file) return;
      const kind = kindOf(el);
      const value = valueOf(el, kind);
      const from = (text) => text.split('\n').slice(0, info.lineStart).join('\n').length + (info.lineStart ? 1 : 0);
      // A fold drawn open because the note says so is not a change.
      const now = await this.app.vault.cachedRead(file);
      if (!controlChanges(now, kind, index, value, from(now)).length) return;
      await this.plugin.notes.editText(file, (text) => applyChanges(text, controlChanges(text, kind, index, value, from(text))));
    };
    root.addEventListener('change', on);
    root.addEventListener('toggle', on, true);
  }

  /** Every fold of a note opened, or closed. */
  async foldAll(file, open) {
    await this.plugin.notes.editText(file, (text) => applyChanges(text, controlsOf(text, 'details').map((d) => flagChange(text, d.from, d.openTo, 'open', open)).filter(Boolean)));
  }

  actions() {
    return [
      { id: 'open-all-folds', name: 'Open every fold in this note', on: 'note', menu: false, run: (ctx) => this.foldAll(ctx.file, true) },
      { id: 'close-all-folds', name: 'Close every fold in this note', on: 'note', menu: false, run: (ctx) => this.foldAll(ctx.file, false) },
    ];
  }
}
NoteControls.title = 'Controls in a note';
NoteControls.section = 'Notes';
NoteControls.about = 'A box ticked, a radio picked, a choice made or a fold opened written into the note; totals of its tasks and tables drawn.';
