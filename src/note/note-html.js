/* ------------------------------------------------------------------ */
/* The HTML a note holds                                               */
/*                                                                     */
/* Markdown leaves out some of what HTML can say; a note may say it    */
/* with the tags, and the commands write them, round the selection or  */
/* at the cursor, and take them off again. Nothing is drawn but what   */
/* the note says.                                                      */
/*   Add HTML…: what HTML can add, named in plain words with the       */
/*     markup it writes, written readably round the selection, the     */
/*     words to type over or the value to change left selected.        */
/*   An element holding Markdown, a blank line round it, as on GitHub: */
/*     drawn whole in both views, the Markdown inside it               */
/*     (html-blocks.js, html-draw.js).                                 */
/*   Superscript and subscript: x^2^ and H~2~O (Pandoc's spelling) or  */
/*     <sup> and <sub>; in reading view the short spelling is raised    */
/*     and lowered.                                                    */
/*   A disclosure: <details>, its first line the <summary>.            */
/*   A heading group: <hgroup>, a heading and the line under it.       */
/*   The HTML round the cursor taken off (its words kept), changed     */
/*     for another part round the same words, or its values selected   */
/*     one by one to type over (html-edit.js).                         */
/*   A heading's section put in a block (a box, columns…) as one, and  */
/*     another part added like the one the cursor is in: a column, a   */
/*     cell of a grid, a fold of a group.                              */
/*   The person's own parts: HTML they wrote, kept under a name and    */
/*     offered first by Add HTML…, its words where the selection goes. */
/* Controls that write back (a progress bar among them) are            */
/* html-controls.js's; tables html-table.js's; help writing HTML,      */
/* suggestions and the check, html-assist.js's.                        */
/* ------------------------------------------------------------------ */

import { Notice } from 'obsidian';
import { codeLines } from '../core/text.js';
import { Feature } from '../core/feature.js';
import { choose } from '../ui/choose.js';
import { ask } from '../ui/sheet.js';
import { fileOfState, isLive } from './editor-state.js';
import { htmlBlocks } from './html-blocks.js';
import { htmlBlocksField, renderHtmlBlocks } from './html-draw.js';
import { htmlAt, innerOf, isBlockElement, nextValue, partOf, takeOff } from './html-edit.js';
import { HTML_PARTS, SCRIPT_MARKS, findScripts, isBlockHtml, shownHtml, toggleDetails, toggleHeadingGroup, toggleScript, writeHtml } from './html-text.js';
import { redrawSoon } from './reading-runs.js';

export class NoteHtml extends Feature {
  register() {
    this.registerEditor();
    this.plugin.registerMarkdownPostProcessor((el, ctx) => {
      if (!this.on) return;
      const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(el) : null;
      if (info && renderHtmlBlocks(this.app, el, ctx, info, () => redrawSoon(this.app))) return;
      this.render(el);
    });
  }

  enable() {
    this.useEditor(htmlBlocksField(this.app, (state) => (fileOfState(state) || { path: '' }).path, isLive));
    // In the note's text, its menu offers what Add HTML… offers.
    this.listen(this.app.workspace, 'editor-menu', (menu, editor) => {
      menu.addItem((i) => i.setTitle('Add HTML…').setSection('selection').onClick(() => this.addHtml(editor)));
      const real = editor && typeof editor.getCursor === 'function' && typeof editor.getValue === 'function';
      if (real && !editor.somethingSelected() && this.headingAt(editor) === editor.getCursor().line) menu.addItem((i) => i.setTitle('Put this section in…').setSection('selection').onClick(() => this.putSection(editor)));
      if (real && this.blockHere(editor)) menu.addItem((i) => i.setTitle('Add another part like this one').setSection('selection').onClick(() => this.addLike(editor)));
      if (!this.htmlHere(editor)) return;
      menu.addItem((i) => i.setTitle('Change the HTML…').setSection('selection').onClick(() => this.changeHtml(editor)));
      menu.addItem((i) => i.setTitle('Take the HTML off').setSection('selection').onClick(() => this.takeHtmlOff(editor)));
    });
  }

  /** The editor: one of the parts HTML can add, chosen, and written in. */
  async addHtml(editor) {
    const part = await choose(this.app, this.parts(), { placeholder: 'Add HTML…', name: (p) => p.name, note: (p) => shownHtml(p.markup) });
    if (!part) return;
    // On a heading, a heading group is made of it and the line under it.
    if (part.markup.startsWith('<hgroup>') && this.groupHeading(editor) !== false) return;
    this.putHtml(editor, part.markup);
  }

