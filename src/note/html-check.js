/* ------------------------------------------------------------------ */
/* The HTML a note holds, checked                                      */
/*                                                                     */
/* What is wrong with it, each in words at its place: an element never */
/* closed, a closing tag that closes nothing, Markdown inside an       */
/* element with no blank line to be read by, what Obsidian takes out   */
/* (a script, a style, an on… attribute, a javascript: address), a     */
/* name that is no element, which Obsidian takes out too, a radio in   */
/* no group, an image with no alt and a link with no address. Where    */
/* the fix is sure, it comes with it: blank lines put round the        */
/* Markdown, a misspelt name made the one it is nearest. Code is       */
/* passed over.                                                        */
/* ------------------------------------------------------------------ */

import { HOLDERS } from './html-blocks.js';
import { VOID, htmlElements, htmlTags } from './html-edit.js';

// Elements HTML lets go unclosed: their end is understood.
const MAY_STAY_OPEN = new Set(['p', 'li', 'dt', 'dd', 'tr', 'td', 'th', 'option', 'thead', 'tbody', 'tfoot', 'colgroup', 'rt', 'rp']);
// What Obsidian takes out of a note, and why it is no loss or what to write instead.
const TAKEN_OUT = {
  script: 'nothing in a note runs code',
  style: 'style the element itself (Style the HTML…), or the vault with a CSS snippet',
  noscript: 'nothing in a note runs code',
  embed: 'an <iframe> shows a page or a video',
  object: 'an <iframe> shows a page or a video',
  frame: 'an <iframe> shows a page or a video',
  frameset: 'an <iframe> shows a page or a video',
  link: 'a note has no head to hold it',
  meta: 'a note has no head to hold it',
  base: 'a note has no head to hold it',
  portal: 'an <iframe> shows a page or a video',
};
// The elements Obsidian draws (as found in Obsidian 1.15), the ones a person writes most first.
const KNOWN = ('div span details summary p a img br hr table tr td th thead tbody tfoot caption col colgroup ul ol li dl dt dd '
  + 'h1 h2 h3 h4 h5 h6 b i u s em strong mark small sub sup kbd code pre blockquote q cite abbr time del ins figure figcaption '
  + 'fieldset legend aside section article header footer nav main hgroup iframe video audio source track picture progress meter '
  + 'output input select option optgroup label button textarea form datalist ruby rt rp center font big tt strike dfn samp var '
  + 'bdi bdo wbr address data dialog search map area canvas template slot menu dir acronym marquee nobr blink svg math').split(' ');
const KNOWN_SET = new Set(KNOWN);
// Elements with their own: what is inside them is not HTML's to know.
const FOREIGN = new Set(['svg', 'math']);

/** How many letters part `a` from `b`: one put in, taken out, changed or two swapped. */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i].concat(Array(b.length).fill(0)));
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** The element a name that is none was most likely meant to be, or null where none is near enough to be sure. */
export function meantElement(name) {
  if (name.length < 3) return null;
  const most = name.length < 5 ? 1 : 2;
  let best = null;
  KNOWN.forEach((k) => {
    const d = distance(name, k);
    if (d <= most && (!best || d < best.d)) best = { k, d };
  });
  return best && best.k;
}

/** Blank lines put round the Markdown an element holds, where they make it one GitHub reads; null where they can't. */
function blankLines(text, open, closeFrom, closeTo) {
  const lineStart = text.lastIndexOf('\n', open.at - 1) + 1;
  const lineEnd = text.indexOf('\n', closeTo);
  if (lineStart !== open.at || text.slice(open.at, open.end).includes('\n') || text.slice(closeTo, lineEnd < 0 ? text.length : lineEnd).trim()) return null;
  const inner = text.slice(open.end, closeFrom);
  const lead = /^[ \t]*\n?/.exec(inner)[0];
  const trail = /\n?[ \t]*$/.exec(inner)[0];
  return { says: 'put blank lines round it', changes: [{ from: open.end, to: open.end + lead.length, insert: '\n\n' }, { from: closeFrom - trail.length, to: closeFrom, insert: '\n\n' }] };
}

