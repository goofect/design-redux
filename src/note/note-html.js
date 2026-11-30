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
/*   The person's own parts: HTML they wrote, kept under a name and    */
/*     offered first by Add HTML…, its words where the selection goes. */
/*   A progress bar: <progress value max>, set by the person: in       */
/*     reading view with the arrows, Home, End or a press along it,    */
/*     the value written back into the text; in the editor, stepped.  */
/* ------------------------------------------------------------------ */

import { Notice } from 'obsidian';
import { Feature } from '../core/feature.js';
import { choose } from '../ui/choose.js';
import { ask } from '../ui/sheet.js';
import { fileOfState, isLive } from './editor-state.js';
import { htmlBlocksField, renderHtmlBlocks } from './html-draw.js';
import { htmlAt, innerOf, isBlockElement, nextValue, partOf, takeOff } from './html-edit.js';
import { HTML_PARTS, SCRIPT_MARKS, clampProgress, findScripts, isBlockHtml, progressBars, progressStep, progressTag, setProgress, shownHtml, toggleDetails, toggleHeadingGroup, toggleScript, writeHtml } from './html-text.js';
import { redrawSoon } from './reading-runs.js';

export class NoteHtml extends Feature {
  register() {
    this.registerEditor();
    this.plugin.registerMarkdownPostProcessor((el, ctx) => {
      if (!this.on) return;
      const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(el) : null;
      if (info && renderHtmlBlocks(this.app, el, ctx, info, () => redrawSoon(this.app))) return;
      this.render(el);
      this.controlBars(el, ctx);
    });
  }

