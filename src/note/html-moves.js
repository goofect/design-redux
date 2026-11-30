/* ------------------------------------------------------------------ */
/* Getting round the HTML a note holds                                 */
/*                                                                     */
/* Commands on the element round the cursor, by its tags in the text:  */
/* the selection made wider (its words, the whole element, the one     */
/* round it), the cursor taken to its other tag, the element renamed   */
/* (both its tags), or moved past the element beside it. In the        */
/* editor, an element over several lines folds as a heading does, by   */
/* Obsidian's own fold commands. Copied HTML pasted as HTML, cleaned:  */
/* what a page or a document wraps it in, its classes, ids and styles  */
/* taken out, a block a line and no blank line, so it stays one block. */
/* ------------------------------------------------------------------ */

import { Notice } from 'obsidian';
import { foldService } from '@codemirror/language';
import { Feature } from '../core/feature.js';
import { ask } from '../ui/sheet.js';
import { VOID, htmlAt, htmlElements } from './html-edit.js';

/** The elements round [from, to] of `text`, innermost first. */
const around = (text, from, to) => htmlElements(text).filter((e) => e.from <= from && to <= e.to).sort((a, b) => (a.to - a.from) - (b.to - b.from));

/** What the selection [from, to] widens to: the next of each element round it, its words then itself; null when it is the widest. */
export function widerSelection(text, from, to) {
  for (const el of around(text, from, to)) {
    const inner = text.slice(el.openTo, el.closeFrom);
    const lead = inner.length - inner.trimStart().length;
    const words = [el.openTo + lead, el.openTo + inner.trimEnd().length];
    const steps = el.closeFrom > el.openTo && words[1] > words[0] ? [words, [el.from, el.to]] : [[el.from, el.to]];
    const next = steps.find(([a, b]) => a <= from && to <= b && (a < from || to < b));
    if (next) return next;
  }
  return null;
}

/** Where the cursor at `offset` goes: from an opening tag to its closing one, and back; elsewhere, to the opening tag round it. Null outside HTML. */
export function otherTag(text, offset) {
  const el = around(text, offset, offset)[0];
  if (!el) return null;
  if (offset > el.from && offset < el.openTo && el.closeFrom > el.openTo) return el.closeFrom + 2;
  return el.from + 1;
}

/** The element round `offset` renamed `name`: its changes, both tags. */
export function renameChanges(text, offset, name) {
  const el = htmlAt(text, offset);
  if (!el) return [];
  const old = el.name.length;
  const changes = [{ from: el.from + 1, to: el.from + 1 + old, insert: name }];
  if (el.closeFrom > el.openTo) changes.push({ from: el.closeFrom + 2, to: el.closeFrom + 2 + old, insert: name });
  return changes;
}

/**
 * The element round `offset` moved past the element beside it (`by` -1 before, 1 after), among those of the same
 * element round them: { changes, offset } (where the same place is after the move), or null where there is none
 * beside it. The innermost element that has one moves.
 */
export function moveChanges(text, offset, by) {
  const all = htmlElements(text);
  const parentOf = (e) => all.filter((p) => p !== e && p.from <= e.from && e.to <= p.to && (p.from < e.from || e.to < p.to)).sort((a, b) => (a.to - a.from) - (b.to - b.from))[0] || null;
  for (const el of around(text, offset, offset)) {
    const parent = parentOf(el);
    const siblings = all.filter((s) => s !== el && parentOf(s) === parent);
    const other = by < 0 ? siblings.filter((s) => s.to <= el.from).pop() : siblings.find((s) => s.from >= el.to);
    if (!other) continue;
    const [a, b] = by < 0 ? [other, el] : [el, other];
    const first = text.slice(a.from, a.to);
    const second = text.slice(b.from, b.to);
    const between = text.slice(a.to, b.from);
    const at = by < 0 ? a.from + (offset - el.from) : a.from + second.length + between.length + (offset - el.from);
    return { changes: [{ from: a.from, to: b.to, insert: second + between + first }], offset: at };
  }
  return null;
}

/* Folding. */

const foldsOf = new WeakMap();

