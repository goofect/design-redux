/* ------------------------------------------------------------------ */
/* A note, out of the vault: copied as formatted text, or a web page   */
/*                                                                     */
/* The clipboard's rich text, offered as a command and in the note's   */
/* menus, nothing on the screen: pasted into mail or a document, the   */
/* note keeps its headings, lists and emphasis. As a web page, one     */
/* .html file beside the note, its images in it (web-page.js).         */
/* ------------------------------------------------------------------ */

import { Component, MarkdownRenderer, Notice, TFile } from 'obsidian';
import { copyText } from '../core/dom.js';
import { Feature } from '../core/feature.js';
import { confirm } from '../ui/sheet.js';
import { noteBody, webPage } from './web-page.js';

/** A note drawn as Obsidian draws it, in an element of its own; its links to other notes are left as their words, which mean nothing outside the vault. */
export async function renderNote(app, file) {
  const doc = activeDocument;
  const host = doc.createElement('div');
  const component = new Component();
  component.load();
  try {
    await MarkdownRenderer.render(app, noteBody(await app.vault.cachedRead(file)), host, file.path, component);
  } finally {
    component.unload();
  }
  host.querySelectorAll('a.internal-link').forEach((a) => a.replaceWith(doc.createTextNode(a.textContent)));
  host.querySelectorAll('.frontmatter, .frontmatter-container, .metadata-container, button, input').forEach((n) => n.remove());
  return host;
}

export class NoteOut extends Feature {
  /** Puts the note on the clipboard twice over: as formatted text, and as its Markdown for where formatting can't go. */
  async copyFormatted(file) {
    const markdown = noteBody(await this.app.vault.cachedRead(file));
    const host = await renderNote(this.app, file);
    const clip = typeof navigator !== 'undefined' && navigator.clipboard;
    if (!clip || typeof clip.write !== 'function' || typeof ClipboardItem !== 'function') return copyText(markdown, 'Copied as Markdown: this system takes no formatted text.');
    try {
      await clip.write([new ClipboardItem({
        'text/html': new Blob([new XMLSerializer().serializeToString(host)], { type: 'text/html' }),
        'text/plain': new Blob([markdown], { type: 'text/plain' }),
      })]);
      new Notice(`${file.basename} copied as formatted text.`);
      return true;
    } catch (err) {
      return copyText(markdown, 'Copied as Markdown: the clipboard took no formatted text.');
    }
  }

  /**
   * Writes `text` to the vault at `path`, made or replaced. A file there the plugin did not write (no generator of
   * its own) is replaced only on a yes. Returns whether it was written.
   */
  async writeExport(path, text) {
    const there = this.app.vault.getAbstractFileByPath(path);
    if (!there) return void (await this.app.vault.create(path, text)) || true;
    if (!(there instanceof TFile)) return false;
    const old = await this.app.vault.read(there);
    if (!old.includes('content="Design Redux"') && !(await confirm(this.app, { title: `Replace ${there.name}?`, text: 'A file of that name is there, not made by an export. Replacing it loses what it holds.', action: 'Replace' }))) return false;
    await this.app.vault.modify(there, text);
    return true;
  }

  /** The note as a web page, written beside it: name.html, its images in it. */
  async exportPage(file) {
    const path = file.path.replace(/\.md$/, '.html');
    const page = await webPage(this.app, file);
    if (await this.writeExport(path, page)) new Notice(`Exported to ${path}.`);
  }

  actions() {
    return [
      { id: 'export-web-page', rank: 1, icon: 'globe', name: 'Export this note as a web page', on: 'note', section: 'action', group: 'Share', menu: 'Export as a web page', run: (ctx) => this.exportPage(ctx.file) },
      { id: 'copy-note-formatted', rank: 2, icon: 'clipboard-copy', name: 'Copy note as formatted text', on: 'note', section: 'action', group: 'Share', menu: 'Copy as formatted text', run: (ctx) => this.copyFormatted(ctx.file) },
    ];
  }
}
