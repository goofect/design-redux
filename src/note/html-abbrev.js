/* ------------------------------------------------------------------ */
/* HTML written short, and written out                                 */
/*                                                                     */
/* An abbreviation as Emmet writes one, the part of it a note needs:   */
/* an element by its name (div when it has none, or what its parent    */
/* holds: an li in a list, a td in a row), .class, #id, [attr=value],  */
/* {words}, *3 for three ($ the number of each), > for inside, + for   */
/* after, ^ for back out, and (…) for a group. Written out a block a   */
/* line and nothing indented, so the Markdown round it stays Markdown; */
/* the first empty place left for the cursor.                          */
/*     ul>li.item$*3      table>tr*2>td*3      details>summary{More}   */
/* ------------------------------------------------------------------ */

import { VOID } from './html-edit.js';

// Elements written on lines of their own.
const BLOCKS = new Set(['div', 'section', 'article', 'aside', 'nav', 'header', 'footer', 'main', 'ul', 'ol', 'li', 'table', 'thead', 'tbody',
  'tfoot', 'tr', 'dl', 'dt', 'dd', 'details', 'summary', 'figure', 'figcaption', 'fieldset', 'legend', 'blockquote', 'select', 'option',
  'hgroup', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'hr', 'form', 'caption']);
// What an element with no name is, inside these.
const HELD = { ul: 'li', ol: 'li', table: 'tr', thead: 'tr', tbody: 'tr', tfoot: 'tr', tr: 'td', select: 'option', dl: 'dt' };
// The attributes an element is written with, empty, when it is given none.
const OWN = { a: ['href'], img: ['src', 'alt'], iframe: ['src'], abbr: ['title'], input: ['type'] };

/** Reads an abbreviation into a tree: [{ name, attrs, classes, text, times, kids }]; null where it is none. */
function parse(src) {
  let i = 0;
  const fail = () => { throw new Error('not an abbreviation'); };
  const word = (re) => { const m = re.exec(src.slice(i)); if (!m) return null; i += m[0].length; return m[0]; };
  const until = (close) => { const at = src.indexOf(close, i); if (at < 0) fail(); const s = src.slice(i, at); i = at + 1; return s; };
  const element = () => {
    if (src[i] === '(') {
      i++;
      const kids = list();
      if (src[i] !== ')') fail();
      i++;
      const times = src[i] === '*' ? (i++, Number(word(/^\d+/) || fail())) : 1;
      return { group: true, kids, times };
    }
    const el = { name: word(/^[a-z][a-z0-9-]*/i), attrs: [], classes: [], text: null, times: 1, kids: [] };
    for (;;) {
      if (src[i] === '.') { i++; el.classes.push(word(/^[\w$-]+/) || fail()); } else if (src[i] === '#') { i++; el.id = word(/^[\w$-]+/) || fail(); } else if (src[i] === '[') {
        i++;
        for (const a of until(']').matchAll(/([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s"']*)))?/g)) el.attrs.push([a[1], a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '']);
      } else if (src[i] === '{') { i++; el.text = until('}'); } else break;
    }
    if (src[i] === '*') { i++; el.times = Number(word(/^\d+/) || fail()); }
    if (!el.name && !el.classes.length && !el.id && !el.attrs.length && el.text === null) fail();
    return el;
  };
  // Siblings joined by + and children by >; ^ climbs out of as many levels as it is written.
  const list = () => {
    const top = [];
    const stack = [top];
    let last = null;
    for (;;) {
      const el = element();
      stack[stack.length - 1].push(el);
      last = el;
      const op = src[i];
      if (op === '+') i++;
      else if (op === '>') { i++; stack.push(last.kids); } else if (op === '^') {
        while (src[i] === '^') { i++; if (stack.length > 1) stack.pop(); }
      } else return top;
    }
  };
  try {
    const tree = list();
    return i === src.length ? tree : null;
  } catch (e) {
    return null;
  }
}

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const attr = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * An abbreviation written out as HTML: { text, at }, `at` where the cursor goes (the first empty place: an element's
 * words, an attribute's value); null where `src` is no abbreviation.
 */
export function expandAbbreviation(src) {
  const tree = parse(String(src).trim());
  if (!tree) return null;
  let at = -1;
  const out = [];
  // The cursor's place: so far written, and `extra` further into what is being built.
  const mark = (extra) => { if (at < 0) at = out.join('').length + extra; };
  const nameOf = (el, parent) => el.name || (parent && HELD[parent]) || 'div';
  const isBlock = (el, parent) => (el.group ? el.kids.some((c) => isBlock(c, parent)) : BLOCKS.has(nameOf(el, parent).toLowerCase()));
  const write = (nodes, parent, n = 1) => {
    // Inside, a block on a line of its own; words beside one another.
    // Each repeated as often as it says, a group's elements in its place, each with its number.
    const spread = (list, at) => list.flatMap((el) => Array.from({ length: el.times }, (_, k) => {
      const num = el.times > 1 ? k + 1 : at;
      return el.group ? spread(el.kids, num) : [{ el, n: num }];
    }).flat());
    const expanded = spread(nodes, n);
    expanded.forEach(({ el, n: num }, k) => {
      const block = isBlock(el, parent);
      if (k > 0 && (block || isBlock(expanded[k - 1].el, parent))) out.push('\n');
      const name = nameOf(el, parent);
      const $ = (t) => String(t).replace(/\$+/g, (d) => String(num).padStart(d.length, '0'));
      let open = `<${name}`;
      if (el.id) open += ` id="${attr($(el.id))}"`;
      if (el.classes.length) open += ` class="${attr(el.classes.map($).join(' '))}"`;
      const given = new Set(el.attrs.map(([a]) => a));
      const attrs = el.attrs.concat((OWN[name] || []).filter((a) => !given.has(a)).map((a) => [a, a === 'type' ? 'text' : '']));
      attrs.forEach(([a, v]) => {
        open += ` ${a}="`;
        if (v === '') mark(open.length);
        open += `${attr($(v))}"`;
      });
      out.push(`${open}>`);
      if (VOID.has(name.toLowerCase())) return;
      const inner = el.kids.some((c) => isBlock(c, name));
      if (el.text !== null) out.push(esc($(el.text)));
      if (inner) out.push('\n');
      if (el.kids.length) write(el.kids, name, num);
      else if (el.text === null) mark(0);
      if (inner) out.push('\n');
      out.push(`</${name}>`);
    });
  };
  write(tree, null);
  const text = out.join('');
  return { text, at: at < 0 ? text.length : at };
}

/**
 * The abbreviation that ends `before` (a line's text up to the cursor): its start in it, or -1. It runs back to a
 * space, or to the line's start, but a space inside {words} or [attributes] is its own.
 */
export function abbreviationStart(before) {
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const c = before[i];
    if (c === '}' || c === ']') depth++;
    else if (c === '{' || c === '[') depth--;
    else if (/\s/.test(c) && depth === 0) return i + 1 < before.length ? i + 1 : -1;
    if (depth < 0) return -1;
  }
  return before.length ? 0 : -1;
}
