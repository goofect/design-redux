/* ------------------------------------------------------------------ */
/* Lists written as text, in reading view: Obsidian's own lists        */
/*                                                                     */
/* Markdown reads "i. one" as a paragraph, and a line indented under   */
/* it after a blank line as code. A list written as text is rendered   */
/* here as the list of Obsidian's own it would be with numbers: each   */
/* such item made "1." (its stop kept) and the whole list rendered by  */
/* Obsidian's renderer, so it is drawn as Obsidian draws its own lists */
/* to the pixel, then each item's own label put in the place of its    */
/* number (its marker). Where Markdown splits such a list into several */
/* blocks, the first draws it whole and the rest are left empty. This  */
/* is the note's rendered text, which Obsidian hands a post-processor  */
/* to change; the note itself is left as written.                      */
/* ------------------------------------------------------------------ */

import { MarkdownRenderChild, MarkdownRenderer } from 'obsidian';
import { clear } from '../core/dom.js';
import { LIST_ITEM } from './list-markers.js';
import { typedHead } from './outline-layout.js';

// An item's label rides inside it between two of these, found and taken out once rendered.
const LABEL = '⁣';
// What can open a block of its own at the start of an item's words: the label goes after it, so the block is still read.
const LEAD = /^(?:#{1,6}[ \t]+|>[ \t]?)*/;
// An item of a list that may open a list at the margin, a fence, and what ends a list at the margin.
const ITEM = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ENDS = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:[-*_][ \t]*){3,}$|>)/;

/** Which lines are code in fences or the note's properties, read as Markdown reads them: their items are text. */
function codeLines(lines) {
  const out = new Set();
  let fence = null;
  if (lines[0] === '---') {
    const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l));
    for (let i = 0; i <= end; i++) out.add(i);
  }
  lines.forEach((line, i) => {
    const f = FENCE.exec(line.replace(/^[ \t]*/, ''));
    if (fence) {
      out.add(i);
      if (f && f[1].startsWith(fence)) fence = null;
    } else if (f) {
      out.add(i);
      fence = f[1].slice(0, 3);
    }
  });
  return out;
}

/**
 * The note's lines with each item written as text made an item of Obsidian's own, "1." with its stop,
 * its label just inside it between invisible marks; and which lines were so made.
 */
export function asOwnLists(lines) {
  const lineOf = (i) => (i >= 0 && i < lines.length ? lines[i] : '');
  const code = codeLines(lines);
  const made = new Set();
  const out = lines.map((line, i) => {
    const m = !code.has(i) && typedHead(lineOf, i) ? LIST_ITEM.exec(line) : null;
    if (!m) return line;
    made.add(i);
    const lead = LEAD.exec(m[5])[0];
    return `${m[1]}1${m[3] || '.'} ${lead}${LABEL}${m[2]}${m[3]}${LABEL} ${m[5].slice(lead.length)}`;
  });
  return { lines: out, made };
}

/** How far a line is indented, in columns (a tab to the next stop of four). */
const columns = (line) => {
  let n = 0;
  for (const c of /^[ \t]*/.exec(line)[0]) n = c === '\t' ? n + 4 - (n % 4) : n + 1;
  return n;
};

/**
 * The lists of `lines` (as Markdown reads them, roughly: from an item at the margin, through blank,
 * indented and item lines and the lines that carry on a paragraph, to a line at the margin after a
 * blank one) that hold a line of `made`: [{ from, to }], line numbers from 0.
 */
export function listExtents(lines, made) {
  const out = [];
  let open = null;
  let fence = null;
  let blankBefore = true;
  let start = 0;
  if (lines[0] === '---') {
    const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l));
    if (end > 0) start = end + 1;
  }
  const close = () => {
    if (open) out.push(open);
    open = null;
  };
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const blank = !line.trim();
    const margin = !blank && columns(line) < 4;
    const text = line.replace(/^[ \t]*/, '');
    if (fence) {
      if (FENCE.test(line) && text.startsWith(fence)) fence = null;
      if (open) open.to = i;
    } else if (blank) {
      // A blank line carries a list on, but is not its end.
    } else if (margin && FENCE.test(line) && columns(line) === 0) {
      close();
      fence = FENCE.exec(line)[1].slice(0, 3);
    } else if (margin && ITEM.test(text)) {
      if (!open) open = { from: i, to: i };
      open.to = i;
    } else if (open && (!margin || (!blankBefore && !ENDS.test(line)))) {
      open.to = i;
    } else {
      close();
    }
    blankBefore = blank;
  }
  close();
  return out.filter((e) => [...made].some((n) => n >= e.from && n <= e.to));
}

/** Each label rendered inside an item put in the place of its number (the item's marker), and taken out of its words. */
function labelItems(holder) {
  const doc = holder.ownerDocument;
  const walk = doc.createTreeWalker(holder, 4);
  const texts = [];
  for (let t = walk.nextNode(); t; t = walk.nextNode()) if (t.data.includes(LABEL)) texts.push(t);
  texts.forEach((t) => {
    const m = new RegExp(`${LABEL}([^${LABEL}]*)${LABEL} ?`).exec(t.data);
    if (!m) return;
    t.data = t.data.slice(0, m.index) + t.data.slice(m.index + m[0].length);
    const li = t.parentElement && t.parentElement.closest('li');
    if (!li) return;
    li.dataset.marker = m[1];
    li.classList.add('dr-own-marked');
    // A note's numbering draws Obsidian's own numbers, not an item's own label.
    li.classList.remove('dr-numbered');
  });
}

// What each list drawn whole was drawn from, by note and first line: a block further down knows from it whether that is current.
const drawn = new Map();

/**
 * Renders the block `root` (its place in the note `info`, from the post-processor's context) as the lists of
 * Obsidian's own its items written as text make, if it holds any: the block where such a list starts draws
 * it whole, a block further down in one is left empty. `stale()` is asked for when a block further down finds
 * the list drawn above from other text (Obsidian draws again only the blocks whose text changed). Returns
 * whether it took the block.
 */
export function renderOwnLists(app, root, ctx, info, stale) {
  const all = info.text.split('\n');
  const { lines, made } = asOwnLists(all);
  const hits = listExtents(lines, made).filter((e) => e.from <= info.lineEnd && e.to >= info.lineStart);
  if (!hits.length) return false;
  const from = Math.min(info.lineStart, ...hits.map((e) => e.from));
  const to = Math.max(info.lineEnd, ...hits.map((e) => e.to));
  const text = lines.slice(from, to + 1).join('\n');
  const key = `${ctx.sourcePath}\n${from}`;
  clear(root);
  if (from < info.lineStart) {
    // Drawn above from other text: the whole drawn again. Not drawn yet (above, out of view): it draws it when it is.
    if (drawn.has(key) && drawn.get(key) !== text) stale();
    return true;
  }
  drawn.set(key, text);
  const holder = root.ownerDocument.createElement('div');
  const child = new MarkdownRenderChild(holder);
  ctx.addChild(child);
  MarkdownRenderer.render(app, text, holder, ctx.sourcePath, child).then(() => {
    labelItems(holder);
    root.append(...holder.childNodes);
  });
  return true;
}
