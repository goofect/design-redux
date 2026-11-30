/* ------------------------------------------------------------------ */
/* Controls in a note that write back, and totals drawn from it        */
/*                                                                     */
/* A box ticked, a radio picked, a choice made from a list, a fold     */
/* opened or closed, or a progress bar set (pressed along, or with the */
/* arrows, Home and End: a slider to a screen reader), in reading view */
/* or live preview, is written into the note's text (checked,          */
/* selected, open, value), so it is so when the note is opened again   */
/* and wherever it is read. A control's place in the text is found     */
/* from where it is drawn: the block of reading view, the widget of    */
/* live preview, and its order among its kind there. Set by the keys,  */
/* it keeps the focus when it is drawn again. Totals are drawn, not    */
/* written: a progress bar of the note's tasks done (<progress         */
/* data-of="tasks">), the sum of a column of its tables, Markdown's or */
/* HTML's (<output data-sum="Price">), drawn again as the note         */
/* changes. Commands open or close every fold, and step the bar at the */
/* cursor.                                                             */
/* ------------------------------------------------------------------ */

import { ViewPlugin } from '@codemirror/view';
import { codeLines } from '../core/text.js';
import { Feature } from '../core/feature.js';
import { applyChanges, attrChange, attrOf, flagChange, htmlElements } from './html-edit.js';
import { cellWords, htmlTables } from './html-table.js';
import { progressTag } from './html-text.js';

/* The controls, as text. */

const KIND_OF = (text, el) => {
  if (el.name === 'select' || el.name === 'details') return el.name;
  // A bar of the note's tasks is drawn from them, not set.
  if (el.name === 'progress') return attrOf(text, el, 'data-of') === null ? 'progress' : null;
  const type = el.name === 'input' && (attrOf(text, el, 'type') || '').toLowerCase();
  return type === 'checkbox' || type === 'radio' ? type : null;
};

/** The controls written in `text` at or after `from`, of `kind` ('checkbox', 'radio', 'select', 'details', 'progress'), in order. */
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
 * not, a fold open or not, a radio picked (the others of its group left), a list's `value`th choice picked, a bar's
 * value (kept within it). [{ from, to, insert }], none where it is so already.
 */
export function controlChanges(text, kind, index, value, from = 0) {
  const el = controlsOf(text, kind, from)[index];
  if (!el) return [];
  const flag = (e, name, on) => flagChange(text, e, name, on);
  if (kind === 'checkbox') return [flag(el, 'checked', !!value)].filter(Boolean);
  if (kind === 'details') return [flag(el, 'open', !!value)].filter(Boolean);
  if (kind === 'progress') return [attrChange(text, el, 'value', clampProgress(value, barOf(text, el).max))].filter(Boolean);
  if (kind === 'radio') {
    const group = attrOf(text, el, 'name');
    const others = group ? controlsOf(text, 'radio').filter((r) => r !== el && attrOf(text, r, 'name') === group) : [];
    return [flag(el, 'checked', true), ...others.map((r) => flag(r, 'checked', false))].filter(Boolean);
  }
  const options = htmlElements(text).filter((o) => o.name === 'option' && o.from > el.from && o.to < el.to);
  return options.map((o, i) => flag(o, 'selected', i === value)).filter(Boolean);
}

/* Totals, as text. */

/** A note's tasks: { done, all }, its code passed over. */
export function tasksOf(text) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  let done = 0;
  let all = 0;
  lines.forEach((line, i) => {
    const m = !code.has(i) && /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]/.exec(line);
    if (!m) return;
    all += 1;
    if (m[1] !== ' ') done += 1;
  });
  return { done, all };
}

/** A cell's number: its tags and all but the digits, point and sign left out; NaN where it has none. */
const numberIn = (words) => parseFloat(String(words).replace(/<[^>]*>/g, '').replace(/[^\d.-]/g, ''));

/** The sum of the numbers under `column` (a heading of a table, any case) in the note's tables, Markdown's and HTML's. */
export function columnSum(text, column) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const want = String(column).trim().toLowerCase();
  let sum = 0;
  const add = (words) => { const n = numberIn(words); if (Number.isFinite(n)) sum += n; };
  for (let i = 0; i + 1 < lines.length; i++) {
    if (code.has(i) || !lines[i].includes('|') || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) continue;
    const at = cells(lines[i]).findIndex((c) => c.toLowerCase() === want);
    let j = i + 2;
    for (; j < lines.length && lines[j].includes('|') && !code.has(j); j++) if (at >= 0) add(cells(lines[j])[at] || '');
    i = j - 1;
  }
  htmlTables(text).forEach((t) => {
    const col = (t.grid[0] || []).findIndex((c) => c && cellWords(text, c).replace(/<[^>]*>/g, '').trim().toLowerCase() === want);
    // A cell joined down is counted once, in the row it starts in.
    if (col >= 0) t.grid.slice(1).forEach((row, r) => { const c = row[col]; if (c && c.row === r + 1 && c.col === col) add(cellWords(text, c)); });
  });
  return Math.round(sum * 100) / 100;
}

/* Drawn. */

const CONTROLS = 'input[type="checkbox"]:not(.task-list-item-checkbox), input[type="radio"], select, details, progress:not([data-of])';
const TOTALS = 'progress[data-of="tasks"], output[data-sum]';
const WIDGET = '.cm-html-embed, .cm-embed-block';
const kindOf = (el) => ({ SELECT: 'select', DETAILS: 'details', PROGRESS: 'progress' }[el.tagName] || el.type);
const valueOf = (el, kind) => (kind === 'select' ? el.selectedIndex : kind === 'details' ? el.open : kind === 'progress' ? Number(el.value) : el.checked);
const isControl = (el) => !!el && typeof el.matches === 'function' && el.matches(CONTROLS);
const STEP_KEYS = new Set(['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
const barAt = (el) => (el && typeof el.closest === 'function' ? el.closest('progress:not([data-of])') : null);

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
      if (feature.on && isControl(e.target) && kindOf(e.target) !== 'progress') this.set(e.target, valueOf(e.target, kindOf(e.target)));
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
    this.view.requestMeasure({ read: () => null, write: () => { fillTotals(this.view.contentDOM, this.view.state.doc.toString()); sliders(this.view.contentDOM); } });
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
      if (e.drWritten || !isControl(el) || kindOf(el) === 'progress' || !owns(el)) return;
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