/** The lines an element opens on and the place its closing tag's line starts, for a document: found once for each. */
export function htmlFoldsIn(doc) {
  if (!foldsOf.has(doc)) {
    const text = doc.toString();
    const byLine = new Map();
    htmlElements(text).forEach((el) => {
      if (VOID.has(el.name) || el.closeFrom <= el.openTo) return;
      const open = doc.lineAt(el.from);
      const close = doc.lineAt(el.closeFrom);
      // Only an element the line starts with, over more than one line, and the first such on it.
      if (close.number <= open.number || text.slice(open.from, el.from).trim() || byLine.has(open.number)) return;
      // Its closing tag stays in sight: on a line of its own, the fold ends before that line.
      const to = text.slice(close.from, el.closeFrom).trim() ? el.closeFrom : close.from - 1;
      if (to > open.to) byLine.set(open.number, { from: open.to, to });
    });
    foldsOf.set(doc, byLine);
  }
  return foldsOf.get(doc);
}

const htmlFolds = (feature) => foldService.of((state, lineStart) => (feature.on ? htmlFoldsIn(state.doc).get(state.doc.lineAt(lineStart).number) || null : null));

/* Pasting. */

// What a page or a document wraps copied HTML in, or Obsidian takes out: gone, with what it holds.
const DROP = 'script, style, meta, link, title, head, noscript, template, object, embed';
// Attributes kept; the rest (classes, ids, styles, data) say how a page drew it, not what it is.
const KEEP = new Set(['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'open', 'checked', 'selected', 'type', 'value', 'name', 'datetime', 'start', 'reversed', 'cite', 'width', 'height', 'min', 'max']);
const BLOCK = /^(p|div|ul|ol|li|table|thead|tbody|tfoot|tr|th|td|h[1-6]|blockquote|details|summary|figure|figcaption|dl|dt|dd|pre|hr|section|article|aside|header|footer|nav|caption)$/i;

/** Copied HTML made ready for a note, in `doc` (a document to parse it in): as text, a block a line, no blank line. */
export function cleanHtml(html, doc) {
  const box = doc.createElement('div');
  box.append(...Array.from(new doc.defaultView.DOMParser().parseFromString(String(html), 'text/html').body.childNodes).map((n) => doc.importNode(n, true)));
  box.querySelectorAll(DROP).forEach((n) => n.remove());
  const walker = doc.createTreeWalker(box, 128 /* comments */);
  const comments = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) comments.push(n);
  comments.forEach((n) => n.remove());
  // A document's wrapper that only said "not bold" (Google Docs) goes before its style does.
  box.querySelectorAll('b[id^="docs-internal-guid"]').forEach((b) => b.replaceWith(...Array.from(b.childNodes)));
  // Bold, italic, underlined or struck by a style (as a document marks them) kept as the tag that says so.
  box.querySelectorAll('[style]').forEach((el) => {
    const style = el.getAttribute('style').toLowerCase();
    const marks = [[/font-weight\s*:\s*(bold|[6-9]00)/, 'b'], [/font-style\s*:\s*italic/, 'i'], [/text-decoration[^;]*underline/, 'u'], [/text-decoration[^;]*line-through/, 's']];
    marks.filter(([re]) => re.test(style)).reverse().forEach(([, tag]) => {
      const mark = doc.createElement(tag);
      mark.append(...Array.from(el.childNodes));
      el.append(mark);
    });
  });
  box.querySelectorAll('*').forEach((el) => Array.from(el.attributes).forEach((a) => { if (!KEEP.has(a.name.toLowerCase())) el.removeAttribute(a.name); }));
  // A span or a font left saying nothing, or a name no note draws (o:p), is its words.
  Array.from(box.querySelectorAll('span, font, *')).reverse().forEach((el) => {
    const plain = /^(span|font)$/i.test(el.tagName) && !el.attributes.length;
    if (plain || el.tagName.includes(':')) el.replaceWith(...Array.from(el.childNodes));
  });
  const xml = new doc.defaultView.XMLSerializer();
  let text = Array.from(box.childNodes).map((n) => xml.serializeToString(n)).join('').replace(/ xmlns="[^"]*"/g, '').replace(/&nbsp;|\u00a0/g, ' ');
  // A block on a line of its own, and no blank line: a blank line would end the HTML for Markdown.
  text = text.replace(/\s*(<\/?([a-z0-9]+)[^>]*>)\s*/gi, (m, tag, name) => (BLOCK.test(name) ? `\n${tag}\n` : m));
  return text.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
    .replace(/(<(t[dh]|li|dt|dd|summary|caption|figcaption|h[1-6]|p)[^>]*>)\n/gi, '$1').replace(/\n(<\/(t[dh]|li|dt|dd|summary|caption|figcaption|h[1-6]|p)>)/gi, '$1')
    .replace(/(<\/t[dh]>)\n(?=<t[dh])/gi, '$1').replace(/(<tr[^>]*>)\n/gi, '$1').replace(/\n(<\/tr>)/gi, '$1');
}

export class HtmlMoves extends Feature {
  register() {
    this.registerEditor();
  }

  enable() {
    this.useEditor(htmlFolds(this));
  }

  /** The editor: changes made as one, its cursor set to `offset` after them. */
  change(editor, changes, offset) {
    const pos = (i) => editor.offsetToPos(i);
    editor.transaction({ changes: changes.map((c) => ({ from: pos(c.from), to: pos(c.to), text: c.insert })) });
    if (offset !== undefined) editor.setCursor(editor.offsetToPos(offset));
  }

  wider(editor) {
    const text = editor.getValue();
    const range = widerSelection(text, editor.posToOffset(editor.getCursor('from')), editor.posToOffset(editor.getCursor('to')));
    if (!range) return false;
    editor.setSelection(editor.offsetToPos(range[0]), editor.offsetToPos(range[1]));
    return true;
  }

  toOther(editor) {
    const at = otherTag(editor.getValue(), editor.posToOffset(editor.getCursor()));
    if (at === null) return false;
    editor.setCursor(editor.offsetToPos(at));
    return true;
  }

  async rename(editor) {
    const text = editor.getValue();
    const offset = editor.posToOffset(editor.getCursor());
    const el = htmlAt(text, offset);
    if (!el) return false;
    const name = await ask(this.app, { title: `Rename the <${el.name}>`, label: 'Name', value: el.name, action: 'Rename', check: (v) => (/^[a-z][a-z0-9-]*$/i.test(v) ? null : 'A name is letters, digits and dashes, a letter first.') });
    if (!name || name === el.name) return false;
    // The cursor kept where it was in the words: after a tag renamed, by how much longer the name is.
    const grow = name.length - el.name.length;
    const shift = (offset > el.from + 1 + el.name.length ? grow : 0) + (el.closeFrom > el.openTo && offset > el.closeFrom + 2 + el.name.length ? grow : 0);
    this.change(editor, renameChanges(text, offset, name), offset + shift);
    return true;
  }

  move(editor, by) {
    const out = moveChanges(editor.getValue(), editor.posToOffset(editor.getCursor()), by);
    if (!out) return false;
    this.change(editor, out.changes, out.offset);
    return true;
  }

  async paste(editor) {
    let html = '';
    try {
      const items = await navigator.clipboard.read();
      const item = items.find((i) => i.types.includes('text/html'));
      if (item) html = await (await item.getType('text/html')).text();
    } catch (e) {
      html = '';
    }
    if (!html.trim()) return void new Notice('The clipboard holds no HTML: copy from a web page or a document first.');
    editor.replaceSelection(cleanHtml(html, activeDocument));
  }

  actions() {
    const inHtml = (ctx) => !!htmlAt(ctx.editor.getValue(), ctx.editor.posToOffset(ctx.editor.getCursor()));
    return [
      { id: 'select-html-wider', name: 'Select the HTML round the cursor, wider each time', on: 'editor', menu: false, when: inHtml, run: (ctx) => this.wider(ctx.editor) },
      { id: 'go-to-other-tag', name: 'Go to the other tag of the HTML round the cursor', on: 'editor', menu: false, when: inHtml, run: (ctx) => this.toOther(ctx.editor) },
      { id: 'rename-html', rank: 6, icon: 'pencil', name: 'Rename the HTML round the cursor…', on: 'editor', group: 'HTML', menu: 'Rename the tag…', when: inHtml, run: (ctx) => this.rename(ctx.editor) },
      { id: 'move-html-up', name: 'Move the HTML round the cursor up', on: 'editor', menu: false, when: inHtml, run: (ctx) => this.move(ctx.editor, -1) },
      { id: 'move-html-down', name: 'Move the HTML round the cursor down', on: 'editor', menu: false, when: inHtml, run: (ctx) => this.move(ctx.editor, 1) },
      { id: 'paste-html', rank: 9, icon: 'clipboard-paste', name: 'Paste keeping its HTML', on: 'editor', group: 'HTML', menu: 'Paste keeping its HTML', run: (ctx) => this.paste(ctx.editor) },
    ];
  }
}
HtmlMoves.title = 'Getting round HTML';
HtmlMoves.section = 'Notes';
HtmlMoves.about = 'The HTML round the cursor selected wider, its other tag gone to, renamed or moved; HTML folded in the editor; copied HTML pasted clean.';
