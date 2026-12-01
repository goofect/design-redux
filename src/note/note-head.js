/* ------------------------------------------------------------------ */
/* The note's head: its path and title on a line, the ledger under it  */
/*                                                                     */
/* The plugin's own parts, put in the note's own column wherever the   */
/* note is laid out (the editor's sizer, reading view's header), so    */
/* they scroll with the text: the path to its folder, grey words, on   */
/* the line of the inline title, which steps in by the path's measured */
/* width; under it the ledger of properties, the page tabs, space; at  */
/* its foot what links to it. The order is path, title, properties,    */
/* pages, text. Nothing of Obsidian's is moved; its own properties     */
/* block is hidden by the look.                                        */
/* ------------------------------------------------------------------ */

import { MarkdownView, TFile } from 'obsidian';
import { asButton, clear, el, nameRegion } from '../core/dom.js';
import { Feature } from '../core/feature.js';
import { addProperty, addRow, drawLedger, renameHere } from './ledger.js';
import { clearLinkedFrom, drawLinkedFrom, liftFeet } from './linked-from.js';

/** Where a note is laid out, each holding its inline title: the editor's sizer and reading view's header. The note's own, not an embed's. */
function placesOf(view) {
  const own = (node) => !node.parentElement || !node.parentElement.closest('.cm-sizer, .markdown-preview-sizer, .embedded-backlinks');
  const root = view.contentEl;
  const editing = Array.from(root.querySelectorAll('.markdown-source-view .cm-sizer')).filter(own);
  const reading = Array.from(root.querySelectorAll('.markdown-preview-view .markdown-preview-sizer')).filter(own)
    .map((sizer) => sizer.querySelector(':scope > .mod-header')).filter(Boolean);
  return editing.concat(reading);
}

const childOf = (parent, cls) => Array.from(parent.children).find((c) => c.classList.contains(cls)) || null;

/**
 * The plugin's parts round a note's title, in every place the note is laid
 * out, made where missing: [{ folder, head }]. The folder goes right before
 * the title; the head right after it, or after Obsidian's own properties
 * when they follow the title, so the page tabs stand over the text they
 * switch. Any feature may fill its own part of the head.
 */
export function noteHeads(view) {
  return placesOf(view).map((place) => {
    const doc = place.ownerDocument;
    const title = childOf(place, 'inline-title');
    let folder = childOf(place, 'dr-note-place');
    if (!folder) {
      // The way to the note's folder, over its title: a navigation.
      folder = doc.createElement('nav');
      folder.className = 'dr dr-note-place';
    }
    const before = title || place.firstChild;
    if (folder.nextSibling !== before || folder.parentNode !== place) place.insertBefore(folder, before);
    let head = childOf(place, 'dr-note-head');
    if (!head) {
      // Under the title, the note's header: its properties a section, its pages a navigation.
      head = doc.createElement('header');
      head.className = 'dr dr-note-head';
      // Named by unseen words in the header itself: the section and the navigation are emptied on each draw.
      nameRegion(el(head, 'section', 'dr-note-props'), 'Properties', head);
      nameRegion(el(head, 'nav', 'dr-note-pages'), 'Pages', head);
      nameRegion(folder, 'Folder', head);
    }
    let after = title || folder;
    if (after.nextElementSibling && after.nextElementSibling !== head && after.nextElementSibling.classList.contains('metadata-container')) after = after.nextElementSibling;
    if (after.nextSibling !== head) place.insertBefore(head, after.nextSibling);
    return { folder, head };
  });
}

/** Takes away the parts round a note's title that have nothing in them. */
export function tidyNoteHeads(view) {
  placesOf(view).forEach((place) => {
    const folder = childOf(place, 'dr-note-place');
    if (folder && !folder.firstChild) folder.remove();
    const head = childOf(place, 'dr-note-head');
    if (head && !Array.from(head.children).some((part) => !part.classList.contains('dr-unseen') && part.firstChild)) head.remove();
  });
}

/**
 * Puts the inline title after the path, on its line, `width` in (script-set geometry, on the plugin's path and on the
 * title's own style, never its place); 0 puts it back under the path, or where it was. Obsidian moves its one title
 * between the editor and reading view, so every title in the view is then set by the path right before it: stepped in
 * after a lifted one, and put back anywhere else; the two never disagree.
 */
function beside(folder, width) {
  const title = folder.parentElement ? childOf(folder.parentElement, 'inline-title') : null;
  if (width > 0 && title && folder.nextElementSibling === title) {
    folder.style.setProperty('--dr-lift', '1');
    title.style.setProperty('--dr-path', `${Math.ceil(width)}px`);
  } else folder.style.removeProperty('--dr-lift');
  const view = folder.closest('.view-content') || folder.parentElement;
  if (!view) return;
  view.querySelectorAll('.inline-title').forEach((t) => {
    const path = t.previousElementSibling;
    if (!(path && path.classList.contains('dr-note-place') && path.style.getPropertyValue('--dr-lift'))) t.style.removeProperty('--dr-path');
  });
}

