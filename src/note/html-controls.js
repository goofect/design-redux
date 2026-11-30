/* ------------------------------------------------------------------ */
/* Controls in a note that write back                                  */
/*                                                                     */
/* A box ticked, a radio picked, a choice made from a list, a fold     */
/* opened or closed (one of a named group closing the others), a field */
/* filled in (text, a number, a date or time, a slider, a colour) or a */
/* progress bar set (pressed along, or with the arrows, Home and End:  */
/* a slider to a screen reader), in reading view or live preview, is   */
/* written into the note's text (checked, selected, open, value), so   */
/* it is so when the note is opened again and wherever it is read. A   */
/* control's place in the text is found from where it is drawn: the   */
/* block of reading view, the widget of live preview, and its order    */
/* among its kind there. Set by the keys, it keeps the focus when it   */
/* is drawn again. Totals are drawn here too (html-totals.js).         */
/* Commands open or close every fold, and step the bar at the cursor.  */
/* ------------------------------------------------------------------ */

import { ViewPlugin } from '@codemirror/view';
import { Feature } from '../core/feature.js';
import { valuesOf } from '../core/notes.js';
import { applyChanges, attrChange, attrOf, flagChange, htmlElements } from './html-edit.js';
import { fileOfState } from './editor-state.js';
import { TOTALS, fillTotals, numberIn } from './html-totals.js';
import { progressTag } from './html-text.js';

/* The controls, as text. */

// The fields whose value a person types or picks; the rest of <input>'s kinds are no note's.
const FIELDS = ['text', 'number', 'date', 'time', 'datetime-local', 'month', 'week', 'range', 'color', 'email', 'url', 'tel', 'search'];

const KIND_OF = (text, el) => {
  if (el.name === 'select' || el.name === 'details') return el.name;
  // A bar of the note's tasks is drawn from them, not set.
  if (el.name === 'progress') return attrOf(text, el, 'data-of') === null ? 'progress' : null;
  const type = el.name === 'input' && (attrOf(text, el, 'type') || 'text').toLowerCase();
  return type === 'checkbox' || type === 'radio' ? type : FIELDS.includes(type) ? 'field' : null;
};

/** The controls written in `text` at or after `from`, of `kind` ('checkbox', 'radio', 'select', 'details', 'progress', 'field'), in order. */
export function controlsOf(text, kind, from = 0) {
  return htmlElements(text).filter((el) => el.from >= from && KIND_OF(text, el) === kind);
}

/** How far one step moves a bar that goes to `max`: one, or a hundredth of a bar that goes to 1 or less. */
export const progressStep = (max) => (max > 1 ? 1 : max / 100);

/** A value kept within a bar, on its steps. */
export function clampProgress(value, max) {
  const step = progressStep(max);
  return Number(Math.min(max, Math.max(0, Math.round(value / step) * step)).toFixed(6));
}

/** A bar's value and its most, as written (HTML's own: none, and 1). */
export function barOf(text, el) {
  return { value: Number(attrOf(text, el, 'value')) || 0, max: Number(attrOf(text, el, 'max')) || 1 };
}

/**
 * The changes that set the `index`th control of `kind` at or after `from` in `text` to `value`: a box ticked or
 * not, a fold open or not (one of a group opened, the others closed), a radio picked (the others of its group
 * left), a list's `value`th choice picked, a bar's value (kept within it), a field's value. [{ from, to, insert }],
 * none where it is so already.
 */
