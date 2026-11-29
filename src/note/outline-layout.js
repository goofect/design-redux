/* ------------------------------------------------------------------ */
/* Lists written as text: which lines are items, where a line stands   */
/*                                                                     */
/* A list written as text (3.1., i., a.) stands exactly where one of   */
/* Obsidian's own would: a line's indent is a --list-indent a level (a */
/* tab, or a tab's width of spaces) and the spaces left over as wide   */
/* as they are, as Obsidian draws it; an item's marker comes after     */
/* Obsidian's list inset, and its words hang after the marker. A line  */
/* under an item that is no item stands where its indent puts it, as   */
/* in Obsidian's lists. A place is CSS. Nothing here touches the       */
/* editor.                                                             */
/* ------------------------------------------------------------------ */

import { depth } from '../core/text.js';
import { around, isMarker, LIST_ITEM } from './list-markers.js';

/** The marker an item of a list written as text starts with, its stop and the space after ("ii. "); '' on any other line. `lineOf(i)` a line, from 0. */
export function typedHead(lineOf, n) {
  const line = lineOf(n);
  const m = line.trim() ? LIST_ITEM.exec(line) : null;
  if (!m) return '';
  const near = around({ getLine: lineOf }, n, depth(m[1]));
  return isMarker(m[2], near.sibling, m[3], near.parent) ? `${m[2]}${m[3]}${m[4]}` : '';
}

// A number of Obsidian's own lists, its stop and the space after.
const OWN_NUMBER = /^[ \t\u00a0]*(\d{1,9}[.)][ \t]+)/;

/**
 * The marker a line of a list starts with, as typed: one written as text (typedHead), or a number of
 * Obsidian's own, where Markdown made the line code and Obsidian draws it no list line of its own.
 */
export function numberHead(lineOf, n) {
  const own = OWN_NUMBER.exec(lineOf(n));
  return typedHead(lineOf, n) || (own ? own[1] : '');
}

/** The level of Obsidian's list lines a line's indent puts it at, from 1: a level more for spaces left over. */
export const levelOf = ({ levels, rest }) => levels + (rest ? 1 : 0) + 1;

/**
 * Where a line's words start, as CSS: its indent's levels of Obsidian's --list-indent and its spaces
 * left over (`width(text)` measures in the editor's font), then, on an item, Obsidian's list inset and
 * the marker (`mark` pixels).
 */
export function hangCss({ levels, rest }, mark, width, tab = 4) {
  const indent = `${levels} * var(--list-indent, ${width(' '.repeat(tab))}px) + ${rest ? width(' '.repeat(rest)) : 0}px`;
  return mark == null ? `calc(${indent})` : `calc(${indent} + var(--dr-inset) + ${mark}px)`;
}
