/* ------------------------------------------------------------------ */
/* Terms and their meanings                                            */
/*                                                                     */
/* A term is marked where it is defined, <dfn>Term</dfn>, as HTML      */
/* does; its meaning is the paragraph it stands in, or its title       */
/* (<dfn title="…">) where the paragraph says more. Mark as a term     */
/* puts the selection in one. Look up a term… offers every term in     */
/* the vault with its meaning, and goes to the one chosen. A glossary  */
/* of the folder's terms is written where the cursor is, as links in a */
/* <section class="glossary">, and written again where it stands by    */
/* the same command; nothing keeps it so on its own. The notes are     */
/* read when a command asks, each again only once it has changed.     */
/* ------------------------------------------------------------------ */

import { Notice } from 'obsidian';
import { byName, codeLines } from '../core/text.js';
import { Feature } from '../core/feature.js';
import { choose } from '../ui/choose.js';
import { htmlBlocks } from './html-blocks.js';

const DFN = /<dfn\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/dfn>/gi;
const OPEN = '<section class="glossary">';

/** Words as they read: tags, link marks and emphasis taken off, spaces made one. */
export function plainWords(text) {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]*)\]\]/g, (m, target) => target.split('#').pop())
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|==|~~|`)/g, '')
    .replace(/(^|\s)[*_](\S)/g, '$1$2').replace(/(\S)[*_](?=\s|$|[.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The terms a note's text defines, in order: [{ term, meaning, line, heading }], code passed over. `heading` is the
 * one the term falls under, or null.
 */
export function termsIn(text) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  const out = [];
  let heading = null;
  lines.forEach((line, i) => {
    if (code.has(i)) return;
    const h = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) heading = plainWords(h[1]);
    const bare = line.replace(/`+[^`]*`+/g, (m) => ' '.repeat(m.length));
    for (const m of bare.matchAll(DFN)) {
      const term = plainWords(line.slice(m.index, m.index + m[0].length));
      if (!term) continue;
      const title = /\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1]);
      out.push({ term, meaning: title ? (title[1] ?? title[2]).trim() : paragraphAt(lines, code, i), line: i, heading });
    }
  });
  return out;
}

// The paragraph holding line `i`: its lines to a blank line, a heading or code either side, as words; a list item
// or a quote's line alone.
function paragraphAt(lines, code, i) {
  const ends = (l) => code.has(l) || !lines[l].trim() || /^#{1,6}\s/.test(lines[l]) || /^\s*(?:[-*+]|\d+[.)])\s/.test(lines[l]);
  let from = i;
  let to = i;
  if (!/^\s*(?:[-*+]|\d+[.)])\s/.test(lines[i])) while (from > 0 && !ends(from - 1)) from--;
  while (to < lines.length - 1 && !ends(to + 1)) to++;
  return plainWords(lines.slice(from, to + 1).join(' ').replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+/, ''));
}