/** Puts the title beside its path when the path is on one line and shown, under it otherwise. */
function fit(folder) {
  if (!folder.isConnected) return;
  const box = folder.getBoundingClientRect();
  const line = parseFloat(folder.ownerDocument.defaultView.getComputedStyle(folder).lineHeight) || box.height;
  beside(folder, folder.firstChild && box.height > 0 && box.height < line * 1.5 ? box.width : 0);
}

/** Every note view open in the workspace. */
export function noteViews(app) {
  return app.workspace.getLeavesOfType('markdown').map((l) => l.view).filter((v) => v instanceof MarkdownView && v.file instanceof TFile);
}

/** The note views open on `file`. */
export const viewsOf = (app, file) => noteViews(app).filter((v) => v.file === file);

export class NotePage extends Feature {
  register() {
    // Reading view builds the header that holds the title as it renders, after file-open and layout-change have fired:
    // each render asks for one redraw a moment later, so the head is drawn once that header is there.
    this.plugin.registerMarkdownPostProcessor(() => this.on && this.soon());
  }

  /** One redraw a moment from now, however many ask for it in between. */
  soon() {
    if (this.pending) return;
    this.pending = setTimeout(() => {
      this.pending = null;
      if (this.on) this.drawAll();
    }, 50);
  }

  enable() {
    const ws = this.app.workspace;
    const draw = () => this.drawAll();
    this.add(() => { clearTimeout(this.pending); this.pending = null; });
    // The path's width, measured whenever it changes (drawn, wrapped, shown after being hidden) or the title comes or
    // goes beside it: the title steps in by it. A watcher a window.
    this.paths = new Map();
    this.add(() => { this.paths.forEach((o) => o.disconnect()); this.paths.clear(); });
    this.listen(ws, 'design-redux:links', () => noteViews(this.app).forEach((view) => drawLinkedFrom(this.plugin, view)));
    // The editor's room past the text's end follows its height: the foot is lifted by it again.
    this.listen(ws, 'resize', () => setTimeout(() => noteViews(this.app).forEach(liftFeet), 50));
    this.redrawOn(ws, ['file-open', 'layout-change', 'design-redux:settings', 'design-redux:renamed', 'design-redux:page'], draw);
    // A note's properties changed: its ledger, and those of the notes beside it, whose folder's form may have changed
    // with them (but one being typed in).
    const typing = (view) => !!view.containerEl.querySelector('.dr-note-head input');
    this.listen(ws, 'design-redux:props', (file) => noteViews(this.app).forEach((view) => (view.file === file || (view.file.parent === file.parent && !typing(view))) && this.draw(view)));
    // In the note itself: its text's menu and its tab's offer Add a property, which opens the row under its title.
    const offer = (menu, file) => file instanceof TFile && file.extension === 'md' && menu.addItem((i) => i.setTitle('Add a property').setIcon('circle-plus').setSection('action').onClick(() => this.addTo(file)));
    this.listen(ws, 'editor-menu', (menu, editor, info) => offer(menu, info && info.file));
    this.listen(ws, 'file-menu', (menu, file, source) => (source === 'tab-header' || source === 'more-options') && offer(menu, file));
    this.add(() => noteViews(this.app).forEach((view) => {
      noteHeads(view).forEach(({ folder, head }) => {
        clear(folder);
        clear(head.querySelector('.dr-note-props'));
        beside(folder, 0);
      });
      tidyNoteHeads(view);
      clearLinkedFrom(view);
    }));
    this.drawAll();
  }

  /**
   * Obsidian's own ways to add a property (Add file property, its ⌘; and "---" typed at a note's top) open a row in
   * its properties block, which the look hides: while it does, they open the ledger's row instead. Its editor of
   * properties is not public: reached through a note's view, behind checks, and given back as it was.
   */
  takeAddProperty() {
    if (this.taken) return;
    const editor = noteViews(this.app).map((v) => v.metadataEditor).find((m) => m && typeof m.addProperty === 'function');
    if (!editor) return;
    const kind = Object.getPrototypeOf(editor);
    const own = kind.addProperty;
    const feature = this;
    const hidden = (block) => {
      const body = block && block.ownerDocument && block.ownerDocument.body;
      return !!body && body.classList.contains('dr-active') && body.classList.contains('dr-region-workspace') && !!block.closest('.workspace-leaf-content[data-type="markdown"]');
    };
    const addProperty = function addProperty(key, ...rest) {
      const file = this.owner && this.owner.file;
      if (!key && feature.on && file instanceof TFile && hidden(this.containerEl)) return void feature.addTo(file);
      return own.call(this, key, ...rest);
    };
    kind.addProperty = addProperty;
    this.taken = true;
    this.add(() => {
      if (kind.addProperty === addProperty) kind.addProperty = own;
      this.taken = false;
    });
  }

