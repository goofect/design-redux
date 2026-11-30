/* ------------------------------------------------------------------ */
/* A note's contents: its headings as a list of links, in the text      */
/*                                                                     */
/* Written by a command where the cursor is, as Markdown links in a    */
/* <nav class="contents"> (an element holding Markdown, drawn whole),  */
/* each heading nested under the one it falls in. The same command     */
/* writes it again where it stands when the headings have changed.     */
/* Nothing keeps it so on its own: the note is the person's text.      */
/* A web page made of the note keeps the links (web-page.js).          */
/* ------------------------------------------------------------------ */

import { Notice } from 'obsidian';
import { codeLines } from '../core/text.js';
import { Feature } from '../core/feature.js';
import { htmlBlocks } from './html-blocks.js';

const OPEN = '<nav class="contents">';

/** The contents list in a note's `lines`: its block { from, to }, or null. */
export function contentsBlock(lines) {
  const found = (blocks) => blocks.find((b) => b.name === 'nav' && lines[b.from].trim() === OPEN);
  return found(htmlBlocks(lines)) || null;
}

/** A note's headings, outside code and outside its contents list: [{ level, text }]. */
export function headingsOf(lines) {
  const code = codeLines(lines);
  const list = contentsBlock(lines);
  return lines.map((line, i) => {
    if (code.has(i) || (list && i >= list.from && i <= list.to)) return null;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    return m && { level: m[1].length, text: m[2] };
  }).filter(Boolean);
}

/** A heading's words as a link names it: what a link can't hold made a space. */
const linkName = (text) => text.replace(/[#|^[\]:\\]/g, ' ').replace(/\s+/g, ' ').trim();

/** The contents list of `lines`, as the text it is written in; null when the note has no heading. */
export function contentsOf(lines) {
  const heads = headingsOf(lines);
  if (!heads.length) return null;
  const top = Math.min(...heads.map((h) => h.level));
  const depth = [];
  const items = heads.map((h) => {
    // Nested one under the heading before it of a higher level: never deeper than one step at a time.
    while (depth.length && depth[depth.length - 1] >= h.level) depth.pop();
    const indent = '\t'.repeat(Math.min(depth.length, h.level - top));
    depth.push(h.level);
    const name = linkName(h.text);
    const words = h.text.replace(/\|/g, '\\|');
    return `${indent}- [[#${name}${words === name ? '' : `|${words}`}]]`;
  });
  return `${OPEN}\n\n${items.join('\n')}\n\n</nav>`;
}

export class NoteContents extends Feature {
  /** The editor: the contents list written again where it stands, or written at the cursor's line. */
  writeContents(editor) {
    const lines = editor.getValue().split('\n');
    const list = contentsOf(lines);
    if (!list) return void new Notice('This note has no headings to list.');
    const there = contentsBlock(lines);
    if (there) return void editor.replaceRange(list, { line: there.from, ch: 0 }, { line: there.to, ch: lines[there.to].length });
    const at = editor.getCursor('from').line;
    const before = at > 0 && lines[at - 1].trim() ? '\n' : '';
    const here = lines[at].trim();
    // On a line with words: the list goes before it; on a blank line, in its place.
    editor.replaceRange(`${before}${list}\n${here ? '\n' : ''}`, { line: at, ch: 0 }, { line: at, ch: here ? 0 : lines[at].length });
  }

  actions() {
    return [
      { id: 'write-contents', name: 'Write a contents list of this note’s headings', on: 'editor', menu: false, run: (ctx) => this.writeContents(ctx.editor) },
    ];
  }
}
