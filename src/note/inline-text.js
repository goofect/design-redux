/* ------------------------------------------------------------------ */
/* A line's inline Markdown, read as live preview reads it             */
/*                                                                     */
/* Where Markdown takes a line of a list for code, Obsidian draws its  */
/* words as code; the plugin draws them as Obsidian draws the words of */
/* any other line (outline-text.js), from these parts: each element's  */
/* place, its marks (shown only where the cursor is) and what it       */
/* holds. Nothing here touches the editor.                             */
/* ------------------------------------------------------------------ */

// The marks around an element's words, and what the words are drawn as: Obsidian's own classes.
export const EMPHASIS = {
  strongem: { mark: '***', words: 'cm-em cm-strong', format: 'cm-formatting cm-formatting-strong cm-formatting-em' },
  strong: { mark: '**', words: 'cm-strong', format: 'cm-formatting cm-formatting-strong' },
  em: { mark: '*', words: 'cm-em', format: 'cm-formatting cm-formatting-em' },
  strike: { mark: '~~', words: 'cm-strikethrough', format: 'cm-formatting cm-formatting-strikethrough' },
  highlight: { mark: '==', words: 'cm-highlight', format: 'cm-formatting cm-formatting-highlight' },
};

const PUNCT = /[!-/:-@[-`{-~]/;
const SPACE = /\s/;
const WORD = /[\p{L}\p{N}]/u;
const TAG = /^#([\p{L}\p{N}_/-]+)/u;

/**
 * The inline elements of `text` between `from` and `to`, in order: [{ kind, from, to, open, close,
 * inner, parts }], each place an index in `text`; `open` and `close` the element's marks, `inner`
 * what they hold, `parts` the elements inside it. A wiki link or an embed has `target` and `alias`
 * places, a link `label` and `url`, a tag its `name`.
 */
export function inlineParts(text, from = 0, to = text.length) {
  const out = [];
  let i = from;
  // Where a run of `mark` closes, from `start`: not after a space, and for a lone * or _ not inside a double.
  const closing = (mark, start, single) => {
    for (let j = start; j + mark.length <= to; j++) {
      if (text[j] === '\\') { j++; continue; }
      if (text[j] === '`') {
        const run = /^`+/.exec(text.slice(j, to))[0];
        const end = text.indexOf(run, j + run.length);
        if (end > 0 && end < to) j = end + run.length - 1;
        continue;
      }
      if (!text.startsWith(mark, j) || SPACE.test(text[j - 1])) continue;
      if (single && (text[j + 1] === mark || text[j - 1] === mark)) { j++; continue; }
      if (mark[0] === '_' && WORD.test(text[j + mark.length] || '')) continue;
      return j;
    }
    return -1;
  };
  const push = (part) => {
    out.push(part);
    i = part.to;
  };
  while (i < to) {
    const c = text[i];
    const rest = text.slice(i, to);
    if (c === '\\' && i + 1 < to && PUNCT.test(text[i + 1])) { i += 2; continue; }
    if (c === '`') {
      const run = /^`+/.exec(rest)[0];
      const end = text.indexOf(run, i + run.length);
      if (end > 0 && end + run.length <= to && text[end + run.length] !== '`') {
        push({ kind: 'code', from: i, to: end + run.length, open: [i, i + run.length], close: [end, end + run.length], inner: [i + run.length, end], parts: [] });
        continue;
      }
      i += run.length;
      continue;
    }
    const wiki = /^(!?)\[\[([^\]\n]+)\]\]/.exec(rest);
    if (wiki) {
      const open = i + wiki[1].length + 2;
      const pipe = wiki[2].indexOf('|');
      const target = [open, pipe < 0 ? open + wiki[2].length : open + pipe];
      push({ kind: wiki[1] ? 'embed' : 'wikilink', from: i, to: i + wiki[0].length, open: [i, open], close: [i + wiki[0].length - 2, i + wiki[0].length], target, alias: pipe < 0 ? null : [open + pipe + 1, open + wiki[2].length], inner: [open, open + wiki[2].length], parts: [] });
      continue;
    }
    const foot = /^\[\^([^\s\]]+)\]/.exec(rest);
    if (foot) {
      push({ kind: 'footref', from: i, to: i + foot[0].length, open: [i, i + 2], close: [i + foot[0].length - 1, i + foot[0].length], inner: [i + 2, i + foot[0].length - 1], parts: [] });
      continue;
    }
    const link = /^\[([^\]\n]*)\]\(([^)\s]*)\)/.exec(rest);
    if (link) {
      const label = [i + 1, i + 1 + link[1].length];
      push({ kind: 'link', from: i, to: i + link[0].length, open: [i, i + 1], close: [label[1], i + link[0].length], label, url: [label[1] + 2, label[1] + 2 + link[2].length], inner: label, parts: inlineParts(text, label[0], label[1]) });
      continue;
    }
    if (c === '$' && text[i + 1] !== '$' && !SPACE.test(text[i + 1] || ' ')) {
      let end = i + 1;
      while (end < to && !(text[end] === '$' && !SPACE.test(text[end - 1]) && !/\d/.test(text[end + 1] || ''))) end++;
      if (end < to && end > i + 1) {
        push({ kind: 'math', from: i, to: end + 1, open: [i, i + 1], close: [end, end + 1], inner: [i + 1, end], parts: [] });
        continue;
      }
    }
    const kind = Object.keys(EMPHASIS).find((k) => {
      const m = EMPHASIS[k].mark;
      return rest.startsWith(m) || (m.includes('*') && rest.startsWith(m.replace(/\*/g, '_')));
    });
    if (kind) {
      const mark = rest.startsWith(EMPHASIS[kind].mark) ? EMPHASIS[kind].mark : EMPHASIS[kind].mark.replace(/\*/g, '_');
      const opens = !SPACE.test(text[i + mark.length] || ' ') && !(mark[0] === '_' && WORD.test(text[i - 1] || ''));
      const end = opens ? closing(mark, i + mark.length + 1, mark.length === 1) : -1;
      if (end > 0) {
        push({ kind, from: i, to: end + mark.length, open: [i, i + mark.length], close: [end, end + mark.length], inner: [i + mark.length, end], parts: inlineParts(text, i + mark.length, end) });
        continue;
      }
      i += mark.length;
      continue;
    }
    const tag = c === '#' && (i === 0 || SPACE.test(text[i - 1])) ? TAG.exec(rest) : null;
    if (tag && /\D/.test(tag[1])) {
      push({ kind: 'tag', from: i, to: i + tag[0].length, open: [i, i + 1], close: [i + tag[0].length, i + tag[0].length], inner: [i + 1, i + tag[0].length], name: tag[1], parts: [] });
      continue;
    }
    i++;
  }
  return out;
}