/** A name that is no element made the one meant: its opening tag's name and its closing tag's. */
function renamed(text, tag, meant) {
  const el = htmlElements(text).find((e) => e.from === tag.from);
  const changes = [{ from: tag.from + 1, to: tag.from + 1 + tag.name.length, insert: meant }];
  if (el && el.closeFrom > el.openTo) changes.push({ from: el.closeFrom + 2, to: el.closeFrom + 2 + tag.name.length, insert: meant });
  return { says: `make it <${meant}>`, changes };
}

/**
 * What is wrong with the HTML in a note's `text`, in order: [{ at, words, fix }], `at` the offset, `fix` (where
 * one is sure) { says, changes } to make with applyChanges.
 */
export function htmlProblems(text) {
  const out = [];
  const open = [];
  let foreign = 0;
  for (const t of htmlTags(text)) {
    const { name } = t;
    if (!t.close) {
      if (TAKEN_OUT[name]) out.push({ at: t.from, words: `Obsidian takes a <${name}> out: ${TAKEN_OUT[name]}.` });
      else if (!foreign && !KNOWN_SET.has(name)) {
        const meant = meantElement(name);
        out.push(meant
          ? { at: t.from, words: `Obsidian draws no <${name}>: is it <${meant}>?`, fix: renamed(text, t, meant) }
          : { at: t.from, words: `Obsidian draws no <${name}>: its tags are taken out and its words left.` });
      }
      const on = /\s(on[a-z]+)\s*=/i.exec(t.tag);
      if (on) out.push({ at: t.from, words: `Obsidian takes ${on[1]} out of <${name}>: nothing in a note runs code.` });
      if (/=\s*["']?\s*javascript:/i.test(t.tag)) out.push({ at: t.from, words: `Obsidian takes a javascript: address out of <${name}>.` });
      if (name === 'img' && !/\salt\s*=/i.test(t.tag)) out.push({ at: t.from, words: 'An image with no alt: give it words for who can’t see it (alt="…"), or alt="" if it says nothing.' });
      if (name === 'a' && !/\shref\s*=\s*["']?[^"'\s>]/i.test(t.tag) && !/\s(id|name)\s*=/i.test(t.tag)) out.push({ at: t.from, words: 'A link with no address: give it one (href="…").' });
      if (name === 'input' && /\stype\s*=\s*["']?radio\b/i.test(t.tag) && !/\sname\s*=/i.test(t.tag)) out.push({ at: t.from, words: 'A radio with no name is a group of its own: give the radios of one group the same name.' });
      if (VOID.has(name) || t.self) continue;
      if (FOREIGN.has(name)) foreign += 1;
      open.push({ name, at: t.from, end: t.to });
      continue;
    }
    const at = open.map((o) => o.name).lastIndexOf(name);
    if (at < 0) {
      out.push({ at: t.from, words: `</${name}> closes nothing: no <${name}> is open before it.` });
      continue;
    }
    open.splice(at).forEach((o, i) => {
      if (FOREIGN.has(o.name)) foreign -= 1;
      if (i === 0) {
        const inner = text.slice(o.end, t.from);
        if (HOLDERS.has(name) && /\n/.test(inner) && !/\n[ \t]*\n/.test(inner) && /\*\*|__|\[\[|^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>)/m.test(inner)) {
          out.push({ at: o.at, words: `The Markdown in <${name}> shows as typed: put a blank line after <${name}> and before </${name}>.`, fix: blankLines(text, o, t.from, t.to) });
        }
      } else if (!MAY_STAY_OPEN.has(o.name)) out.push({ at: o.at, words: `<${o.name}> is never closed: </${name}> comes first.` });
    });
  }
  open.filter((o) => !MAY_STAY_OPEN.has(o.name)).forEach((o) => out.push({ at: o.at, words: `<${o.name}> is never closed: add </${o.name}> where it ends.` }));
  return out.map((p) => (p.fix ? p : { at: p.at, words: p.words })).sort((a, b) => a.at - b.at);
}