  /**
   * The editor: a part's markup written round the selection; a block round the whole lines selected or the
   * cursor's line (none where it is empty), on lines of its own. What to type over, or the value to change, is
   * left selected.
   */
  putHtml(editor, markup) {
    const at = (base, i) => editor.offsetToPos(base + i);
    let start = editor.getCursor('from');
    let end = editor.getCursor('to');
    let before = '';
    let after = '';
    if (isBlockHtml(markup)) {
      const last = end.ch === 0 && end.line > start.line ? end.line - 1 : end.line;
      start = { line: start.line, ch: 0 };
      end = { line: last, ch: editor.getLine(last).length };
      // A blank line from the lines round it: Markdown reads it as a block of its own.
      before = start.line > 0 && editor.getLine(start.line - 1).trim() ? '\n' : '';
      after = last < editor.lastLine() && editor.getLine(last + 1).trim() ? '\n' : '';
    }
    const base = editor.posToOffset(start) + before.length;
    const selected = editor.getValue().slice(editor.posToOffset(start), editor.posToOffset(end));
    const { text, select } = writeHtml(markup, selected.trim() ? selected : '', editor.getValue());
    editor.replaceRange(before + text + after, start, end);
    if (select) editor.setSelection(at(base, select[0]), at(base, select[1]));
    else editor.setCursor(at(base, text.length));
  }

