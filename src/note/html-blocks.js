/* ------------------------------------------------------------------ */
/* HTML that holds Markdown: where it is in a note's lines             */
/*                                                                     */
/* As on GitHub, an element written on lines of its own holds Markdown */
/* where a blank line parts the two:                                   */
/*     <details>                                                       */
/*     <summary>Proof</summary>                                        */
/*                                                                     */
/*     By **induction**.                                               */
/*                                                                     */
/*     </details>                                                      */
/* Obsidian ends an HTML block at a blank line: reading view draws the */
/* element empty with its Markdown after it, and live preview shows    */
/* the Markdown as typed. These are such elements found in a note's    */
/* lines, for html-draw.js to draw whole. An element closed before a   */
/* blank line is HTML alone, which Obsidian draws. Nothing here        */
/* touches the editor.                                                 */
/* ------------------------------------------------------------------ */

import { codeLines } from '../core/text.js';

// The elements that hold parts of a page, so may hold a note's Markdown.
export const HOLDERS = new Set(['article', 'aside', 'blockquote', 'center', 'details', 'div', 'fieldset', 'figure', 'footer', 'header', 'main', 'nav', 'section']);
// An element opened at the start of a line, and its name.
const OPEN = /^<([a-z][a-z0-9]*)(?=[\s>])[^>]*>/i;
// Words in backticks: a tag in them is written about, not written.
const CODE = /`+[^`]*`+/g;

/**
 * The elements of `lines` (a note's, from 0) that hold Markdown, in order: [{ name, from, to, head, inner }].
 * `from` is the line that opens one, `to` the line that closes it (its closing tag alone), `head` the last line of
 * its own tags before the blank line, and `inner` the elements that hold Markdown inside it. Code and the note's
 * properties are passed over.
 */
export function htmlBlocks(lines, code = codeLines(lines), first = 0, last = lines.length - 1) {
  const out = [];
  for (let i = first; i <= last; i++) {
    const m = code.has(i) ? null : OPEN.exec(lines[i]);
    const name = m && m[1].toLowerCase();
    if (!name || !HOLDERS.has(name)) continue;
    const tags = new RegExp(`<(/?)${name}(?=[\\s>])[^>]*>`, 'gi');
    let open = 0;
    let blank = -1;
    let to = -1;
    for (let j = i; j <= last && to < 0; j++) {
      if (code.has(j)) continue;
      if (!lines[j].trim()) {
        if (blank < 0) blank = j;
        continue;
      }
      for (const t of lines[j].replace(CODE, '').matchAll(tags)) open += t[1] ? -1 : 1;
      if (open <= 0) to = j;
    }
    if (to < 0 || blank < 0 || blank > to || lines[to].trim().toLowerCase() !== `</${name}>`) continue;
    out.push({ name, from: i, to, head: blank - 1, inner: htmlBlocks(lines, code, blank + 1, to - 1) });
    i = to;
  }
  return out;
}

let found = { text: null, blocks: [] };

/** The elements holding Markdown in a note's `text`, found once for each text (reading view asks for each of its blocks). */
export function blocksOf(text) {
  if (found.text !== text) found = { text, blocks: htmlBlocks(text.split('\n')) };
  return found.blocks;
}

/** Whether lines `from` to `to` of a note's `text` lie in an element that holds Markdown, in part or whole. */
export const inHtmlBlock = (text, from, to) => blocksOf(text).some((b) => b.from <= to && b.to >= from);
