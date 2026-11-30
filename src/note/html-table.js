/* ------------------------------------------------------------------ */
/* Tables written in HTML: cells that join, and Markdown in a cell     */
/*                                                                     */
/* Markdown's tables can't join cells; HTML's can (colspan, rowspan).  */
/* Add HTML… writes one, a row a line, and a Markdown table becomes    */
/* one by a command (its columns' alignment kept), and back again      */
/* while Markdown can hold it. The commands work on the table the      */
/* cursor is in, by its grid (a joined cell covers its places): a row  */
/* added below or taken out, a column added after or taken out, a cell */
/* joined with the next or the one below, or split again. Each changes */
/* only the tags it must; the rest is as written. A cell's words are   */
/* drawn as Markdown in reading view, live preview and a web page, as  */
/* Obsidian leaves them as typed inside HTML.                          */
/* ------------------------------------------------------------------ */

import { Component, MarkdownRenderChild, MarkdownRenderer, Notice } from 'obsidian';
import { ViewPlugin } from '@codemirror/view';
import { codeLines } from '../core/text.js';
import { Feature } from '../core/feature.js';
import { fileOfState, isLive } from './editor-state.js';
import { attrsOf, htmlElements, styleOf } from './html-edit.js';

const span = (text, cell, name) => {
  const a = attrsOf(text, cell).find((x) => x.name === name);
  return a && /^\d+$/.test(a.value.trim()) ? Math.max(1, Number(a.value)) : 1;
};

/**
 * A table written in HTML, as a grid: { table, rows: [{ el, cells }], grid, width }. `grid[r][c]` is the cell over
 * that place, each cell { el, row, col, rows, cols, tag }. A table inside a cell is a table of its own.
 */
function gridOf(text, table, all) {
  const inner = all.filter((e) => e.name === 'table' && e !== table && e.from > table.from && e.to < table.to);
  const own = (e) => e.from > table.from && e.to < table.to && !inner.some((t) => e.from > t.from && e.to < t.to);
  const rows = all.filter((e) => e.name === 'tr' && own(e)).map((tr) => ({ el: tr, cells: all.filter((c) => (c.name === 'td' || c.name === 'th') && c.from > tr.from && c.to < tr.to && own(c)) }));
  const grid = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    row.cells.forEach((el) => {
      while (grid[r][c]) c++;
      const cell = { el, row: r, col: c, rows: span(text, el, 'rowspan'), cols: span(text, el, 'colspan'), tag: el.name };
      for (let i = r; i < Math.min(rows.length, r + cell.rows); i++) for (let j = c; j < c + cell.cols; j++) grid[i][j] = cell;
      c += cell.cols;
    });
  });
  return { table, rows, grid, width: Math.max(0, ...grid.map((g) => g.length)) };
}

/** A row's cells in the order written, as the grid has them. */
const cellsIn = (t, r) => t.rows[r].cells.map((el) => t.grid[r].find((x) => x && x.el === el)).filter(Boolean);

/** The tables written in HTML in `text`, each as its grid, in order. */
export function htmlTables(text) {
  const all = htmlElements(text);
  return all.filter((e) => e.name === 'table').map((t) => gridOf(text, t, all));
}

/** The table round `offset` in `text`, as its grid with `at`, the cell the offset is in (or the nearest before it); null outside a table. */
export function tableAt(text, offset) {
  const all = htmlElements(text);
  const tables = all.filter((e) => e.name === 'table' && e.from <= offset && offset <= e.to);
  if (!tables.length) return null;
  const t = gridOf(text, tables[tables.length - 1], all);
  const cells = t.rows.flatMap((row, r) => cellsIn(t, r));
  // The cell the offset is in, the later of two it stands between; else the nearest before it.
  const before = cells.filter((x) => x.el.from <= offset);
  const at = before.filter((x) => offset <= x.el.to).pop() || before[before.length - 1] || cells[0];
  return at ? Object.assign(t, { at }) : null;
}

/** The change that sets a span on a cell's tag (1 takes it off). */
function spanChange(text, cell, name, n) {
  const a = attrsOf(text, cell.el).find((x) => x.name === name);
  const put = n > 1 ? ` ${name}="${n}"` : '';
  if (a) return { from: a.from, to: a.to, insert: put };
  const end = cell.el.openTo - 1;
  return n > 1 ? { from: end, to: end, insert: put } : null;
}

