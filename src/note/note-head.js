/* ------------------------------------------------------------------ */
/* The note's head: its folder over the title, the ledger under it     */
/*                                                                     */
/* The plugin's own parts, put in the note's own column wherever the   */
/* note is laid out (the editor's sizer, reading view's header), so    */
/* they scroll with the text: the folder as a label over the inline    */
/* title; under it the ledger of properties, the page tabs, space.     */
/* The order is folder, title, properties, pages, text. Nothing of     */
/* Obsidian's is moved; its own properties block is hidden by the look.*/
/* ------------------------------------------------------------------ */

import { MarkdownView, TFile } from 'obsidian';
import { asButton, clear, el, nameRegion } from '../core/dom.js';
import { Feature } from '../core/feature.js';
import { ask } from '../ui/sheet.js';
import { addProperty, addRow, drawLedger } from './ledger.js';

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
    this.redrawOn(ws, ['file-open', 'layout-change', 'design-redux:settings', 'design-redux:renamed', 'design-redux:page'], draw);
    this.listen(ws, 'design-redux:props', (file) => viewsOf(this.app, file).forEach((view) => this.draw(view)));
    // In the note itself: its text's menu and its tab's offer Add a property, which opens the row under its title.
    const offer = (menu, file) => file instanceof TFile && file.extension === 'md' && menu.addItem((i) => i.setTitle('Add a property').setIcon('circle-plus').setSection('action').onClick(() => this.addTo(file)));
    this.listen(ws, 'editor-menu', (menu, editor, info) => offer(menu, info && info.file));
    this.listen(ws, 'file-menu', (menu, file, source) => (source === 'tab-header' || source === 'more-options') && offer(menu, file));
    this.add(() => noteViews(this.app).forEach((view) => {
      noteHeads(view).forEach(({ folder, head }) => {
        clear(folder);
        clear(head.querySelector('.dr-note-props'));
      });
      tidyNoteHeads(view);
    }));
    this.drawAll();
  }

  drawAll() {
    noteViews(this.app).forEach((view) => this.draw(view));
  }

  /** Draws a view's heads; `edited` when a value's own edit asks, which may draw over its field. */
  draw(view, edited) {
    const file = view.file;
    const parent = file.parent && file.parent.path !== '/' ? file.parent : null;
    noteHeads(view).forEach(({ folder, head }) => {
      // A value being typed is not drawn over: its own Enter, Escape or leaving draws the head again.
      const typing = head.ownerDocument.activeElement;
      if (!edited && typing && typing.tagName === 'INPUT' && head.contains(typing)) return;
      clear(folder);
      if (parent) {
        const label = el(folder, 'span', 'dr-link dr-note-folder', parent.name);
        asButton(label, `Open ${parent.name}`, () => this.plugin.showFolder(parent));
      }
      // The properties: the ledger, a ruled row each, edited where they stand.
      const ledger = clear(head.querySelector('.dr-note-props'));
      drawLedger(this.plugin, ledger, file, () => this.draw(view, true));
    });
    tidyNoteHeads(view);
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
      // In a folder, the properties listed first there; at the vault's top, everywhere's.
      { id: 'panel-folder-properties', icon: 'list-start', name: 'Properties listed first in this folder…', on: 'folder', group: 'Properties', menu: 'Listed first…', run: async (ctx) => {
        const top = ctx.folder.path === '/';
        const views = Object.assign({}, this.settings.panelFolderViews);
        const now = views[ctx.folder.path];
        const main = await ask(this.app, { title: top ? 'Listed first, everywhere' : `Listed first, in ${ctx.folder.name}`, label: 'Properties, with commas between', value: now && !top ? now.main : this.settings.panelPrimaryProps, action: 'Keep' });
        if (main === null) return;
        const kept = String(main).trim();
        if (top) this.settings.panelPrimaryProps = kept;
        else if (kept) views[ctx.folder.path] = { main: kept };
        else delete views[ctx.folder.path];
        this.settings.panelFolderViews = views;
        await this.plugin.saveSettings();
      } },
    ];
  }
}
NotePage.key = 'notePage';
NotePage.title = 'Note page';
NotePage.section = 'Notes';
NotePage.about = 'A note’s folder over its title, and its properties under it, edited where they stand.';