export function controlChanges(text, kind, index, value, from = 0) {
  const el = controlsOf(text, kind, from)[index];
  if (!el) return [];
  const flag = (e, name, on) => flagChange(text, e, name, on);
  if (kind === 'checkbox') return [flag(el, 'checked', !!value)].filter(Boolean);
  if (kind === 'progress') return [attrChange(text, el, 'value', clampProgress(value, barOf(text, el).max))].filter(Boolean);
  if (kind === 'field') return [attrChange(text, el, 'value', String(value))].filter(Boolean);
  // A radio picked, or a fold of a named group opened: the others of its group left, or closed.
  const group = attrOf(text, el, 'name');
  const others = group ? controlsOf(text, kind).filter((o) => o !== el && attrOf(text, o, 'name') === group) : [];
  const on = kind === 'radio' ? 'checked' : 'open';
  if (kind === 'details' && !value) return [flag(el, 'open', false)].filter(Boolean);
  if (kind === 'radio' || kind === 'details') return [flag(el, on, true), ...others.map((o) => flag(o, on, false))].filter(Boolean);
  const options = htmlElements(text).filter((o) => o.name === 'option' && o.from > el.from && o.to < el.to);
  return options.map((o, i) => flag(o, 'selected', i === value)).filter(Boolean);
}

/* Drawn. */

const CONTROLS = ['input[type="checkbox"]:not(.task-list-item-checkbox)', 'input[type="radio"]', 'select', 'details', 'progress:not([data-of])', 'input:not([type])']
  .concat(FIELDS.map((f) => `input[type="${f}" i]`)).join(', ');
const WIDGET = '.cm-html-embed, .cm-embed-block';
const kindOf = (el) => ({ SELECT: 'select', DETAILS: 'details', PROGRESS: 'progress' }[el.tagName] || (FIELDS.includes(el.type) ? 'field' : el.type));
const valueOf = (el, kind) => {
  if (kind === 'select') return el.selectedIndex;
  if (kind === 'details') return el.open;
  if (kind === 'progress') return Number(el.value);
  return kind === 'field' ? el.value : el.checked;
};
/*
 * Folds of a named group, drawn: the browser keeps one open in the whole window, and a note is drawn there twice
 * (its editor and its reading view), so each draws its group as data-dr-group, and the others of a group in the
 * same view are closed here as one opens. A web page gives them back their name (web-page.js).
 */
const groupOf = (el) => el.tagName === 'DETAILS' && el.getAttribute('data-dr-group');
// The view a fold is drawn in: reading view, or the editor (whose blocks are each drawn on their own), or a page.
const viewOf = (el) => el.closest('.markdown-reading-view') || el.closest('.cm-content') || el.closest('.markdown-rendered') || el.ownerDocument;
const othersOf = (el) => Array.from(viewOf(el).querySelectorAll('details[data-dr-group]')).filter((d) => d !== el && d.getAttribute('data-dr-group') === groupOf(el));

/** The folds of named groups in `root` drawn by group, not by name. */
export function drawGroups(root) {
  root.querySelectorAll('details[name]').forEach((d) => {
    d.setAttribute('data-dr-group', d.getAttribute('name'));
    d.removeAttribute('name');
  });
}