/** Where a new cell goes in row `r` to stand at column `col`: before the first cell of the row that starts after it. */
function placeIn(t, r, col) {
  const after = cellsIn(t, r).find((x) => x.col >= col);
  return after ? after.el.from : t.rows[r].el.closeFrom;
}

const empty = (tag = 'td') => `<${tag}></${tag}>`;
const cellsOfRow = (t, r) => t.grid[r].filter((x, i, g) => x && g.indexOf(x) === i);

/** A cell's words as written. */
export const cellWords = (text, cell) => text.slice(cell.el.openTo, cell.el.closeFrom).trim();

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

/* Markdown's tables, and HTML's. */

const DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const ALIGN = { ':-': 'left', ':-:': 'center', '-:': 'right' };

/** A row of a Markdown table, its cells' words: split at each | but an escaped one. */
function rowCells(line) {
  const t = line.trim();
  const cells = [''];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') { cells[cells.length - 1] += '\\|'; i++; } else if (t[i] === '|') cells.push(''); else cells[cells.length - 1] += t[i];
  }
  if (t.startsWith('|')) cells.shift();
  if (cells.length > 1 && /(^|[^\\])\|$/.test(t)) cells.pop();
  return cells.map((c) => c.trim());
}

/** The Markdown table on line `at` of `lines`: { from, to } (its head line to its last row), or null. Code is passed over. */
export function markdownTableAt(lines, at) {
  const code = codeLines(lines);
  const row = (i) => i >= 0 && i < lines.length && !code.has(i) && lines[i].includes('|') && !!lines[i].trim();
  if (!row(at)) return null;
  let from = at;
  while (row(from - 1)) from--;
  for (let h = from; h <= at; h++) {
    if (!row(h + 1) || !DELIMITER.test(lines[h + 1])) continue;
    let to = h + 1;
    while (row(to + 1) && !DELIMITER.test(lines[to + 1])) to++;
    if (at <= to) return { from: h, to };
    h = to;
  }
  return null;
}

/** A Markdown table's lines as a table written in HTML, a row a line, each column's alignment on its cells. */
export function tableToHtml(lines) {
  const aligns = rowCells(lines[1]).map((d) => ALIGN[d.replace(/-+/, '-')] || '');
  const width = rowCells(lines[0]).length;
  const row = (line, tag) => {
    const cells = rowCells(line);
    while (cells.length < width) cells.push('');
    return `<tr>${cells.map((c, i) => `<${tag}${aligns[i] ? ` style="text-align: ${aligns[i]}"` : ''}>${c.replace(/\\\|/g, '|')}</${tag}>`).join('')}</tr>`;
  };
  return ['<table>', row(lines[0], 'th'), ...lines.slice(2).map((l) => row(l, 'td')), '</table>'].join('\n');
}

/** A table written in HTML (the grid round the cursor) as a Markdown table's text, or { why } Markdown can't hold it. */
export function tableToMarkdown(text, t) {
  const whys = [];
  const cells = t.rows.flatMap((row, r) => cellsIn(t, r));
  if (cells.some((c) => c.rows > 1 || c.cols > 1)) whys.push('joined cells');
  if (htmlElements(text).some((e) => e.from > t.table.from && e.to < t.table.to && (e.name === 'caption' || e.name === 'table'))) whys.push('a caption or a table inside');
  if (cells.some((c) => cellWords(text, c).includes('\n'))) whys.push('a cell over more than one line');
  const alignOf = (c) => { const d = styleOf(text, c.el).find((s) => s.prop === 'text-align'); return d ? d.value.trim() : ''; };
  const head = t.grid[0] || [];
  const styled = cells.some((c) => attrsOf(text, c.el).some((a) => a.name !== 'style' || styleOf(text, c.el).some((s) => s.prop !== 'text-align')) || alignOf(c) !== alignOf(head[c.col] || c));
  if (styled || attrsOf(text, t.table).length || t.rows.some((r) => attrsOf(text, r.el).length)) whys.push('styles of its own');
  if (whys.length) return { why: `Markdown’s tables can’t hold this one’s ${whys.join(', ')}.` };
  const width = t.width;
  const line = (r) => `| ${Array.from({ length: width }, (_, c) => (t.grid[r][c] ? cellWords(text, t.grid[r][c]).replace(/\|/g, '\\|') : '')).join(' | ')} |`;
  const marks = { left: ':--', center: ':-:', right: '--:' };
  const delimiter = `| ${Array.from({ length: width }, (_, c) => (head[c] && marks[alignOf(head[c])]) || '---').join(' | ')} |`;
  return { text: [line(0), delimiter, ...t.rows.slice(1).map((row, r) => line(r + 1))].join('\n') };
}

