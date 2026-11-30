/* ------------------------------------------------------------------ */
/* Totals drawn from a note                                            */
/*                                                                     */
/* Written in the note, drawn from it and never written back: a        */
/* progress bar of its tasks done (<progress data-of="tasks">), or of  */
/* those under a heading (data-under="Groceries"), the same as words   */
/* (<output data-of="tasks">: "2 of 5"); a column of its tables,       */
/* Markdown's or HTML's, summed or read (<output data-sum="Price">,    */
/* data-average, data-min, data-max, data-count: the rows with a       */
/* number); and with data-in="folder", a property of the notes in its  */
/* folder read so, from the library's index. html-controls.js draws    */
/* them again as the note, or its folder, changes.                     */
/* ------------------------------------------------------------------ */

import { codeLines } from '../core/text.js';
import { cellWords, htmlTables } from './table-text.js';

const READS = ['sum', 'average', 'min', 'max', 'count'];
export const TOTALS = `progress[data-of="tasks"], output[data-of="tasks"], ${READS.map((r) => `output[data-${r}]`).join(', ')}`;

/**
 * A note's tasks: { done, all }, its code passed over; with `under`, only those under the heading of that name (any
 * level, any case) up to the next heading as high or higher.
 */
export function tasksOf(text, under = null) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  const want = under === null ? null : String(under).trim().toLowerCase();
  let level = want === null ? 0 : -1;
  let done = 0;
  let all = 0;
  lines.forEach((line, i) => {
    const h = !code.has(i) && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h && want !== null) {
      if (level > 0 && h[1].length <= level) level = -1;
      if (level < 0 && h[2].toLowerCase() === want) level = h[1].length;
      return;
    }
    const m = level >= 0 && !code.has(i) && /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]/.exec(line);
    if (!m) return;
    all += 1;
    if (m[1] !== ' ') done += 1;
  });
  return { done, all };
}

/** A cell's number: its tags and all but the digits, point and sign left out; NaN where it has none. */
export const numberIn = (words) => parseFloat(String(words).replace(/<[^>]*>/g, '').replace(/[^\d.-]/g, ''));

/** The numbers under `column` (a heading of a table, any case) in the note's tables, Markdown's then HTML's. */
export function columnValues(text, column) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const want = String(column).trim().toLowerCase();
  const out = [];
  const add = (words) => { const n = numberIn(words); if (Number.isFinite(n)) out.push(n); };
  for (let i = 0; i + 1 < lines.length; i++) {
    if (code.has(i) || !lines[i].includes('|') || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) continue;
    const at = cells(lines[i]).findIndex((c) => c.toLowerCase() === want);
    let j = i + 2;
    for (; j < lines.length && lines[j].includes('|') && !code.has(j); j++) if (at >= 0) add(cells(lines[j])[at] || '');
    i = j - 1;
  }
  htmlTables(text).forEach((t) => {
    const col = (t.grid[0] || []).findIndex((c) => c && cellWords(text, c).replace(/<[^>]*>/g, '').trim().toLowerCase() === want);
    // A cell joined down is counted once, in the row it starts in.
    if (col >= 0) t.grid.slice(1).forEach((row, r) => { const c = row[col]; if (c && c.row === r + 1 && c.col === col) add(cellWords(text, c)); });
  });
  return out;
}

const round = (n) => Math.round(n * 100) / 100;

/** A column read one way (sum, average, min, max, count): a number, or '' where it has none to read. */
export function columnTotal(text, column, read = 'sum') {
  return readNumbers(columnValues(text, column), read);
}

/** The sum of the numbers under `column` in the note's tables. */
export const columnSum = (text, column) => columnTotal(text, column, 'sum');

/** Numbers read one way (sum, average, min, max, count): a number, or '' where there is none to read. */
export function readNumbers(values, read = 'sum') {
  if (read === 'count') return values.length;
  if (read === 'sum') return round(values.reduce((a, b) => a + b, 0));
  if (!values.length) return '';
  if (read === 'average') return round(values.reduce((a, b) => a + b, 0) / values.length);
  return round(read === 'min' ? Math.min(...values) : Math.max(...values));
}

/**
 * The totals drawn in `root`, filled from the note's `text`. An <output data-in="folder"> reads a property of the
 * notes in the note's folder, not a column: `folder(key)` gives their numbers, null where it is not known.
 */
export function fillTotals(root, text, folder = null) {
  const totals = root.querySelectorAll(TOTALS);
  if (!totals.length) return;
  totals.forEach((el) => {
    const tasks = tasksOf(text, el.getAttribute('data-under'));
    if (el.tagName === 'OUTPUT' && el.getAttribute('data-of') === 'tasks') return void (el.textContent = `${tasks.done} of ${tasks.all}`);
    if (el.tagName === 'OUTPUT') {
      const read = READS.find((r) => el.hasAttribute(`data-${r}`));
      const name = el.getAttribute(`data-${read}`);
      if (el.getAttribute('data-in') !== 'folder') return void (el.textContent = String(columnTotal(text, name, read)));
      const values = folder ? folder(name) : null;
      return void (el.textContent = values ? String(readNumbers(values, read)) : '');
    }
    el.max = Math.max(1, tasks.all);
    el.value = tasks.done;
    el.setAttribute('aria-valuetext', `${tasks.done} of ${tasks.all} done`);
  });
}