  drawAll() {
    this.takeAddProperty();
    noteViews(this.app).forEach((view) => this.draw(view));
  }

  /** Draws a view's heads; `edited` when a value's own edit asks, which may draw over its field. */
  draw(view, edited) {
    const file = view.file;
    const chain = [];
    for (let f = file.parent; f && f.path !== '/'; f = f.parent) chain.unshift(f);
    noteHeads(view).forEach(({ folder, head }) => {
      // A value being typed is not drawn over: its own Enter, Escape or leaving draws the head again.
      const typing = head.ownerDocument.activeElement;
      if (!edited && typing && typing.tagName === 'INPUT' && head.contains(typing)) return;
      clear(folder);
      // The path: each folder down to the note's, grey words that go there, a slash after each; the title follows it.
      chain.forEach((f) => {
        asButton(el(folder, 'span', 'dr-note-folder', f.name), `Open ${f.name}`, () => this.plugin.showFolder(f));
        el(folder, 'span', 'dr-muted', '/').setAttribute('aria-hidden', 'true');
      });
      if (chain.length) this.measure(folder);
      else {
        beside(folder, 0);
        const watching = this.paths.get(folder.ownerDocument.defaultView);
        if (watching) watching.size.unobserve(folder);
      }
      // The properties: the ledger, a row each, edited where they stand.
      const ledger = clear(head.querySelector('.dr-note-props'));
      drawLedger(this.plugin, ledger, file, () => this.draw(view, true));
    });
    tidyNoteHeads(view);
    drawLinkedFrom(this.plugin, view);
  }

  /**
   * Fits a path now, and watches it: its size (wrapped, shown after being hidden) and what stands after it (Obsidian's
   * title moving in or out), so the title beside it steps in by its width, or stays under it when it takes more than a line.
   */
  measure(folder) {
    fit(folder);
    const win = folder.ownerDocument.defaultView;
    if (!win || typeof win.ResizeObserver !== 'function' || typeof win.MutationObserver !== 'function') return;
    if (!this.paths.has(win)) {
      const due = new Set();
      let frame = 0;
      const later = (path) => {
        if (path) due.add(path);
        if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; due.forEach(fit); due.clear(); });
      };
      this.paths.set(win, {
        size: new win.ResizeObserver((entries) => entries.forEach((e) => later(e.target))),
        moves: new win.MutationObserver((changes) => changes.forEach((c) => later(childOf(c.target, 'dr-note-place')))),
        disconnect() { this.size.disconnect(); this.moves.disconnect(); if (frame) win.cancelAnimationFrame(frame); },
      });
    }
    const watch = this.paths.get(win);
    watch.size.observe(folder);
    watch.moves.observe(folder.parentElement, { childList: true }); // scoped: the place the path stands in, its children only, fitted once a frame
  }

  /** Adds a property under the note's title, in the view that shows it (the one in front first); a sheet asks where none does. */
  addTo(file) {
    if (this.on) {
      const front = this.app.workspace.getActiveViewOfType(MarkdownView);
      const views = viewsOf(this.app, file).sort((a, b) => (b === front) - (a === front));
      for (const view of views) {
        const shown = typeof view.getMode === 'function' && view.getMode() === 'preview' ? '.markdown-preview-view' : '.markdown-source-view';
        const head = noteHeads(view).map((h) => h.head).find((h) => h.closest(shown));
        if (head) return addRow(this.plugin, head.querySelector('.dr-note-props'), file);
      }
    }
    return addProperty(this.plugin, file);
  }

  actions() {
    return [
      { id: 'add-property', icon: 'circle-plus', name: 'Add a property to this note', on: 'note', group: 'Properties', menu: 'Add a property', run: (ctx) => this.addTo(ctx.file) },
      // On a property's row: renamed or taken out of this note, or another added where they stand.
      { id: 'property-rename', icon: 'pencil', name: 'Rename…', on: 'property', palette: false, when: (ctx) => ctx.present, run: (ctx) => renameHere(this.plugin, ctx.file, ctx.key) },
      { id: 'property-add', icon: 'circle-plus', name: 'Add a property', on: 'property', palette: false, run: (ctx) => (ctx.host ? addRow(this.plugin, ctx.host, ctx.file) : this.addTo(ctx.file)) },
      { id: 'property-remove', icon: 'trash-2', name: 'Remove', on: 'property', palette: false, section: 'danger', when: (ctx) => ctx.present, run: (ctx) => this.plugin.notes.write(ctx.file, (fm) => delete fm[ctx.key], { undo: `${ctx.key} removed.` }) },
    ];
  }
}
NotePage.key = 'notePage';
NotePage.title = 'Note page';
NotePage.section = 'Notes';
NotePage.about = 'A note’s path and title on a line, its properties under it, edited where they stand, and at its foot the notes that link to it.';
