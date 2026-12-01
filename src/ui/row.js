/* ------------------------------------------------------------------ */
/* Rows: a note in a list, a folder's line in the outline, a property, */
/* a section's title                                                   */
/*                                                                     */
/* Drawn as what they are: a list is a ul of li, the properties a dl   */
/* (each row's name a dt, its value a dd, a date a time), a section's  */
/* title a heading, a group that folds a details with its summary.     */
/* ------------------------------------------------------------------ */

import { asButton, el, flag } from '../core/dom.js';
import { blank } from '../core/notes.js';
import { iconButton } from './button.js';

/** A list of rows, parted by space. `outline`: the tree's list. */
export function rows(parent, opts = {}) {
  const node = el(parent, 'ul', opts.outline ? 'dr-outline' : 'dr-rows');
  node.setAttribute('role', 'list'); // kept: a list drawn as a grid is no list to some screen readers without it
  return node;
}

/** The properties' list: each row a name and its value, as a description list. */
export function termList(parent) {
  return el(parent, 'dl', 'dr-rows dr-terms');
}

/**
 * A row (never numbered). { name, end (words, grey), selected, current (true, or
 * 'page', 'location'), disabled, error (its end red: what is wrong), run, path }.
 */
export function row(list, opts) {
  const node = el(list, 'li', 'dr-row');
  asButton(node, null, opts.run);
  node.setAttribute('role', 'listitem');
  if (opts.path != null) node.dataset.path = opts.path;
  el(node, 'span', 'dr-row-name dr-text dr-clip', opts.name);
  if (opts.end != null && opts.end !== '') el(node, 'span', 'dr-row-end dr-muted', opts.end);
  flag(node, 'aria-selected', opts.selected);
  flag(node, 'aria-current', opts.current, opts.current === true ? 'true' : opts.current);
  flag(node, 'aria-disabled', opts.disabled);
  flag(node, 'aria-invalid', opts.error);
  return node;
}

/**
 * A property's row, in a termList: its name a `dt` and its value a `dd`, in a `div` with no role, as a
 * description list allows. { name, value, datetime (a date's machine form, for a time element), invalid
 * (the reason), run }. With `run`, the value's words are a button in the `dd` (`.dr-prop-press`), and a
 * press anywhere on the row presses it. An empty value shows a dash.
 */
let whys = 0;
export function propRow(parent, opts) {
  const none = blank(opts.value);
  const node = el(parent, 'div', 'dr-prop');
  el(node, 'dt', 'dr-prop-name dr-muted dr-clip', opts.name);
  const value = el(node, 'dd', `dr-prop-value dr-text dr-clip${none ? ' dr-muted' : ''}`);
  const words = opts.run ? asButton(el(value, 'span', 'dr-prop-press'), null, opts.run) : value;
  if (opts.datetime && !none) el(words, 'time', null, String(opts.value)).setAttribute('datetime', opts.datetime);
  else words.textContent = none ? '—' : String(opts.value);
  if (opts.run) node.addEventListener('click', (e) => { if (!words.contains(e.target)) words.click(); });
  if (opts.invalid) {
    // Wrong: the value red, and the words saying why after it, read with it.
    value.setAttribute('aria-invalid', 'true');
    const why = el(node, 'dd', 'dr-prop-why', opts.invalid);
    why.id = `dr-prop-why-${++whys}`;
    words.setAttribute('aria-describedby', why.id);
  }
  return node;
}

/** A section's title over its rows, a heading. { title, buttons: [what iconButton takes] }. */
export function sectionTitle(parent, opts) {
  const node = el(parent, 'h3', 'dr-section');
  el(node, 'span', 'dr-section-name dr-muted', opts.title);
  (opts.buttons || []).forEach((b) => iconButton(node, b));
  return node;
}

/**
 * A group that folds: the browser's own disclosure, its summary drawn as a section's title.
 * Pressed (or Enter, or Space) it folds and unfolds; folded, an ellipsis after its words says
 * there is more. { title, open }. Returns the details element: the group's rows go in it.
 */
export function disclosure(parent, opts) {
  const node = el(parent, 'details', 'dr-group');
  if (opts.open !== false) node.setAttribute('open', '');
  el(el(node, 'summary', 'dr-section'), 'span', 'dr-section-name dr-muted', opts.title);
  return node;
}

/** A line of words under a row's name, grey, the words `marked` ink where they first stand in it. */
export function rowLine(host, words, marked) {
  const line = el(host, 'span', 'dr-row-line dr-muted');
  const at = marked ? words.toLowerCase().indexOf(marked.toLowerCase()) : -1;
  if (at < 0) return void (line.textContent = words);
  line.appendChild(line.ownerDocument.createTextNode(words.slice(0, at)));
  el(line, 'span', 'dr-row-line-mark', words.slice(at, at + marked.length));
  line.appendChild(line.ownerDocument.createTextNode(words.slice(at + marked.length)));
}