/** A fold of a group opened: the others of its group in its view closed. A fold closed as another opens is the opening one's to write. */
function alone(el) {
  if (!groupOf(el)) return false;
  if (el.open) othersOf(el).forEach((d) => { if (d.open) d.open = false; });
  return !el.open && othersOf(el).some((d) => d.open);
}
const isControl = (el) => !!el && typeof el.matches === 'function' && el.matches(CONTROLS);
const STEP_KEYS = new Set(['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
const barAt = (el) => (el && typeof el.closest === 'function' ? el.closest('progress:not([data-of])') : null);

/** Each bar in `root` a slider a person sets: reached by the keys, named to a screen reader. */
function sliders(root) {
  root.querySelectorAll('progress:not([data-of])').forEach((bar) => {
    if (bar.getAttribute('role') === 'slider') return;
    bar.classList.add('dr-progress');
    bar.setAttribute('role', 'slider');
    bar.setAttribute('tabindex', '0');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(Number(bar.max) || 1));
    bar.setAttribute('aria-valuenow', String(Number(bar.value) || 0));
  });
}

/** Where a key or a press moves a bar, kept within it and shown there; null for a key that doesn't move it, or a bar left where it is. */
function slide(bar, e) {
  const max = Number(bar.max) || 1;
  const v = Number(bar.value) || 0;
  const step = progressStep(max);
  let to;
  if (e.type === 'keydown') to = { ArrowRight: v + step, ArrowUp: v + step, ArrowLeft: v - step, ArrowDown: v - step, Home: 0, End: max, PageUp: v + max / 10, PageDown: v - max / 10 }[e.key];
  else {
    const box = bar.getBoundingClientRect();
    to = box.width ? ((e.clientX - box.left) / box.width) * max : undefined;
  }
  if (to === undefined) return null;
  e.preventDefault();
  const next = clampProgress(to, max);
  if (next === v) return null;
  bar.value = next;
  bar.setAttribute('aria-valuenow', String(next));
  return next;
}

/** Which of its kind a control is among those drawn in `within`, a note embedded in it passed over. */
function indexIn(within, el) {
  const kind = kindOf(el);
  const embed = within.closest('.markdown-embed');
  return Array.from(within.querySelectorAll(CONTROLS)).filter((c) => kindOf(c) === kind && c.closest('.markdown-embed') === embed).indexOf(el);
}

/** The `index`th control of `kind` in what `find()` gives, focused again once it is drawn (tried a while: a block is drawn after it is handed over). */
function focusAgain(find, kind, index, tries = 20) {
  // Never at once: Obsidian draws an editor's widget again after the change that made it.
  setTimeout(() => {
    const within = find();
    const el = within && Array.from(within.querySelectorAll(CONTROLS)).filter((c) => kindOf(c) === kind)[index];
    if (el && el.isConnected) el.focus();
    else if (tries) focusAgain(find, kind, index, tries - 1);
  }, 50);
}

/** Live preview: a control set in an editor's widget written into the editor's text. */
const liveControls = (feature) => ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.set = (el, value) => {
      const widget = el.closest(WIDGET);
      if (!widget || !view.dom.contains(widget)) return;
      const kind = kindOf(el);
      const at = view.posAtDOM(widget);
      const index = indexIn(widget, el);
      const changes = controlChanges(view.state.doc.toString(), kind, index, value, at);
      if (!changes.length) return;
      const focused = el.ownerDocument.activeElement === el;
      view.dispatch({ changes });
      // The widget is drawn again from the text written: the focus goes back to the control in it.
      if (focused) focusAgain(() => Array.from(view.contentDOM.querySelectorAll(WIDGET)).find((w) => view.posAtDOM(w) === at), kind, index);
    };
    this.on = (e) => {
      const el = e.target;
      if (feature.on && isControl(el) && kindOf(el) !== 'progress' && !alone(el)) this.set(el, valueOf(el, kindOf(el)));
    };
    // A bar pressed or stepped: taken before the editor, which would put the cursor there and show the HTML.
    this.slide = (e) => {
      const bar = feature.on && barAt(e.target);
      if (!bar || !bar.closest(WIDGET) || (e.type === 'mousedown' ? e.button !== 0 : !STEP_KEYS.has(e.key))) return;
      e.stopPropagation();
      const next = slide(bar, e);
      if (e.type === 'mousedown') bar.focus();
      if (next === null) return;
      clearTimeout(this.pending);
      this.pending = setTimeout(() => this.set(bar, next), 300);
    };
    view.dom.addEventListener('change', this.on);
    view.dom.addEventListener('toggle', this.on, true);
    view.dom.addEventListener('mousedown', this.slide, true);
    view.dom.addEventListener('keydown', this.slide, true);
    this.fill();
  }

  update(u) {
    // A widget is drawn anew as the cursor leaves it, too.
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged) this.fill();
  }

  fill() {
    this.view.requestMeasure({ read: () => null, write: () => { fillTotals(this.view.contentDOM, this.view.state.doc.toString()); sliders(this.view.contentDOM); drawGroups(this.view.contentDOM); } });
  }

  destroy() {
    clearTimeout(this.pending);
    this.view.dom.removeEventListener('change', this.on);
    this.view.dom.removeEventListener('toggle', this.on, true);
    this.view.dom.removeEventListener('mousedown', this.slide, true);
    this.view.dom.removeEventListener('keydown', this.slide, true);
  }
});

