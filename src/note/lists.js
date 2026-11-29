/* ------------------------------------------------------------------ */
/* Numbered lists, two ways                                            */
/*                                                                     */
/* The way that keeps in step with Obsidian: a note's numbered lists   */
/* are Obsidian's own (1. items, nested by indent), and its `numbering` */
/* property says how they read, an outline (1.1.) or a style a level   */
/* (1 a i). Obsidian does everything a list does; the plugin only      */
/* draws each item's label, in the editor and in reading view          */
/* (numbering.js). Four commands set it, making the selected lines a   */
/* list first.                                                         */
/*                                                                     */
/* And markers written as text, a., i., 1.1., which are paragraphs to  */
/* Obsidian: drawn as Obsidian's own numbered lists are, and what      */
/* Markdown takes for code under them as the text it is                */
/* (outline-text.js). Typing in them is Obsidian's, as in any text;    */
/* two commands move an item with what is under it (list-editing.js).  */
/* ------------------------------------------------------------------ */

import { editorInfoField, editorLivePreviewField } from 'obsidian';
import { Feature } from '../core/feature.js';
import { listLines, numberLines } from './lists-editor.js';
import { rebuildList } from './lists-reading.js';
import { ListEditing } from './list-editing.js';
import { measurer } from './list-markers.js';
import { codeAsText } from './outline-text.js';
import { renderOwnLists } from './own-lists.js';
import { NUMBERING, numberingText, numberRendered, outlineToReal, parseNumbering, toRealList } from './numbering.js';

export class MarkedLists extends Feature {
  register() {
    this.editing = new ListEditing();
    this.fonts = new Map(); // a measurer by font
    this.registerEditor();
    this.plugin.registerMarkdownPostProcessor((el, ctx) => this.on && this.render(el, ctx));
  }

  /** A measurer in a font, made once. */
  measure(doc, font, size) {
    if (!this.fonts.has(font)) this.fonts.set(font, measurer(doc, font, size));
    return this.fonts.get(font);
  }

  enable() {
    const measure = (view) => {
      const style = view.contentDOM.ownerDocument.defaultView.getComputedStyle(view.contentDOM);
      const size = parseFloat(style.fontSize) || 16;
      return this.measure(view.contentDOM.ownerDocument, [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].filter(Boolean).join(' '), size);
    };
    const live = (state) => !editorLivePreviewField || state.field(editorLivePreviewField, false) !== false;
    const fileOf = (state) => {
      const info = editorInfoField ? state.field(editorInfoField, false) : null;
      return (info && info.file) || null;
    };
    const numberingOf = (state) => this.numberingOf(fileOf(state));
    const pathOf = (state) => (fileOf(state) || { path: '' }).path;
    // The editor's measure, kept for the part that has no view.
    const measured = (view) => (this.width = measure(view));
    this.useEditor(listLines(measured), numberLines(numberingOf, live, measure), ...codeAsText(this.app, pathOf, live, () => this.width || ((t) => t.length * 8)));
    // A note's numbering changed: its editors and reading views drawn again.
    this.known = new Map();
    this.listen(this.app.metadataCache, 'changed', (file) => {
      const now = JSON.stringify(this.numberingOf(file));
      if ((this.known.has(file.path) ? this.known.get(file.path) : 'null') === now) return;
      this.known.set(file.path, now);
      if (typeof this.app.workspace.updateOptions === 'function') this.app.workspace.updateOptions();
      this.redrawReading();
    });
    this.redrawReading();
    this.add(() => this.redrawReading()); // the feature is off by now: the lists go back to the paragraphs they were
  }