  /** The editor: the line of the heading the cursor is under (or on), or -1. Code is passed over. */
  headingAt(editor) {
    const lines = editor.getValue().split('\n');
    const code = codeLines(lines);
    for (let l = editor.getCursor().line; l >= 0; l--) if (!code.has(l) && /^#{1,6}\s+\S/.test(lines[l])) return l;
    return -1;
  }

  /** The editor: the section of the heading the cursor is under, its heading to the line before the next as high, blank lines at its end left out. */
  sectionHere(editor) {
    const from = this.headingAt(editor);
    if (from < 0) return null;
    const lines = editor.getValue().split('\n');
    const code = codeLines(lines);
    const level = /^(#+)/.exec(lines[from])[1].length;
    let to = from + 1;
    while (to < lines.length && !(!code.has(to) && /^(#{1,6})\s/.test(lines[to]) && /^(#+)/.exec(lines[to])[1].length <= level)) to++;
    to -= 1;
    while (to > from && !lines[to].trim()) to--;
    return { from, to };
  }

  /** The editor: the section of the heading the cursor is under put in a block chosen (a box, columns…), the heading in it. */
  async putSection(editor) {
    const section = this.sectionHere(editor);
    if (!section) return void new Notice('Put the cursor under a heading: its section is what is put in.');
    const parts = this.parts().filter((p) => p.markup.includes('⟦') && isBlockHtml(p.markup) && !p.markup.startsWith('<hgroup>'));
    const part = await choose(this.app, parts, { placeholder: 'Put this section in…', name: (p) => p.name, note: (p) => shownHtml(p.markup) });
    if (!part) return;
    editor.setSelection({ line: section.from, ch: 0 }, { line: section.to, ch: editor.getLine(section.to).length });
    this.putHtml(editor, part.markup);
  }

  /** The editor: the innermost element holding Markdown the cursor's line is in, or null. */
  blockHere(editor) {
    if (!editor || typeof editor.getValue !== 'function') return null;
    const line = editor.getCursor().line;
    let found = null;
    const look = (blocks) => blocks.forEach((b) => { if (b.from <= line && line <= b.to) { found = b; look(b.inner); } });
    look(htmlBlocks(editor.getValue().split('\n')));
    return found;
  }

  /**
   * The editor: another part like the element holding Markdown the cursor is in, written after it: its own tags
   * (a fold of a group closed, a label's words its kind's), and words to type over, left selected.
   */
  addLike(editor) {
    const block = this.blockHere(editor);
    if (!block) return void new Notice('Put the cursor in a part that holds text, as in a box or a column.');
    const lines = editor.getValue().split('\n');
    const head = lines.slice(block.from, block.head + 1).join('\n')
      .replace(/^(<details\b[^>]*?)\s+open\b/i, '$1')
      .replace(/<(summary|legend|figcaption)>[\s\S]*?<\/\1>/gi, (m, tag) => `<${tag}>${{ summary: 'Summary', legend: 'Title', figcaption: 'Caption' }[tag.toLowerCase()]}</${tag}>`);
    editor.replaceRange(`\n\n${head}\n\nText\n\n${lines[block.to]}`, { line: block.to, ch: lines[block.to].length });
    const at = block.to + 2 + (block.head - block.from + 1) + 1;
    editor.setSelection({ line: at, ch: 0 }, { line: at, ch: 4 });
  }

  /** What Add HTML… offers: the person's own parts, then the plugin's. */
  parts() {
    const own = Array.isArray(this.settings.htmlParts) ? this.settings.htmlParts.filter((p) => p && p.name && p.markup) : [];
    return own.concat(HTML_PARTS);
  }

  /** The editor: the HTML selected kept as a part of the person's own, under a name they give. */
  async keepPart(editor) {
    const markup = partOf(editor.getSelection());
    if (!markup) return void new Notice('Select the HTML to keep: the selection holds none.');
    const taken = new Set(this.parts().map((p) => p.name.toLowerCase()));
    const name = await ask(this.app, { title: 'Keep as an HTML part', text: shownHtml(markup), label: 'Name', action: 'Keep', check: (v) => (taken.has(v.toLowerCase()) ? 'Add HTML… has a part of that name.' : null) });
    if (!name) return;
    this.settings.htmlParts = (this.settings.htmlParts || []).concat([{ name, markup }]);
    await this.plugin.saveSettings();
    new Notice(`Kept: ${name} is in Add HTML….`);
  }

  /** A part of the person's own taken out of Add HTML…. */
  async forgetPart() {
    const part = await choose(this.app, this.settings.htmlParts || [], { placeholder: 'Forget an HTML part of your own…', name: (p) => p.name, note: (p) => shownHtml(p.markup) });
    if (!part) return;
    this.settings.htmlParts = this.settings.htmlParts.filter((p) => p !== part);
    await this.plugin.saveSettings();
    new Notice(`Forgotten: ${part.name}.`);
  }

  /** The editor: the element the cursor is in, with the note's text, or null. */
  htmlHere(editor) {
    if (!editor || typeof editor.getValue !== 'function') return null;
    const text = editor.getValue();
    const el = htmlAt(text, editor.posToOffset(editor.getCursor('from')));
    return el && { text, el, pos: (i) => editor.offsetToPos(i) };
  }

  /** The editor: the HTML round the cursor taken off, its words kept and left selected. */
  takeHtmlOff(editor) {
    const here = this.htmlHere(editor);
    if (!here) return false;
    const out = takeOff(here.text, here.el);
    editor.replaceRange(out.text.slice(out.from, out.to), here.pos(here.el.from), here.pos(here.el.to));
    editor.setSelection(editor.offsetToPos(out.from), editor.offsetToPos(out.to));
    return true;
  }

  /** The editor: the HTML round the cursor changed for another part of the same kind (a block for a block), round the same words. */
  async changeHtml(editor) {
    const here = this.htmlHere(editor);
    if (!here) return false;
    const block = isBlockElement(here.text, here.el);
    const parts = this.parts().filter((p) => p.markup.includes('⟦') && isBlockHtml(p.markup) === block);
    const part = await choose(this.app, parts, { placeholder: 'Change the HTML to…', name: (p) => p.name, note: (p) => shownHtml(p.markup) });
    if (!part) return false;
    const { text, select } = writeHtml(part.markup, innerOf(here.text, here.el), here.text);
    editor.replaceRange(text, here.pos(here.el.from), here.pos(here.el.to));
    if (select) editor.setSelection(editor.offsetToPos(here.el.from + select[0]), editor.offsetToPos(here.el.from + select[1]));
    return true;
  }

  /** The editor: the next value of the HTML round the cursor (a style's, an attribute's) selected to type over. */
  selectHtmlValue(editor) {
    const here = this.htmlHere(editor);
    const value = here && nextValue(here.text, here.el, editor.posToOffset(editor.getCursor('from')));
    if (!value) return false;
    editor.setSelection(here.pos(value[0]), here.pos(value[1]));
    return true;
  }

  apply(editor, kind) {
    const selected = editor.getSelection();
    const out = toggleScript(selected, kind);
    editor.replaceSelection(out);
    if (!selected && typeof editor.setCursor === 'function') {
      const at = editor.getCursor();
      editor.setCursor({ line: at.line, ch: at.ch - SCRIPT_MARKS[kind].short[1].length });
    }
  }

  /** Reading view: the short spelling in a block's text raised and lowered. */
  render(root) {
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(root, 4 /* text */);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement && n.parentElement.closest('code, pre, sup, sub, .math')) continue;
      nodes.push(n);
    }
    nodes.forEach((node) => {
      const text = node.nodeValue;
      const found = findScripts(text);
      if (!found.length) return;
      found.sort((a, b) => a.from - b.from);
      const frag = doc.createDocumentFragment();
      let at = 0;
      found.forEach((f) => {
        if (f.from < at) return;
        frag.appendChild(doc.createTextNode(text.slice(at, f.from)));
        const el = doc.createElement(f.kind);
        el.textContent = f.text;
        frag.appendChild(el);
        at = f.to;
      });
      frag.appendChild(doc.createTextNode(text.slice(at)));
      // A text node inside a block the plugin was handed to finish: replaced by the same text with its scripts raised.
      node.parentNode.replaceChild(frag, node);
    });
  }

  /** The editor: the selection (or the cursor's line) folded under a summary, or a disclosure opened again. */
  disclose(editor) {
    if (!editor.somethingSelected()) {
      const at = editor.getCursor();
      editor.setSelection({ line: at.line, ch: 0 }, { line: at.line, ch: editor.getLine(at.line).length });
    }
    editor.replaceSelection(toggleDetails(editor.getSelection()));
  }

  /** The editor: the heading at the cursor and the line under it as a group, or the group taken apart. */
  groupHeading(editor) {
    const at = editor.getCursor();
    const last = editor.lastLine();
    // Inside a group: the four lines it is written in, from its <hgroup>.
    for (let l = at.line; l >= Math.max(0, at.line - 3); l--) {
      if (editor.getLine(l).trim() === '<hgroup>' && l + 3 <= last) {
        const block = [0, 1, 2, 3].map((i) => editor.getLine(l + i)).join('\n');
        const back = toggleHeadingGroup(block);
        if (back && block.trim().startsWith('<hgroup>')) return void editor.replaceRange(back, { line: l, ch: 0 }, { line: l + 3, ch: editor.getLine(l + 3).length });
      }
    }
    const two = [editor.getLine(at.line), at.line < last ? editor.getLine(at.line + 1) : ''].join('\n');
    const group = toggleHeadingGroup(two);
    if (!group) return false;
    const end = at.line < last ? { line: at.line + 1, ch: editor.getLine(at.line + 1).length } : { line: at.line, ch: editor.getLine(at.line).length };
    editor.replaceRange(group, { line: at.line, ch: 0 }, end);
    return true;
  }

  actions() {
    const lineAt = (ctx) => ctx.editor.getLine(ctx.editor.getCursor().line);
    const onHeading = (ctx) => /^#{1,6}\s+\S|<hgroup>|<\/h[1-6]>|<\/?p>/.test(lineAt(ctx));
    return [
      { id: 'add-html', name: 'Add HTML…', on: 'editor', menu: false, run: (ctx) => this.addHtml(ctx.editor) },
      { id: 'put-section-in', name: 'Put this section in…', on: 'editor', menu: false, when: (ctx) => this.headingAt(ctx.editor) >= 0, run: (ctx) => this.putSection(ctx.editor) },
      { id: 'add-part-like', name: 'Add another part like the one round the cursor', on: 'editor', menu: false, when: (ctx) => !!this.blockHere(ctx.editor), run: (ctx) => this.addLike(ctx.editor) },
      { id: 'change-html', name: 'Change the HTML round the cursor…', on: 'editor', menu: false, when: (ctx) => !!this.htmlHere(ctx.editor), run: (ctx) => this.changeHtml(ctx.editor) },
      { id: 'take-html-off', name: 'Take the HTML off round the cursor, keeping its words', on: 'editor', menu: false, when: (ctx) => !!this.htmlHere(ctx.editor), run: (ctx) => this.takeHtmlOff(ctx.editor) },
      { id: 'select-html-value', name: 'Select the next value of the HTML round the cursor', on: 'editor', menu: false, when: (ctx) => !!this.htmlHere(ctx.editor), run: (ctx) => this.selectHtmlValue(ctx.editor) },
      { id: 'keep-html-part', name: 'Keep the selected HTML as a part of your own…', on: 'editor', menu: false, when: (ctx) => ctx.editor.somethingSelected(), run: (ctx) => this.keepPart(ctx.editor) },
      { id: 'forget-html-part', name: 'Forget an HTML part of your own…', on: 'app', menu: false, when: () => (this.settings.htmlParts || []).length > 0, run: () => this.forgetPart() },
      { id: 'superscript', name: 'Superscript', on: 'editor', menu: false, run: (ctx) => this.apply(ctx.editor, 'sup') },
      { id: 'subscript', name: 'Subscript', on: 'editor', menu: false, run: (ctx) => this.apply(ctx.editor, 'sub') },
      { id: 'disclose-selection', name: 'Fold the selection under a summary, or open it again', on: 'editor', menu: false, run: (ctx) => this.disclose(ctx.editor) },
      { id: 'group-heading', name: 'Group the heading with the line under it, or take the group apart', on: 'editor', menu: false, when: onHeading, run: (ctx) => this.groupHeading(ctx.editor) },
    ];
  }
}
NoteHtml.title = 'HTML in a note';
NoteHtml.section = 'Notes';
NoteHtml.about = 'HTML added in plain words, an element holding Markdown drawn whole, superscript and subscript, a disclosure and a heading group.';