export class NoteControls extends Feature {
  register() {
    this.registerEditor();
    this.plugin.registerMarkdownPostProcessor((el, ctx) => {
      if (!this.on) return;
      drawGroups(el);
      const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(el) : null;
      if (info) fillTotals(el, info.text, this.folderOf(this.app.vault.getAbstractFileByPath(ctx.sourcePath)));
      else if (el.querySelector(TOTALS)) this.fillFromFile(el, ctx && ctx.sourcePath);
      this.listenIn(el, ctx);
    });
  }

  enable() {
    this.useEditor(liveControls(this));
    // Reading view draws again only the blocks that changed: its totals follow the rest of the note; and a note
    // reading its folder's notes follows them, in either view.
    this.listen(this.app.metadataCache, 'changed', (file, text) => {
      this.app.workspace.getLeavesOfType('markdown').forEach((leaf) => {
        const view = leaf.view;
        if (!view || !view.file || !view.containerEl) return;
        if (view.file === file) view.containerEl.querySelectorAll('.markdown-reading-view').forEach((r) => fillTotals(r, text, this.folderOf(file)));
        else if (view.file.parent === file.parent && view.containerEl.querySelector('output[data-in="folder"]')) {
          const own = typeof view.getViewData === 'function' ? view.getViewData() : '';
          view.containerEl.querySelectorAll('.markdown-reading-view, .cm-content').forEach((r) => fillTotals(r, own, this.folderOf(view.file)));
        }
      });
    });
  }

  /** The numbers a property takes in the notes of `file`'s folder, from the library's index: for totals of a folder. */
  folderOf(file) {
    if (!file || !file.parent || !this.plugin.index) return null;
    return (key) => this.plugin.index.notes(file.parent.path === '/' ? null : file.parent)
      .flatMap((f) => valuesOf(this.plugin.notes.get(f, key)))
      .map((v) => (typeof v === 'number' ? v : numberIn(v)))
      .filter((n) => Number.isFinite(n));
  }

  /** Totals drawn where the block's place is not known (a note drawn for export): filled from the note on disk. */
  async fillFromFile(el, path) {
    const file = path && this.app.vault.getAbstractFileByPath(path);
    if (file && file.extension === 'md') fillTotals(el, await this.app.vault.cachedRead(file), this.folderOf(file));
  }