  /**
   * Numbers the note's lists one way, then sets the note's `numbering`.
   * The selected lines are made one of Obsidian's lists first; for an
   * outline, only the outline numbers written as text among them (2.1.)
   * are, and with nothing selected, those in the whole note, so a note
   * written that way becomes Obsidian's lists without its other lines
   * moving. One change, one Undo.
   */
  async numberAs(ctx, text) {
    const { editor, view, file } = ctx;
    const picked = editor.somethingSelected();
    const outline = parseNumbering(text).outline;
    if (picked || outline) {
      const from = picked ? editor.getCursor('from').line : 0;
      const to = picked ? editor.getCursor('to').line : editor.lineCount() - 1;
      const lines = [];
      for (let i = from; i <= to; i++) lines.push(editor.getLine(i));
      const config = (k) => (typeof this.app.vault.getConfig === 'function' ? this.app.vault.getConfig(k) : undefined);
      const unit = config('useTab') === false ? ' '.repeat(config('tabSize') || 4) : '\t';
      const written = outline ? outlineToReal(lines, unit) : lines;
      const made = outline && (written.some((l, i) => l !== lines[i]) || !picked) ? written : toRealList(lines, unit);
      const changes = made.map((l, i) => (l === lines[i] ? null : { from: { line: from + i, ch: 0 }, to: { line: from + i, ch: lines[i].length }, text: l })).filter(Boolean);
      if (changes.length) {
        editor.transaction({ changes });
        // Saved before the property is written, so the note is not written twice at once.
        if (view && typeof view.save === 'function') await view.save();
      }
    }
    if (file) await this.plugin.notes.write(file, (fm) => (fm[NUMBERING] = text));
  }

  /** Reading view: each paragraph or numbered item whose lines end in lettered, roman or outline items has them made a list. */
  render(root, ctx) {
    const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(root) : null;
    // With its place in the note known, a list written as text is rendered as Obsidian's own (own-lists.js).
    if (info && renderOwnLists(this.app, root, ctx, info, () => this.redrawSoon())) return;
    const source = info ? info.text.split('\n').slice(info.lineStart, info.lineEnd + 1) : null;
    Array.from(root.querySelectorAll('p, li')).concat(/^(P|LI)$/.test(root.tagName) ? [root] : []).forEach((block) => rebuildList(block, source));
    const numbering = ctx && ctx.sourcePath ? this.numberingOf(this.app.vault.getFileByPath(ctx.sourcePath)) : null;
    if (numbering) numberRendered(root, numbering);
  }

  /** How a note's numbered lists read, by its `numbering` property; null as Obsidian numbers them. */
  numberingOf(file) {
    const cache = file ? this.app.metadataCache.getFileCache(file) : null;
    return parseNumbering(cache && cache.frontmatter ? cache.frontmatter[NUMBERING] : null);
  }

  /** Reading views drawn again, so a list is made, or undone, in what is already open. */
  /** Reading view drawn again, once however many ask, and not more than once a second. */
  redrawSoon() {
    const now = Date.now();
    if (this.redrawn && now - this.redrawn < 1000) return;
    this.redrawn = now;
    setTimeout(() => this.on && this.redrawReading(), 0);
  }

  redrawReading() {
    this.app.workspace.getLeavesOfType('markdown').forEach((leaf) => {
      const preview = leaf.view && leaf.view.previewMode;
      if (preview && typeof preview.rerender === 'function') preview.rerender(true);
    });
  }

  actions() {
    const number = (id, name, styles) => ({ id, name, on: 'editor', menu: false, run: (ctx) => this.numberAs(ctx, numberingText(parseNumbering(styles))) });
    // An item of a list written as text moved past its neighbour, with what is under it; the list counts on.
    const onItem = (ctx) => !!this.editing.item(ctx.editor);
    return [
      { id: 'move-list-item-up', name: 'Move list item up, with what is under it', on: 'editor', menu: false, when: onItem, run: (ctx) => this.editing.move(ctx.editor, -1) },
      { id: 'move-list-item-down', name: 'Move list item down, with what is under it', on: 'editor', menu: false, when: onItem, run: (ctx) => this.editing.move(ctx.editor, 1) },
      number('make-outline-list', 'Number this note’s lists as an outline, 1.1. (and make the selected lines a list)', '1.1'),
      number('number-lists-mixed', 'Number this note’s lists 1., a., i. (and make the selected lines a list)', '1 a i'),
      number('make-lettered-list', 'Number this note’s lists a., i. (and make the selected lines a list)', 'a i'),
      number('make-roman-numeral-list', 'Number this note’s lists i., a. (and make the selected lines a list)', 'i a'),
    ];
  }
}