  enable() {
    this.useEditor(htmlBlocksField(this.app, (state) => (fileOfState(state) || { path: '' }).path, isLive));
    // In the note's text, its menu offers what Add HTML… offers.
    this.listen(this.app.workspace, 'editor-menu', (menu, editor) => {
      menu.addItem((i) => i.setTitle('Add HTML…').setSection('selection').onClick(() => this.addHtml(editor)));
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
    const { text, select } = writeHtml(markup, selected.trim() ? selected : '');
    editor.replaceRange(before + text + after, start, end);
    if (select) editor.setSelection(at(base, select[0]), at(base, select[1]));
    else editor.setCursor(at(base, text.length));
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
    const { text, select } = writeHtml(part.markup, innerOf(here.text, here.el));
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

  /**
   * Reading view: each progress bar a control the person sets, a slider to a screen reader. The
   * arrows step it, Home and End empty and fill it, a press along it sets it there; the value is
   * written into the note's text (the bar's place found from the block it is drawn in).
   */
  controlBars(root, ctx) {
    // A bar of the note's tasks is drawn from them (html-controls.js), not set.
    const bars = Array.from(root.querySelectorAll('progress:not([data-of])'));
    if (!bars.length || !ctx || typeof ctx.getSectionInfo !== 'function') return;
    bars.forEach((bar, index) => {
      const max = Number(bar.max) || 1;
      bar.classList.add('dr-progress');
      bar.setAttribute('role', 'slider');
      bar.setAttribute('tabindex', '0');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(max));
      const show = (v) => { bar.value = v; bar.setAttribute('aria-valuenow', String(v)); };
      show(Number(bar.value) || 0);
      const set = (v) => {
        const next = clampProgress(v, max);
        if (next === Number(bar.value)) return;
        show(next);
        this.write(root, ctx, index, next);
      };
      const step = progressStep(max);
      bar.addEventListener('keydown', (e) => {
        const to = { ArrowRight: bar.value + step, ArrowUp: bar.value + step, ArrowLeft: bar.value - step, ArrowDown: bar.value - step, Home: 0, End: max, PageUp: bar.value + max / 10, PageDown: bar.value - max / 10 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        set(to);
      });
      bar.addEventListener('click', (e) => {
        const box = bar.getBoundingClientRect();
        if (box.width) set(((e.clientX - box.left) / box.width) * max);
      });
      // A bar drawn again after its value was written takes the focus back, once Obsidian has put its block in
      // the page (it is handed over before; its lines are known only then).
      if (this.refocus && this.refocus.path === ctx.sourcePath && this.refocus.index === index) {
        const take = (tries) => {
          const info = bar.isConnected ? ctx.getSectionInfo(root) : null;
          if (!info) return void (tries && setTimeout(() => take(tries - 1), 50));
          if (this.refocus && this.refocus.line === info.lineStart) {
            this.refocus = null;
            bar.focus();
          }
        };
        take(20);
      }
    });
  }

  /** Writes a bar's value into the note: the `index`th progress tag of the block it is drawn from. Writes are gathered while the keys are held. */
  write(root, ctx, index, value) {
    const info = ctx.getSectionInfo(root);
    const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!info || !file) return;
    clearTimeout(this.pending);
    this.pending = setTimeout(() => {
      this.refocus = { path: ctx.sourcePath, line: info.lineStart, index };
      this.plugin.notes.editText(file, (text) => {
        const lines = text.split('\n');
        const before = lines.slice(0, info.lineStart).join('\n').length + (info.lineStart ? 1 : 0);
        const block = lines.slice(info.lineStart, info.lineEnd + 1).join('\n');
        return text.slice(0, before) + setProgress(block, index, value) + text.slice(before + block.length);
      });
    }, 300);
  }

  /** The editor: the progress bar on the cursor's line stepped by `by`. */
  stepBar(editor, by) {
    const at = editor.getCursor();
    const line = editor.getLine(at.line);
    const bars = progressBars(line);
    if (!bars.length) return false;
    const index = Math.max(0, bars.findIndex((b) => at.ch <= b.to));
    const bar = bars[index];
    const step = progressStep(bar.max);
    editor.setLine(at.line, setProgress(line, index, bar.value + by * step));
    editor.setCursor(at);
    return true;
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
    const onBar = (ctx) => /<progress\b/i.test(lineAt(ctx));
    return [
      { id: 'add-html', name: 'Add HTML…', on: 'editor', menu: false, run: (ctx) => this.addHtml(ctx.editor) },
      { id: 'change-html', name: 'Change the HTML round the cursor…', on: 'editor', menu: false, when: (ctx) => !!this.htmlHere(ctx.editor), run: (ctx) => this.changeHtml(ctx.editor) },
      { id: 'take-html-off', name: 'Take the HTML off round the cursor, keeping its words', on: 'editor', menu: false, when: (ctx) => !!this.htmlHere(ctx.editor), run: (ctx) => this.takeHtmlOff(ctx.editor) },
      { id: 'select-html-value', name: 'Select the next value of the HTML round the cursor', on: 'editor', menu: false, when: (ctx) => !!this.htmlHere(ctx.editor), run: (ctx) => this.selectHtmlValue(ctx.editor) },
      { id: 'keep-html-part', name: 'Keep the selected HTML as a part of your own…', on: 'editor', menu: false, when: (ctx) => ctx.editor.somethingSelected(), run: (ctx) => this.keepPart(ctx.editor) },
      { id: 'forget-html-part', name: 'Forget an HTML part of your own…', on: 'app', menu: false, when: () => (this.settings.htmlParts || []).length > 0, run: () => this.forgetPart() },
      { id: 'superscript', name: 'Superscript', on: 'editor', menu: false, run: (ctx) => this.apply(ctx.editor, 'sup') },
      { id: 'subscript', name: 'Subscript', on: 'editor', menu: false, run: (ctx) => this.apply(ctx.editor, 'sub') },
      { id: 'disclose-selection', name: 'Fold the selection under a summary, or open it again', on: 'editor', menu: false, run: (ctx) => this.disclose(ctx.editor) },
      { id: 'group-heading', name: 'Group the heading with the line under it, or take the group apart', on: 'editor', menu: false, when: onHeading, run: (ctx) => this.groupHeading(ctx.editor) },
      { id: 'insert-progress', name: 'Insert a progress bar', on: 'editor', menu: false, run: (ctx) => ctx.editor.replaceSelection(progressTag()) },
      { id: 'progress-up', name: 'Step the progress bar up', on: 'editor', menu: false, when: onBar, run: (ctx) => this.stepBar(ctx.editor, 1) },
      { id: 'progress-down', name: 'Step the progress bar down', on: 'editor', menu: false, when: onBar, run: (ctx) => this.stepBar(ctx.editor, -1) },
    ];
  }
}
NoteHtml.title = 'HTML in a note';
NoteHtml.section = 'Notes';
NoteHtml.about = 'HTML added in plain words, an element holding Markdown drawn whole, superscript and subscript, a disclosure, a heading group and a progress bar the person sets.';