/** A heading's words as a link names it: what a link can't hold made a space. */
const linkName = (text) => text.replace(/[#|^[\]:\\]/g, ' ').replace(/\s+/g, ' ').trim();

/** The glossary of `found` ([{ term, meaning, link }]) as the text it is written in; null when there are none. */
export function glossaryOf(found) {
  if (!found.length) return null;
  const rows = found.slice().sort((a, b) => byName(a.term, b.term))
    .map((t) => `- [[${t.link}|${t.term.replace(/[|\]]/g, ' ')}]]${t.meaning && t.meaning !== t.term ? `: ${t.meaning}` : ''}`);
  return `${OPEN}\n\n${rows.join('\n')}\n\n</section>`;
}

/** The glossary in a note's `lines`: its block { from, to }, or null. */
export function glossaryBlock(lines) {
  return htmlBlocks(lines).find((b) => b.name === 'section' && lines[b.from].trim() === OPEN) || null;
}

export class Terms extends Feature {
  register() {
    // A note's terms, by its path, as of its last change.
    this.read = new Map();
  }

  /** The terms of `files`: [{ term, meaning, line, heading, file }], each note read again only once it has changed. */
  async termsOf(files) {
    const out = [];
    for (const file of files) {
      const known = this.read.get(file.path);
      let terms = known && known.mtime === file.stat.mtime ? known.terms : null;
      if (!terms) {
        terms = termsIn(await this.app.vault.cachedRead(file));
        this.read.set(file.path, { mtime: file.stat.mtime, terms });
      }
      terms.forEach((t) => out.push(Object.assign({ file }, t)));
    }
    return out;
  }

  /** The editor: the words selected marked as a term defined here. */
  markTerm(editor) {
    const words = editor.getSelection();
    const from = editor.getCursor('from');
    const lead = words.length - words.trimStart().length;
    const term = words.trim();
    const start = editor.offsetToPos(editor.posToOffset(from) + lead);
    const end = editor.offsetToPos(editor.posToOffset(start) + term.length);
    editor.replaceRange(`<dfn>${term}</dfn>`, start, end);
    editor.setSelection(editor.offsetToPos(editor.posToOffset(start) + 5), editor.offsetToPos(editor.posToOffset(start) + 5 + term.length));
  }

  /** Every term in the vault offered with its meaning; the note of the one chosen opened at it. */
  async lookUp() {
    const found = (await this.termsOf(this.plugin.index.markdown())).sort((a, b) => byName(a.term, b.term));
    if (!found.length) return void new Notice('No terms yet: select words where they are defined and choose Mark as a term.');
    const editor = this.app.workspace.activeEditor && this.app.workspace.activeEditor.editor;
    const query = editor ? editor.getSelection().trim().split('\n')[0] : '';
    const pick = await choose(this.app, found, { placeholder: 'Look up a term…', query, name: (t) => t.term, note: (t) => `${t.meaning}  ·  ${t.file.basename}` });
    if (!pick) return;
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(pick.file, { eState: { line: pick.line } });
    const opened = leaf.view && leaf.view.editor;
    if (opened && leaf.view.getMode && leaf.view.getMode() === 'source') opened.setCursor({ line: pick.line, ch: 0 });
  }

  /** The editor: the glossary of the terms of the notes in the note's folder, written again where it stands or at the cursor. */
  async writeGlossary(editor, file) {
    const folder = file.parent && file.parent.path !== '/' ? file.parent : null;
    const notes = this.plugin.index.notes(folder);
    const found = (await this.termsOf(notes.includes(file) ? notes : notes.concat([file]))).map((t) => ({
      term: t.term,
      meaning: t.meaning,
      link: this.app.metadataCache.fileToLinktext(t.file, file.path, true) + (t.heading ? `#${linkName(t.heading)}` : ''),
    }));
    const list = glossaryOf(found);
    if (!list) return void new Notice('No terms in this folder’s notes: select words where they are defined and choose Mark as a term.');
    const lines = editor.getValue().split('\n');
    const there = glossaryBlock(lines);
    if (there) return void editor.replaceRange(list, { line: there.from, ch: 0 }, { line: there.to, ch: lines[there.to].length });
    const at = editor.getCursor('from').line;
    const before = at > 0 && lines[at - 1].trim() ? '\n' : '';
    const here = lines[at].trim();
    // On a line with words: the glossary goes before it; on a blank line, in its place.
    editor.replaceRange(`${before}${list}\n${here ? '\n' : ''}`, { line: at, ch: 0 }, { line: at, ch: here ? 0 : lines[at].length });
  }

  actions() {
    // Words on one line, not a term already (in its tags, or holding one).
    const oneLine = (ctx) => {
      const e = ctx.editor;
      const s = e.getSelection();
      if (!s.trim() || s.includes('\n') || /<dfn\b/i.test(s)) return false;
      const from = e.getCursor('from');
      const to = e.getCursor('to');
      return !(/<dfn\b[^>]*>\s*$/i.test(e.getLine(from.line).slice(0, from.ch)) && /^\s*<\/dfn>/i.test(e.getLine(to.line).slice(to.ch)));
    };
    return [
      { id: 'mark-term', rank: 3, icon: 'book-open', name: 'Mark as a term', on: 'editor', group: 'HTML', menu: 'Mark as a term', when: oneLine, run: (ctx) => this.markTerm(ctx.editor) },
      { id: 'look-up-term', name: 'Look up a term…', menu: false, run: () => this.lookUp() },
      { id: 'write-glossary', name: 'Write a glossary of the folder’s terms', on: 'editor', menu: false, run: (ctx) => this.writeGlossary(ctx.editor, ctx.file) },
    ];
  }
}
