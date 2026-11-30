/* ------------------------------------------------------------------ */
/* Tables written in HTML: cells that join, and Markdown in a cell     */
/*                                                                     */
/* Markdown's tables can't join cells; HTML's can (colspan, rowspan).  */
/* Add HTML… writes one, a row a line; the commands work on the table  */
/* the cursor is in, by its grid (a joined cell covers its places):    */
/* a row added below or taken out, a column added after or taken out,  */
/* a cell joined with the next or the one below, or split again. Each  */
/* changes only the tags it must; the rest is as written. In reading   */
/* view (and a web page) a cell's words are drawn as Markdown, as      */
/* Obsidian leaves them as typed inside HTML.                          */
/* ------------------------------------------------------------------ */

import { MarkdownRenderChild, MarkdownRenderer } from 'obsidian';
import { Feature } from '../core/feature.js';
import { htmlElements } from './html-edit.js';

const span = (text, cell, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*["']?(\\d+)`, 'i').exec(text.slice(cell.from, cell.openTo));
  return m ? Math.max(1, Number(m[1])) : 1;
};

/**
 * The table round `offset` in `text`, as a grid: { table, rows: [{ el, cells }], grid, at }. `grid[r][c]` is the
 * cell over that place, each cell { el, row, col, rows, cols, tag }; `at` the cell the offset is in. Null outside
 * a table. A table inside a cell is a table of its own.
 */
export function tableAt(text, offset) {
  const all = htmlElements(text);
  const tables = all.filter((e) => e.name === 'table' && e.from <= offset && offset <= e.to);
  if (!tables.length) return null;
  const table = tables[tables.length - 1];
  const inner = all.filter((e) => e.name === 'table' && e !== table && e.from > table.from && e.to < table.to);
  const own = (e) => e.from > table.from && e.to < table.to && !inner.some((t) => e.from > t.from && e.to < t.to);
  const rows = all.filter((e) => e.name === 'tr' && own(e)).map((tr) => ({ el: tr, cells: all.filter((c) => (c.name === 'td' || c.name === 'th') && c.from > tr.from && c.to < tr.to && own(c)) }));
  const grid = rows.map(() => []);
  let at = null;
  rows.forEach((row, r) => {
    let c = 0;
    row.cells.forEach((el) => {
      while (grid[r][c]) c++;
      const cell = { el, row: r, col: c, rows: span(text, el, 'rowspan'), cols: span(text, el, 'colspan'), tag: el.name };
      for (let i = r; i < Math.min(rows.length, r + cell.rows); i++) for (let j = c; j < c + cell.cols; j++) grid[i][j] = cell;
      if (el.from <= offset && offset <= el.to) at = cell;
      c += cell.cols;
    });
  });
  if (!at) {
    // The cursor between cells: the nearest cell before it.
    const before = rows.flatMap((row, r) => row.cells.map((el) => grid[r].find((x) => x && x.el === el))).filter((x) => x && x.el.from <= offset);
    at = before.length ? before[before.length - 1] : grid[0] && grid[0][0];
  }
  return at ? { table, rows, grid, at, width: Math.max(...grid.map((g) => g.length)) } : null;
}

/** The change that sets a span on a cell's tag (1 takes it off). */
function spanChange(text, cell, name, n) {
  const tag = text.slice(cell.el.from, cell.el.openTo);
  const m = new RegExp(`\\s${name}\\s*=\\s*["']?\\d+["']?`, 'i').exec(tag);
  const put = n > 1 ? ` ${name}="${n}"` : '';
  if (m) return { from: cell.el.from + m.index, to: cell.el.from + m.index + m[0].length, insert: put };
  const end = cell.el.from + tag.length - 1;
  return n > 1 ? { from: end, to: end, insert: put } : null;
}

/** Where a new cell goes in row `r` to stand at column `col`: before the first cell of the row that starts after it. */
function placeIn(t, r, col) {
  const after = t.rows[r].cells.map((el) => t.grid[r].find((x) => x && x.el === el)).find((x) => x && x.col >= col);
  return after ? after.el.from : t.rows[r].el.closeFrom;
}

const empty = (tag = 'td') => `<${tag}></${tag}>`;
const cellsOfRow = (t, r) => t.grid[r].filter((x, i, g) => x && g.indexOf(x) === i);
const cellWords = (text, cell) => text.slice(cell.el.openTo, cell.el.closeFrom).trim();

/** The changes that make an edit to the table round the cursor; [] where it can't be made. */
export function tableChanges(text, offset, edit) {
  const t = tableAt(text, offset);
  if (!t) return [];
  const { at, grid } = t;
  const out = [];
  if (edit === 'row-below') {
    const below = at.row + at.rows - 1;
    const tr = t.rows[below].el;
    const lineStart = text.lastIndexOf('\n', tr.from - 1) + 1;
    const indent = /^[ \t]*/.exec(text.slice(lineStart))[0];
    let cells = '';
    for (let c = 0; c < t.width; c++) {
      const over = grid[below][c];
      // A cell joined down past this row grows into the new one.
      if (over && over.row + over.rows - 1 > below) { if (over.col === c) out.push(spanChange(text, over, 'rowspan', over.rows + 1)); continue; }
      cells += empty();
    }
    out.push({ from: tr.to, to: tr.to, insert: `\n${indent}<tr>${cells}</tr>` });
  } else if (edit === 'remove-row') {
    const r = at.row;
    cellsOfRow(t, r).forEach((cell) => {
      if (cell.row < r) out.push(spanChange(text, cell, 'rowspan', cell.rows - 1));
      else if (cell.rows > 1 && t.rows[r + 1]) out.push({ from: placeIn(t, r + 1, cell.col), to: placeIn(t, r + 1, cell.col), insert: text.slice(cell.el.from, cell.el.to).replace(/\srowspan\s*=\s*["']?\d+["']?/i, cell.rows > 2 ? ` rowspan="${cell.rows - 1}"` : '') });
    });
    const tr = t.rows[r].el;
    const lineStart = text.lastIndexOf('\n', tr.from - 1) + 1;
    const whole = !text.slice(lineStart, tr.from).trim() && text[tr.to] === '\n';
    out.push(whole ? { from: lineStart, to: tr.to + 1, insert: '' } : { from: tr.from, to: tr.to, insert: '' });
  } else if (edit === 'column-after') {
    const c = at.col + at.cols - 1;
    grid.forEach((row, r) => {
      const over = row[c];
      if (over && over.col + over.cols - 1 > c) { if (over.row === r) out.push(spanChange(text, over, 'colspan', over.cols + 1)); return; }
      const place = placeIn(t, r, c + 1);
      out.push({ from: place, to: place, insert: empty(over && over.row === r ? over.tag : 'td') });
    });
  } else if (edit === 'remove-column') {
    const c = at.col;
    grid.forEach((row, r) => {
      const over = row[c];
      if (!over || over.row !== r) return;
      out.push(over.cols > 1 ? spanChange(text, over, 'colspan', over.cols - 1) : { from: over.el.from, to: over.el.to, insert: '' });
    });
  } else if (edit === 'join-right' || edit === 'join-down') {
    const right = edit === 'join-right';
    const next = right ? grid[at.row][at.col + at.cols] : grid[at.row + at.rows] && grid[at.row + at.rows][at.col];
    if (!next || (right ? next.row !== at.row || next.rows !== at.rows : next.col !== at.col || next.cols !== at.cols)) return [];
    const words = [cellWords(text, at), cellWords(text, next)].filter(Boolean).join(right ? ' ' : '<br>');
    out.push(spanChange(text, at, right ? 'colspan' : 'rowspan', right ? at.cols + next.cols : at.rows + next.rows));
    out.push({ from: at.el.openTo, to: at.el.closeFrom, insert: words });
    out.push({ from: next.el.from, to: next.el.to, insert: '' });
  } else if (edit === 'split') {
    if (at.cols === 1 && at.rows === 1) return [];
    out.push(spanChange(text, at, 'colspan', 1), spanChange(text, at, 'rowspan', 1));
    out.push({ from: at.el.to, to: at.el.to, insert: empty(at.tag).repeat(at.cols - 1) });
    for (let r = at.row + 1; r < at.row + at.rows; r++) out.push({ from: placeIn(t, r, at.col + at.cols), to: placeIn(t, r, at.col + at.cols), insert: empty(at.tag).repeat(at.cols) });
  }
  return out.filter(Boolean);
}

const EDITS = [
  ['row-below', 'add-table-row', 'Add a row below in this table'],
  ['remove-row', 'remove-table-row', 'Take this row out of the table'],
  ['column-after', 'add-table-column', 'Add a column after in this table'],
  ['remove-column', 'remove-table-column', 'Take this column out of the table'],
  ['join-right', 'join-cell-right', 'Join this cell with the next one'],
  ['join-down', 'join-cell-down', 'Join this cell with the one below'],
  ['split', 'split-cell', 'Split this joined cell'],
];

export class HtmlTables extends Feature {
  register() {
    this.plugin.registerMarkdownPostProcessor((el, ctx) => {
      if (this.on) this.markdownInCells(el, ctx);
    });
  }

  /** Reading view: the words of a cell of a table written in HTML drawn as Markdown. A cell holding HTML is left as it is. */
  markdownInCells(el, ctx) {
    const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(el) : null;
    if (!info || !/^\s*<table\b/i.test(info.text.split('\n').slice(info.lineStart, info.lineEnd + 1).join('\n'))) return;
    const cells = Array.from(el.querySelectorAll('td, th')).filter((c) => !c.children.length && /[*_`~=[\]$]|https?:/.test(c.textContent));
    if (!cells.length) return;
    const child = new MarkdownRenderChild(el);
    ctx.addChild(child);
    cells.forEach(async (cell) => {
      const box = el.ownerDocument.createElement('div');
      await MarkdownRenderer.render(this.app, cell.textContent.trim(), box, ctx.sourcePath, child);
      const p = box.querySelector('p');
      // A cell's words, rendered: the paragraph Obsidian makes of them is left out, its words kept.
      cell.replaceChildren(...Array.from((p && box.children.length === 1 ? p : box).childNodes));
    });
  }

  /** The editor: an edit to the table the cursor is in; the cursor kept where it was in the text. */
  edit(editor, kind) {
    const text = editor.getValue();
    const at = editor.posToOffset(editor.getCursor('from'));
    const changes = tableChanges(text, at, kind);
    if (!changes.length) return false;
    const moved = changes.filter((c) => c.to <= at).reduce((n, c) => n + c.insert.length - (c.to - c.from), 0);
    const pos = (i) => editor.offsetToPos(i);
    // One change of the editor's, its places in the text as it was: one undo takes it back.
    editor.transaction({ changes: changes.map((c) => ({ from: pos(c.from), to: pos(c.to), text: c.insert })) });
    editor.setCursor(editor.offsetToPos(Math.max(0, at + moved)));
    return true;
  }

  actions() {
    const inTable = (ctx) => !!tableAt(ctx.editor.getValue(), ctx.editor.posToOffset(ctx.editor.getCursor('from')));
    return EDITS.map(([kind, id, name]) => ({ id, name, on: 'editor', menu: false, when: inTable, run: (ctx) => this.edit(ctx.editor, kind) }));
  }
}
