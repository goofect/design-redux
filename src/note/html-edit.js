/* ------------------------------------------------------------------ */
/* The HTML round the cursor, as text: found, taken off, its values    */
/*                                                                     */
/* An element is found from its tags in the note's text, the          */
/* innermost one the cursor is in; taken off, its words are kept (a   */
/* summary, a legend or a caption as a line of their own) and the      */
/* Markdown inside a block stays Markdown. Its values (a style's,      */
/* an attribute's) are where a person types over one. Code, the        */
/* properties and words in backticks are passed over.                  */
/* ------------------------------------------------------------------ */

import { codeLines } from '../core/text.js';

// Elements with no closing tag.
const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// Elements whose words are a label of the one they are in: kept as a line of their own when it is taken off.
const LABELS = new Set(['summary', 'legend', 'figcaption', 'caption']);
const TAG = /<(\/?)([a-z][a-z0-9]*)\b(?:"[^"]*"|'[^']*'|[^'">])*?(\/?)>/gi;

/** Where code is in `text`, as [from, to] offsets: fenced lines, the properties, words in backticks. */
function codeSpans(text) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  const out = [];
  let at = 0;
  lines.forEach((line, i) => {
    if (code.has(i)) out.push([at, at + line.length]);
    else for (const m of line.matchAll(/`+[^`]*`+/g)) out.push([at + m.index, at + m.index + m[0].length]);
    at += line.length + 1;
  });
  return out;
}

/**
 * The elements written in `text`: [{ name, from, openTo, closeFrom, to }], `from`/`openTo` its opening tag,
 * `closeFrom`/`to` its closing one (the same as `openTo` for an element with none).
 */
export function htmlElements(text) {
  const code = codeSpans(text);
  const inCode = (i) => code.some(([a, b]) => i >= a && i < b);
  const out = [];
  const open = [];
  for (const m of text.matchAll(TAG)) {
    if (inCode(m.index)) continue;
    const name = m[2].toLowerCase();
    const end = m.index + m[0].length;
    if (!m[1]) {
      if (VOID.has(name) || m[3]) out.push({ name, from: m.index, openTo: end, closeFrom: end, to: end });
      else open.push({ name, from: m.index, openTo: end });
      continue;
    }
    const at = open.map((o) => o.name).lastIndexOf(name);
    if (at < 0) continue;
    const el = open[at];
    open.length = at;
    out.push(Object.assign(el, { closeFrom: m.index, to: end }));
  }
  return out.sort((a, b) => a.from - b.from);
}

/** The innermost element `offset` is in (its tags included), or null. A label (a summary, a legend) gives the element it labels. */
export function htmlAt(text, offset) {
  const round = htmlElements(text).filter((e) => e.from <= offset && offset <= e.to && !LABELS.has(e.name) && e.name !== 'rt');
  return round.length ? round.reduce((a, b) => (b.to - b.from < a.to - a.from ? b : a)) : null;
}

/** Whether an element is written on lines of its own: its tags start and end their lines. */
export function isBlockElement(text, el) {
  const lineStart = text.lastIndexOf('\n', el.from - 1) + 1;
  const lineEnd = text.indexOf('\n', el.to);
  return !text.slice(lineStart, el.from).trim() && !text.slice(el.to, lineEnd < 0 ? text.length : lineEnd).trim();
}

const stripTags = (t) => t.replace(TAG, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** What an element holds, as the words it keeps when its HTML is taken off: its labels a line each, an annotation (<rt>) dropped. */
export function innerOf(text, el) {
  let inner = text.slice(el.openTo, el.closeFrom);
  const kids = htmlElements(inner).filter((k) => LABELS.has(k.name) || k.name === 'rt');
  // From the last, so the places found stay true.
  kids.sort((a, b) => b.from - a.from).forEach((k) => {
    const words = k.name === 'rt' ? '' : stripTags(inner.slice(k.openTo, k.closeFrom)).trim();
    // A label on a line of its own stays a line, a blank one after it: the Markdown after it is a block of its own.
    const own = words && isBlockElement(inner, k) && /^\n?[^\n\s]/.test(inner.slice(k.to, k.to + 2)) ? '\n' : '';
    inner = inner.slice(0, k.from) + words + own + inner.slice(k.to);
  });
  if (!isBlockElement(text, el)) return inner;
  return inner.replace(/^\s*\n|\n\s*$/g, '');
}

/** `text` with the element's HTML taken off: { text, from, to }, `from`/`to` where its words now are. */
export function takeOff(text, el) {
  const words = innerOf(text, el);
  return { text: text.slice(0, el.from) + words + text.slice(el.to), from: el.from, to: el.from + words.length };
}

/**
 * The values in an element's opening tag a person may change: [from, to] in `text`, in order. A style's values
 * are each property's; another attribute's is its whole value. The tag's name and the attributes' names are not.
 */
export function htmlValues(text, el) {
  const tag = text.slice(el.from, el.openTo);
  const out = [];
  for (const a of tag.matchAll(/\s([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const value = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4];
    const start = el.from + a.index + a[0].length - value.length - (a[4] !== undefined ? 0 : 1);
    if (a[1].toLowerCase() !== 'style') {
      out.push([start, start + value.length]);
      continue;
    }
    for (const p of value.matchAll(/([a-z-]+)\s*:\s*([^;]*[^;\s])/gi)) {
      const from = start + p.index + p[0].length - p[2].length;
      out.push([from, from + p[2].length]);
    }
  }
  return out;
}

/** The value after `offset` in the element's tag (the first again after the last), or null when it has none. */
export function nextValue(text, el, offset) {
  const values = htmlValues(text, el);
  return values.find(([from]) => from > offset) || values[0] || null;
}

/**
 * HTML a person wrote, as a part Add HTML… can write again (html-text.js's markup): the words it holds where the
 * selection goes (a block's Markdown, an element's words), the first label's words or the first value as the value
 * to change. HTML that is no one element is kept whole, written after the selection. Null for text with no HTML.
 */
export function partOf(selected) {
  const text = selected.replace(/^\s*\n|\s+$/g, '');
  const all = htmlElements(text);
  if (!all.length) return null;
  // The part's own marks, written by the person, made plain brackets: one character for one, so the places found stay true.
  const esc = (t) => t.replace(/[⟦⟨]/g, '[').replace(/[⟧⟩]/g, ']');
  const el = all[0];
  if (el.from !== 0 || el.to !== text.length || el.closeFrom === el.openTo) return esc(text);
  const inner = text.slice(el.openTo, el.closeFrom);
  let at = -1;
  let end = -1;
  if (isBlockElement(text, el) && inner.includes('\n\n')) {
    at = inner.indexOf('\n\n') + 2;
    end = inner.lastIndexOf('\n\n');
  } else if (!htmlElements(inner).length && inner.trim()) {
    at = 0;
    end = inner.length;
  }
  const words = at >= 0 && end > at ? [el.openTo + at, el.openTo + end] : null;
  const label = all.find((k) => LABELS.has(k.name) && (!words || k.to <= words[0] || k.from >= words[1]));
  const value = label && label.closeFrom > label.openTo ? [label.openTo, label.closeFrom] : htmlValues(text, el)[0] || null;
  const marks = [words && [words[0], '⟦'], words && [words[1], '⟧'], value && [value[0], '⟨'], value && [value[1], '⟩']].filter(Boolean);
  if (words && value && value[0] < words[1] && value[1] > words[0]) marks.splice(2);
  // From the last, so the places found stay true.
  let out = esc(text);
  marks.sort((a, b) => b[0] - a[0]).forEach(([i, m]) => { out = out.slice(0, i) + m + out.slice(i); });
  return out;
}

/* Controls a note holds, set by the person and written back: a box to tick (<input type="checkbox">), one of a
   group (<input type="radio" name>), a choice from a list (<select>), and a fold (<details>) left open or closed. */

const KIND_OF = (text, el) => {
  if (el.name === 'select' || el.name === 'details') return el.name;
  if (el.name !== 'input') return null;
  const type = /\stype\s*=\s*["']?([a-z]+)/i.exec(text.slice(el.from, el.openTo));
  return type && ['checkbox', 'radio'].includes(type[1].toLowerCase()) ? type[1].toLowerCase() : null;
};

/** The controls written in `text` at or after `from`, of `kind` ('checkbox', 'radio', 'select', 'details'), in order. */
export function controlsOf(text, kind, from = 0) {
  return htmlElements(text).filter((el) => el.from >= from && KIND_OF(text, el) === kind);
}

/** The change that gives the opening tag `from`–`to` of `text` a flag (checked, selected, open) or takes it off: { from, to, insert }, or null when it is so. */
export function flagChange(text, from, to, name, on) {
  const tag = text.slice(from, to);
  const attr = Array.from(tag.matchAll(/\s([a-z-]+)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi)).find((m) => m.index > 0 && m[1].toLowerCase() === name);
  if (!on) return attr ? { from: from + attr.index, to: from + attr.index + attr[0].length, insert: '' } : null;
  if (attr) return null;
  const end = /\s*\/?>$/.exec(tag);
  return { from: from + end.index, to: from + end.index, insert: ` ${name}` };
}

/**
 * The changes that set the `index`th control of `kind` at or after `from` in `text` to `value`: a box ticked or
 * not, a fold open or not, a radio picked (the others of its group left), a list's `value`th choice picked.
 * [{ from, to, insert }], none where it is so already.
 */
export function controlChanges(text, kind, index, value, from = 0) {
  const el = controlsOf(text, kind, from)[index];
  if (!el) return [];
  const flag = (e, name, on) => flagChange(text, e.from, e.openTo, name, on);
  if (kind === 'checkbox') return [flag(el, 'checked', !!value)].filter(Boolean);
  if (kind === 'details') return [flag(el, 'open', !!value)].filter(Boolean);
  if (kind === 'radio') {
    const groupOf = (r) => { const m = /\sname\s*=\s*["']?([^"'\s>]+)/i.exec(text.slice(r.from, r.openTo)); return m && m[1]; };
    const group = groupOf(el);
    const others = group ? controlsOf(text, 'radio').filter((r) => r !== el && groupOf(r) === group) : [];
    return [flag(el, 'checked', true), ...others.map((r) => flag(r, 'checked', false))].filter(Boolean);
  }
  const options = htmlElements(text).filter((o) => o.name === 'option' && o.from > el.from && o.to < el.to);
  return options.map((o, i) => flag(o, 'selected', i === value)).filter(Boolean);
}

/** `text` with changes made: their places are in the text as it was. */
export const applyChanges = (text, changes) => changes.slice().sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);

/** A note's tasks: { done, all }, its code passed over. */
export function tasksOf(text) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  let done = 0;
  let all = 0;
  lines.forEach((line, i) => {
    const m = !code.has(i) && /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]/.exec(line);
    if (!m) return;
    all += 1;
    if (m[1] !== ' ') done += 1;
  });
  return { done, all };
}

/** The sum of the numbers under `column` (a heading of a Markdown table, any case) in the note's tables. */
export function columnSum(text, column) {
  const lines = text.split('\n');
  const code = codeLines(lines);
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const want = String(column).trim().toLowerCase();
  let sum = 0;
  for (let i = 0; i + 1 < lines.length; i++) {
    if (code.has(i) || !lines[i].includes('|') || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) continue;
    const at = cells(lines[i]).findIndex((c) => c.toLowerCase() === want);
    let j = i + 2;
    for (; j < lines.length && lines[j].includes('|') && !code.has(j); j++) {
      const n = at >= 0 ? parseFloat((cells(lines[j])[at] || '').replace(/[^\d.-]/g, '')) : NaN;
      if (Number.isFinite(n)) sum += n;
    }
    i = j - 1;
  }
  return Math.round(sum * 100) / 100;
}

/** An element's style, property by property: [{ prop, value, from, to }], `from`–`to` the declaration in `text`. */
export function styleOf(text, el) {
  const tag = text.slice(el.from, el.openTo);
  const attr = /\sstyle\s*=\s*(["'])([^"']*)\1/i.exec(tag);
  if (!attr) return [];
  const start = el.from + attr.index + attr[0].length - 1 - attr[2].length;
  return Array.from(attr[2].matchAll(/\s*([a-z-]+)\s*:\s*([^;]*?)\s*(?:;|$)/gi)).filter((d) => d[0].trim()).map((d) => ({ prop: d[1].toLowerCase(), value: d[2], from: start + d.index, to: start + d.index + d[0].length }));
}

/** The change that sets one property of an element's style (written last, or in its place), or takes it off where `value` is ''. */
export function styleChange(text, el, prop, value) {
  const tag = text.slice(el.from, el.openTo);
  const decls = styleOf(text, el);
  const there = decls.filter((d) => d.prop === prop);
  const put = value.trim() ? `${prop}: ${value.trim()}` : '';
  if (there.length) {
    const d = there[there.length - 1];
    const lead = text.slice(d.from, d.to).match(/^\s*/)[0];
    const end = text.slice(d.from, d.to).trim().endsWith(';') ? ';' : '';
    if (put) return { from: d.from, to: d.to, insert: `${lead}${put}${end}` };
    const last = d === decls[decls.length - 1];
    // The last one taken off: the semicolon before it goes too, so none is left trailing.
    const before = last ? text.slice(el.from, d.from).match(/;\s*$/) : null;
    return { from: before ? d.from - before[0].length : d.from, to: d.to, insert: '' };
  }
  if (!put) return null;
  const attr = /\sstyle\s*=\s*(["'])([^"']*)\1/i.exec(tag);
  if (!attr) {
    const end = /\s*\/?>$/.exec(tag);
    return { from: el.from + end.index, to: el.from + end.index, insert: ` style="${put}"` };
  }
  const close = el.from + attr.index + attr[0].length - 1;
  const was = attr[2];
  const sep = !was.trim() ? '' : /;\s*$/.test(was) ? (/\s$/.test(was) ? '' : ' ') : '; ';
  return { from: close, to: close, insert: sep + put };
}

// Elements HTML lets go unclosed: their end is understood.
const MAY_STAY_OPEN = new Set(['p', 'li', 'dt', 'dd', 'tr', 'td', 'th', 'option', 'thead', 'tbody', 'tfoot', 'colgroup', 'rt', 'rp']);
// Elements whose Markdown inside is read only with a blank line round it (html-blocks.js).
const HOLDS = new Set(['article', 'aside', 'blockquote', 'center', 'details', 'div', 'fieldset', 'figure', 'footer', 'header', 'main', 'nav', 'section']);

/**
 * What is wrong with the HTML in a note's `text`, in order: [{ at, words }], `at` the offset. An element never
 * closed, a closing tag that closes nothing, Markdown inside an element with no blank line to read it by, and what
 * Obsidian takes out (a script, an on… attribute, a javascript: address). Code is passed over.
 */
export function htmlProblems(text) {
  const code = codeSpans(text);
  const inCode = (i) => code.some(([a, b]) => i >= a && i < b);
  const out = [];
  const open = [];
  for (const m of text.matchAll(TAG)) {
    if (inCode(m.index)) continue;
    const name = m[2].toLowerCase();
    const tag = m[0];
    if (!m[1]) {
      if (name === 'script') out.push({ at: m.index, words: 'Obsidian takes a <script> out: nothing in a note runs code.' });
      const on = /\s(on[a-z]+)\s*=/i.exec(tag);
      if (on) out.push({ at: m.index, words: `Obsidian takes ${on[1]} out of <${name}>: nothing in a note runs code.` });
      if (/=\s*["']?\s*javascript:/i.test(tag)) out.push({ at: m.index, words: `Obsidian takes a javascript: address out of <${name}>.` });
      if (!VOID.has(name) && !m[3]) open.push({ name, at: m.index, end: m.index + tag.length });
      continue;
    }
    const at = open.map((o) => o.name).lastIndexOf(name);
    if (at < 0) {
      out.push({ at: m.index, words: `</${name}> closes nothing: no <${name}> is open before it.` });
      continue;
    }
    open.splice(at).forEach((o, i) => {
      if (i === 0) {
        const inner = text.slice(o.end, m.index);
        if (HOLDS.has(name) && /\n/.test(inner) && !/\n[ \t]*\n/.test(inner) && /\*\*|__|\[\[|^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>)/m.test(inner)) {
          out.push({ at: o.at, words: `The Markdown in <${name}> shows as typed: put a blank line after <${name}> and before </${name}>.` });
        }
      } else if (!MAY_STAY_OPEN.has(o.name)) out.push({ at: o.at, words: `<${o.name}> is never closed: </${name}> comes first.` });
    });
  }
  open.filter((o) => !MAY_STAY_OPEN.has(o.name)).forEach((o) => out.push({ at: o.at, words: `<${o.name}> is never closed: add </${o.name}> where it ends.` }));
  return out.sort((a, b) => a.at - b.at);
}
