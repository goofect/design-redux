/* ------------------------------------------------------------------ */
/* Tables, as text: HTML's as a grid, Markdown's as lines              */
/*                                                                     */
/* A table written in HTML read as the grid its cells cover (a joined  */
/* cell covers its places); a Markdown table found round a line, and   */
/* each written as the other while it can be. A table sorted by a      */
/* column: its rows in order of that column's words, numbers by size,  */
/* the empty last; the heading rows (and a footing) left where they    */
/* are. html-table.js makes the edits and the commands.                */
/* ------------------------------------------------------------------ */

import { byName, codeLines } from '../core/text.js';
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
export const cellsIn = (t, r) => t.rows[r].cells.map((el) => t.grid[r].find((x) => x && x.el === el)).filter(Boolean);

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

/** A cell's words as written. */
export const cellWords = (text, cell) => text.slice(cell.el.openTo, cell.el.closeFrom).trim();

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

/* Sorted. */

const NUMBER = /^[^\d\-+]{0,3}[-+]?\d[\d,]*(\.\d+)?\s*[^\d\s]{0,3}$/;
const plain = (words) => String(words).replace(/<[^>]*>/g, '').replace(/\\\|/g, '|').trim();

/** How two cells' words go in order: numbers by size, words as a person reads them, the empty last. */
export function compareCells(a, b) {
  const x = plain(a);
  const y = plain(b);
  if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
  if (NUMBER.test(x) && NUMBER.test(y)) return parseFloat(x.replace(/[^\d.-]/g, '')) - parseFloat(y.replace(/[^\d.-]/g, ''));
  return byName(x, y);
}

/** `keys` in order, rising; falling where they are so already. Returns { order, rising }: the places in turn. */
function ordered(keys) {
  // The empty last either way.
  const by = (dir) => (i, j) => (plain(keys[i]) && plain(keys[j]) ? dir * compareCells(keys[i], keys[j]) : compareCells(keys[i], keys[j])) || i - j;
  const rise = keys.map((k, i) => i).sort(by(1));
  const fall = keys.map((k, i) => i).sort(by(-1));
  const moves = (order) => order.some((k, i) => k !== i);
  return moves(rise) || !moves(fall) ? { order: rise, rising: true } : { order: fall, rising: false };
}

/** The column of a Markdown table's `line` that `ch` stands in. */
export function markdownColumnAt(line, ch) {
  let col = 0;
  for (let i = 0; i < Math.min(ch, line.length); i++) if (line[i] === '|' && line[i - 1] !== '\\') col++;
  return Math.max(0, line.trim().startsWith('|') ? col - 1 : col);
}

/** A Markdown table's `lines` sorted by column `col`: { lines, rising, heading }. */
export function sortMarkdownTable(lines, col) {
  const body = lines.slice(2);
  const { order, rising } = ordered(body.map((l) => rowCells(l)[col] || ''));
  return { lines: lines.slice(0, 2).concat(order.map((i) => body[i])), rising, heading: plain(rowCells(lines[0])[col] || '') };
}

/**
 * A table written in HTML (its grid) sorted by column `col`: { changes, rising, heading }, or { why } it can't be:
 * its body rows joined. The heading rows (in a <thead>, or a first row of <th>) and a <tfoot>'s stay.
 */
export function sortHtmlTable(text, t, col) {
  const all = htmlElements(text);
  const within = (name) => (row) => all.some((e) => e.name === name && e.from < row.el.from && row.el.to < e.to && e.from > t.table.from);
  const headed = t.rows.some(within('thead'));
  const fixed = t.rows.map((row, r) => within('thead')(row) || within('tfoot')(row) || (!headed && r === 0 && cellsIn(t, 0).every((c) => c.tag === 'th')));
  const body = t.rows.map((row, r) => r).filter((r) => !fixed[r]);
  if (body.some((r) => t.grid[r].some((c) => c && (c.rows > 1 || c.row !== r)))) return { why: 'This table’s rows are joined: split them to sort it.' };
  const head = t.grid[fixed.indexOf(true)] || [];
  const { order, rising } = ordered(body.map((r) => (t.grid[r][col] ? cellWords(text, t.grid[r][col]) : '')));
  const row = (r) => text.slice(t.rows[r].el.from, t.rows[r].el.to);
  const changes = body.map((r, i) => ({ from: t.rows[r].el.from, to: t.rows[r].el.to, insert: row(body[order[i]]) })).filter((c, i) => order[i] !== i);
  return { changes, rising, heading: head[col] ? plain(cellWords(text, head[col])) : '' };
}