/** The Markdown in the cells of the tables in `root` drawn, once each; a cell holding HTML is left as it is. */
function drawCells(app, root, path, component, drawn) {
  root.querySelectorAll('td, th').forEach(async (cell) => {
    if (drawn.has(cell) || cell.children.length || !/[*_`~=[\]$]|https?:/.test(cell.textContent)) return;
    drawn.add(cell);
    const box = cell.ownerDocument.createElement('div');
    await MarkdownRenderer.render(app, cell.textContent.trim(), box, path, component);
    const p = box.querySelector('p');
    // A cell's words, rendered: the paragraph Obsidian makes of them is left out, its words kept.
    cell.replaceChildren(...Array.from((p && box.children.length === 1 ? p : box).childNodes));
  });
}

/** Live preview: the Markdown in the cells of a table written in HTML drawn, as reading view draws it. */
const liveCells = (feature) => ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.component = new Component();
    this.component.load();
    this.drawn = new WeakSet();
    this.draw();
  }

  update(u) {
    // A widget is drawn anew as the cursor leaves it, too.
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || isLive(u.state) !== isLive(u.startState)) this.draw();
  }

  draw() {
    this.view.requestMeasure({ read: () => null, write: () => {
      if (!feature.on || !isLive(this.view.state)) return;
      const path = (fileOfState(this.view.state) || { path: '' }).path;
      this.view.contentDOM.querySelectorAll('.cm-html-embed table').forEach((table) => drawCells(feature.app, table, path, this.component, this.drawn));
    } });
  }

  destroy() {
    this.component.unload();
  }
});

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
    this.registerEditor();
    this.plugin.registerMarkdownPostProcessor((el, ctx) => {
      if (this.on) this.markdownInCells(el, ctx);
    });
  }

  enable() {
    this.useEditor(liveCells(this));
  }

  /** Reading view: the words of a cell of a table written in HTML drawn as Markdown. */
  markdownInCells(el, ctx) {
    const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(el) : null;
    if (!info || !/^\s*<table\b/i.test(info.text.split('\n').slice(info.lineStart, info.lineEnd + 1).join('\n'))) return;
    const child = new MarkdownRenderChild(el);
    ctx.addChild(child);
    drawCells(this.app, el, ctx.sourcePath, child, new WeakSet());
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

  /** The editor: the Markdown table at the cursor written in HTML, so its cells can be joined; the cursor in its first cell. */
  toHtml(editor) {
    const lines = editor.getValue().split('\n');
    const t = markdownTableAt(lines, editor.getCursor().line);
    if (!t) return false;
    const html = tableToHtml(lines.slice(t.from, t.to + 1));
    editor.replaceRange(html, { line: t.from, ch: 0 }, { line: t.to, ch: lines[t.to].length });
    editor.setCursor({ line: t.from + 1, ch: html.split('\n')[1].indexOf('>', 4) + 1 });
    return true;
  }

  /** The editor: the table written in HTML at the cursor made a Markdown table again, where Markdown can hold it. */
  toMarkdown(editor) {
    const text = editor.getValue();
    const t = tableAt(text, editor.posToOffset(editor.getCursor('from')));
    if (!t) return false;
    const out = tableToMarkdown(text, t);
    if (out.why) return void new Notice(out.why);
    editor.replaceRange(out.text, editor.offsetToPos(t.table.from), editor.offsetToPos(t.table.to));
    editor.setCursor(editor.offsetToPos(t.table.from + 2));
    return true;
  }

  actions() {
    const inTable = (ctx) => !!tableAt(ctx.editor.getValue(), ctx.editor.posToOffset(ctx.editor.getCursor('from')));
    const inMarkdownTable = (ctx) => !!markdownTableAt(ctx.editor.getValue().split('\n'), ctx.editor.getCursor().line);
    return EDITS.map(([kind, id, name]) => ({ id, name, on: 'editor', menu: false, when: inTable, run: (ctx) => this.edit(ctx.editor, kind) })).concat([
      { id: 'table-to-html', name: 'Turn this table into HTML, so its cells can be joined', on: 'editor', menu: false, when: inMarkdownTable, run: (ctx) => this.toHtml(ctx.editor) },
      { id: 'table-to-markdown', name: 'Turn this table back into Markdown', on: 'editor', menu: false, when: inTable, run: (ctx) => this.toMarkdown(ctx.editor) },
    ]);
  }
}