  /** Reading view: a control set in a block written into the note, at its place among its kind from the block on. */
  listenIn(root, ctx) {
    if (!ctx || typeof ctx.getSectionInfo !== 'function') return;
    sliders(root);
    // A block drawn inside another (an element holding Markdown) is not a block of the note: the one round it
    // writes. A control of a note embedded in this block is that note's: its own block writes it.
    const owns = (el) => !!root.parentElement && root.parentElement.classList.contains('markdown-preview-section') && indexIn(root, el) >= 0;
    const write = async (el, value) => {
      const index = indexIn(root, el);
      const info = ctx.getSectionInfo(root);
      const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
      if (index < 0 || !info || !file) return;
      const kind = kindOf(el);
      const from = (text) => text.split('\n').slice(0, info.lineStart).join('\n').length + (info.lineStart ? 1 : 0);
      // A fold drawn open because the note says so is not a change.
      const now = await this.app.vault.cachedRead(file);
      if (!controlChanges(now, kind, index, value, from(now)).length) return;
      if (el.ownerDocument.activeElement === el) this.refocus = { path: ctx.sourcePath, line: info.lineStart, kind, index };
      await this.plugin.notes.editText(file, (text) => applyChanges(text, controlChanges(text, kind, index, value, from(text))));
    };
    const on = (e) => {
      const el = e.target;
      if (e.drWritten || !isControl(el) || kindOf(el) === 'progress' || alone(el) || !owns(el)) return;
      e.drWritten = true;
      write(el, valueOf(el, kindOf(el)));
    };
    // A bar's writes are gathered while the keys are held.
    const slid = (e) => {
      const bar = barAt(e.target);
      if (e.drWritten || !bar || (e.type === 'click' && e.button !== 0) || !owns(bar)) return;
      e.drWritten = true;
      const next = slide(bar, e);
      if (next === null) return;
      clearTimeout(this.pending);
      this.pending = setTimeout(() => write(bar, next), 300);
    };
    root.addEventListener('change', on);
    root.addEventListener('toggle', on, true);
    root.addEventListener('keydown', slid);
    root.addEventListener('click', slid);
    // A control set by the keys and written, drawn again: the focus back on it, once Obsidian has put the block in the page.
    const again = this.refocus;
    if (again && again.path === ctx.sourcePath) {
      focusAgain(() => {
        const info = root.isConnected ? ctx.getSectionInfo(root) : null;
        if (!info || this.refocus !== again || info.lineStart !== again.line) return null;
        this.refocus = null;
        return root;
      }, again.kind, again.index);
    }
  }

  /** Every fold of a note opened, or closed. */
  async foldAll(file, open) {
    await this.plugin.notes.editText(file, (text) => applyChanges(text, controlsOf(text, 'details').map((d) => flagChange(text, d, 'open', open))));
  }

  /** The editor: the progress bar at the cursor (the first on its line where it is after them all) stepped by `by`. */
  stepBar(editor, by) {
    const text = editor.getValue();
    const cursor = editor.getCursor();
    const at = editor.posToOffset(cursor);
    const lineStart = at - cursor.ch;
    const bars = controlsOf(text, 'progress', lineStart).filter((b) => b.from <= lineStart + editor.getLine(cursor.line).length);
    if (!bars.length) return false;
    const index = Math.max(0, bars.findIndex((b) => at <= b.to));
    const { value, max } = barOf(text, bars[index]);
    const changes = controlChanges(text, 'progress', index, value + by * progressStep(max), lineStart);
    if (!changes.length) return true;
    editor.transaction({ changes: changes.map((c) => ({ from: editor.offsetToPos(c.from), to: editor.offsetToPos(c.to), text: c.insert })) });
    editor.setCursor(cursor);
    return true;
  }

  actions() {
    const onBar = (ctx) => /<progress\b/i.test(ctx.editor.getLine(ctx.editor.getCursor().line));
    return [
      { id: 'open-all-folds', name: 'Open every fold in this note', on: 'note', menu: false, run: (ctx) => this.foldAll(ctx.file, true) },
      { id: 'close-all-folds', name: 'Close every fold in this note', on: 'note', menu: false, run: (ctx) => this.foldAll(ctx.file, false) },
      { id: 'insert-progress', name: 'Insert a progress bar', on: 'editor', menu: false, run: (ctx) => ctx.editor.replaceSelection(progressTag()) },
      { id: 'progress-up', name: 'Step the progress bar up', on: 'editor', menu: false, when: onBar, run: (ctx) => this.stepBar(ctx.editor, 1) },
      { id: 'progress-down', name: 'Step the progress bar down', on: 'editor', menu: false, when: onBar, run: (ctx) => this.stepBar(ctx.editor, -1) },
    ];
  }
}
NoteControls.title = 'Controls in a note';
NoteControls.section = 'Notes';
NoteControls.about = 'A box ticked, a radio picked, a choice made, a fold opened or a progress bar set written into the note; totals of its tasks and tables drawn.';
