/* ------------------------------------------------------------------ */
/* The HTML a note holds, as text: what Add HTML… writes, and the      */
/* short spellings, folds and heading groups written and taken off     */
/* again (note-html.js puts them in the editor); a part put in the     */
/* editor, a block on lines of its own                                 */
/* ------------------------------------------------------------------ */

export const SCRIPT_MARKS = {
  sup: { short: ['^', '^'], tags: ['<sup>', '</sup>'] },
  sub: { short: ['~', '~'], tags: ['<sub>', '</sub>'] },
};

/** The short spellings in a line of text: [{ kind, from, to, text }]. ~~struck~~ is not a subscript. */
export function findScripts(text) {
  const out = [];
  const re = /\^([^\s^][^^\n]*?)\^|(^|[^~])~([^\s~][^~\n]*?)~(?!~)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1] !== undefined) out.push({ kind: 'sup', from: m.index, to: m.index + m[0].length, text: m[1] });
    else out.push({ kind: 'sub', from: m.index + m[2].length, to: m.index + m[0].length, text: m[3] });
  }
  return out;
}

/** A selection with the marks put round it, or taken off if it has them (either spelling). */
export function toggleScript(selected, kind, syntax = 'short') {
  for (const [open, close] of Object.values(SCRIPT_MARKS[kind])) {
    if (selected.length >= open.length + close.length && selected.startsWith(open) && selected.endsWith(close)) return selected.slice(open.length, selected.length - close.length);
  }
  const [open, close] = SCRIPT_MARKS[kind][syntax === 'tags' ? 'tags' : 'short'];
  return `${open}${selected}${close}`;
}

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (t) => String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The selection folded under a summary (its first line, a heading's marks left off), or a disclosure opened back into its lines. */
export function toggleDetails(selected) {
  const m = /^\s*<details>\s*\n<summary>([\s\S]*?)<\/summary>\n?([\s\S]*?)\n?<\/details>\s*$/.exec(selected);
  if (m) return [unesc(m[1]), m[2].replace(/^\n+|\n+$/g, '')].filter((part, i) => i === 0 || part).join('\n');
  const lines = selected.replace(/\s+$/, '').split('\n');
  const summary = (lines[0] || '').replace(/^#{1,6}\s+/, '').trim() || 'More';
  const body = lines.slice(1).join('\n').replace(/^\n+|\n+$/g, '');
  // A blank line round the body: Markdown in it is still Markdown.
  return `<details>\n<summary>${esc(summary)}</summary>\n\n${body}\n\n</details>`;
}

/** A heading and the line under it as a heading group, or a group back into the two lines. Null when the first line is no heading. */
export function toggleHeadingGroup(text) {
  const m = /^<hgroup>\n<h([1-6])>([\s\S]*?)<\/h\1>\n<p>([\s\S]*?)<\/p>\n<\/hgroup>$/.exec(text.trim());
  if (m) return `${'#'.repeat(Number(m[1]))} ${unesc(m[2])}\n${unesc(m[3])}`;
  const [first, second = ''] = text.replace(/\s+$/, '').split('\n');
  const h = /^(#{1,6})\s+(.+)$/.exec(first || '');
  if (!h) return null;
  return `<hgroup>\n<h${h[1].length}>${esc(h[2].trim())}</h${h[1].length}>\n<p>${esc(second.trim())}</p>\n</hgroup>`;
}

/** A progress bar's tag: its value and its most. */
export function progressTag(value = 0, max = 10) {
  return `<progress value="${value}" max="${max}"></progress>`;
}

/*
 * What HTML can add to a note, for "Add HTML…": each part's name, and its markup. In the markup, ⟦words⟧ is where
 * the selection goes (the words where nothing is selected, left selected to type over), ⟨value⟩ the value a
 * person may change, left selected once the selection is put in, and § the name of a group (radios, folds of which
 * one is open), one the note has none of. Markup on lines of its own is a block, written round whole lines; a blank
 * line round the Markdown it holds keeps it Markdown (html-blocks.js).
 */
export const HTML_PARTS = [
  { name: 'Text that folds under a summary', markup: '<details>\n<summary>⟨Summary⟩</summary>\n\n⟦Text that folds⟧\n\n</details>' },
  { name: 'Folds of which one is open at a time', markup: '<details name="§" open>\n<summary>⟨One⟩</summary>\n\n⟦Text⟧\n\n</details>\n\n<details name="§">\n<summary>Two</summary>\n\nText\n\n</details>\n\n<details name="§">\n<summary>Three</summary>\n\nText\n\n</details>' },
  { name: 'Text in columns', markup: '<div style="columns: ⟨2⟩">\n\n⟦Text⟧\n\n</div>' },
  { name: 'Centred text', markup: '<div style="text-align: ⟨center⟩">\n\n⟦Text⟧\n\n</div>' },
  { name: 'Text in a box', markup: '<div style="border: ⟨1px solid⟩; padding: 1em">\n\n⟦Text⟧\n\n</div>' },
  { name: 'A note box', markup: '<div style="border-left: 4px solid var(--color-blue, #086ddd); background: rgba(var(--color-blue-rgb, 8, 109, 221), 0.1); border-radius: 4px; padding: 0.8em 1em">\n\n⟦Text⟧\n\n</div>' },
  { name: 'A tip box', markup: '<div style="border-left: 4px solid var(--color-green, #08b94e); background: rgba(var(--color-green-rgb, 8, 185, 78), 0.1); border-radius: 4px; padding: 0.8em 1em">\n\n⟦Text⟧\n\n</div>' },
  { name: 'A warning box', markup: '<div style="border-left: 4px solid var(--color-orange, #ec7500); background: rgba(var(--color-orange-rgb, 236, 117, 0), 0.12); border-radius: 4px; padding: 0.8em 1em">\n\n⟦Text⟧\n\n</div>' },
  { name: 'Text on a shaded ground', markup: '<div style="background: ⟨rgb(128 128 128 / 15%)⟩; padding: 1em">\n\n⟦Text⟧\n\n</div>' },
  { name: 'A box with a title', markup: '<fieldset>\n<legend>⟨Title⟩</legend>\n\n⟦Text⟧\n\n</fieldset>' },
  { name: 'Two parts side by side', markup: '<div style="display: flex; flex-wrap: wrap; gap: ⟨2em⟩">\n\n<div style="flex: 1 1 15em">\n\n⟦Left⟧\n\n</div>\n\n<div style="flex: 1 1 15em">\n\nRight\n\n</div>\n\n</div>' },
  { name: 'Parts in a grid', markup: '<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(⟨12em⟩, 1fr)); gap: 1em">\n\n<div>\n\n⟦One⟧\n\n</div>\n\n<div>\n\nTwo\n\n</div>\n\n<div>\n\nThree\n\n</div>\n\n</div>' },
  { name: 'Boxes in a grid', markup: '<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(⟨12em⟩, 1fr)); gap: 1em">\n\n<div style="border: 1px solid rgb(128 128 128 / 40%); border-radius: 6px; padding: 0.8em 1em">\n\n⟦One⟧\n\n</div>\n\n<div style="border: 1px solid rgb(128 128 128 / 40%); border-radius: 6px; padding: 0.8em 1em">\n\nTwo\n\n</div>\n\n</div>' },
  { name: 'A title across the top, on a shaded band', markup: '<div style="padding: 2em 1.5em; text-align: center; background: ⟨rgb(128 128 128 / 12%)⟩; border-radius: 6px">\n\n⟦# Title⟧\n\n</div>' },
  { name: 'Indented text', markup: '<div style="margin-left: ⟨2em⟩">\n\n⟦Text⟧\n\n</div>' },
  { name: 'A figure with a caption', markup: '<figure>\n\n⟦![[Image]]⟧\n\n<figcaption>⟨Caption⟩</figcaption>\n\n</figure>' },
  { name: 'Words on a box over an image', markup: '<div style="position: relative; width: fit-content; line-height: 0">\n\n⟦![[Image]]⟧\n\n<div style="position: absolute; left: 1em; bottom: 1em; max-width: calc(100% - 2em); padding: 0.4em 0.8em; line-height: 1.4; color: white; background: ⟨rgb(0 0 0 / 65%)⟩; border-radius: 6px">Words over it</div>\n\n</div>' },
  { name: 'Words laid over an image on a band', markup: '<div style="position: relative; width: fit-content; line-height: 0">\n\n⟦![[Image]]⟧\n\n<div style="position: absolute; left: 0; right: 0; bottom: 0; padding: 0.6em 1em; line-height: 1.4; color: white; background: rgb(0 0 0 / 50%)">⟨Words over it⟩</div>\n\n</div>' },
  { name: 'An image beside the text after it', markup: '<div style="float: ⟨right⟩; width: 40%; margin: 0 1em 1em">\n\n⟦![[Image]]⟧\n\n</div>' },
  { name: 'A web page or video in the note', markup: '<iframe src="⟨https://example.com⟩" style="width: 100%; height: 400px; border: 0"></iframe>\n' },
  { name: 'A page break when printed or exported to PDF', markup: '<div style="break-after: page"></div>\n' },
  { name: 'A quote and who said it', markup: '<blockquote>\n\n⟦Quote⟧\n\n<cite>⟨Who said it⟩</cite>\n\n</blockquote>' },
  { name: 'A heading with a line under it', markup: '<hgroup>\n<h2>⟦Heading⟧</h2>\n<p>⟨A line under it⟩</p>\n</hgroup>' },
  { name: 'A table whose cells can be joined', markup: '<table>\n<tr><th>⟦Heading⟧</th><th>Heading</th><th>Heading</th></tr>\n<tr><td>⟨Cell⟩</td><td>Cell</td><td>Cell</td></tr>\n<tr><td>Cell</td><td>Cell</td><td>Cell</td></tr>\n</table>' },
  { name: 'Terms and what they mean', markup: '<dl>\n<dt>⟦Term⟧</dt>\n<dd>⟨What it means⟩</dd>\n</dl>' },
  { name: 'Words on a box behind them', markup: '<span style="background: ⟨rgb(0 0 0 / 70%)⟩; color: white; padding: 0.1em 0.4em; border-radius: 4px; box-decoration-break: clone">⟦Text⟧</span>' },
  { name: 'Coloured text', markup: '<span style="color: ⟨red⟩">⟦Text⟧</span>' },
  { name: 'Highlighted text in a colour', markup: '<mark style="background: ⟨rgb(255 200 0 / 40%)⟩">⟦Text⟧</mark>' },
  { name: 'Bigger text', markup: '<span style="font-size: ⟨1.5em⟩">⟦Text⟧</span>' },
  { name: 'Words in a box', markup: '<span style="border: ⟨1px solid⟩; padding: 0 0.3em">⟦Text⟧</span>' },
  { name: 'Underlined text', markup: '<u>⟦Text⟧</u>' },
  { name: 'Superscript', markup: '<sup>⟦2⟧</sup>' },
  { name: 'Subscript', markup: '<sub>⟦2⟧</sub>' },
  { name: 'A key on the keyboard', markup: '<kbd>⟦Ctrl⟧</kbd>' },
  { name: 'An abbreviation and what it stands for', markup: '<abbr title="⟨What it stands for⟩">⟦Abbreviation⟧</abbr>' },
  { name: 'Small print', markup: '<small>⟦Text⟧</small>' },
  { name: 'A quotation inside a line', markup: '<q>⟦Quotation⟧</q>' },
  { name: 'How words are said, written over them', markup: '<ruby>⟦Words⟧<rt>⟨How they are said⟩</rt></ruby>' },
  { name: 'The title of a work', markup: '<cite>⟦Title⟧</cite>' },
  { name: 'A line break inside a line', markup: '<br>' },
  { name: 'A progress bar', markup: '<progress value="⟨0⟩" max="10"></progress>' },
  { name: 'A gauge', markup: '<meter value="⟨0.6⟩"></meter>' },
  { name: 'A box to tick', markup: '<input type="checkbox">' },
  { name: 'Choices of which one is picked', markup: '<label><input type="radio" name="§" checked> ⟦One⟧</label> <label><input type="radio" name="§"> Two</label> <label><input type="radio" name="§"> Three</label>' },
  { name: 'A choice from a list', markup: '<select><option>⟦One⟧</option><option>Two</option><option>Three</option></select>' },
  { name: 'A line of text to fill in', markup: '<input type="text" value="⟨⟩">' },
  { name: 'A number to set', markup: '<input type="number" value="⟨0⟩">' },
  { name: 'A date to pick', markup: '<input type="date" value="⟨⟩">' },
  { name: 'A time to pick', markup: '<input type="time" value="⟨⟩">' },
  { name: 'A slider', markup: '<input type="range" min="0" max="10" value="⟨5⟩">' },
  { name: 'A colour to pick', markup: '<input type="color" value="⟨#000000⟩">' },
  { name: 'How many of this note’s tasks are done', markup: '<progress data-of="tasks"></progress>' },
  { name: 'How many of the tasks under a heading are done', markup: '<progress data-of="tasks" data-under="⟨Heading⟩"></progress>' },
  { name: 'How many tasks are done, in words', markup: '<output data-of="tasks"></output>' },
  { name: 'The sum of a column of this note’s tables', markup: '<output data-sum="⟨Price⟩"></output>' },
  { name: 'The sum of a property of the notes in this folder', markup: '<output data-sum="⟨price⟩" data-in="folder"></output>' },
];

const SLOT = /⟦([^⟧]*)⟧|⟨([^⟩]*)⟩/g;

/** Whether a part's markup is a block, written on lines of its own. */
export const isBlockHtml = (markup) => markup.includes('\n');

/** A part's markup as the person reads it in the chooser: on one line, its words in place. */
export const shownHtml = (markup) => markup.replace(SLOT, (m, words, value) => (words !== undefined ? words : value)).replace(/§/g, 'group').replace(/\n+/g, ' ').trim();

/** A name for a group a note's `text` has none of yet: group, then group-2 and on. */
function freeGroup(text) {
  const taken = new Set(Array.from(String(text).matchAll(/\sname\s*=\s*["']?([^"'\s>]+)/gi)).map((m) => m[1]));
  let n = 1;
  while (taken.has(n === 1 ? 'group' : `group-${n}`)) n++;
  return n === 1 ? 'group' : `group-${n}`;
}

/**
 * A part's markup written round `selected` (or round its own words where it is ''), in a note whose text is `note`:
 * { text, select }, `select` the [from, to] in `text` to leave selected, or null for the cursor after it. Markup that
 * holds no words is written after the selection, a block a blank line after it.
 */
export function writeHtml(markup, selected = '', note = '') {
  if (markup.includes('§')) markup = markup.replace(/§/g, freeGroup(note));
  let text = '';
  let words = null;
  let value = null;
  let at = 0;
  if (selected && !markup.includes('⟦')) text = selected + (isBlockHtml(markup) ? '\n\n' : '');
  for (const m of markup.matchAll(SLOT)) {
    text += markup.slice(at, m.index);
    const put = m[1] !== undefined ? (selected || m[1]) : m[2];
    if (m[1] !== undefined) words = [text.length, text.length + put.length];
    else value = value || [text.length, text.length + put.length];
    text += put;
    at = m.index + m[0].length;
  }
  text += markup.slice(at);
  return { text, select: selected ? value : words || value };
}

/**
 * The editor: a part's markup written round the selection; a block round the whole lines selected or the cursor's
 * line (none where it is empty), on lines of its own. What to type over, or the value to change, is left selected.
 */
export function putHtml(editor, markup) {
  const start = editor.getCursor('from');
  const end = editor.getCursor('to');
  if (isBlockHtml(markup)) {
    const last = end.ch === 0 && end.line > start.line ? end.line - 1 : end.line;
    const lines = editor.getRange({ line: start.line, ch: 0 }, { line: last, ch: editor.getLine(last).length });
    return void putBlock(editor, markup, start.line, last, lines.trim() ? lines : '');
  }
  const { text, select } = writeHtml(markup, editor.getSelection(), editor.getValue());
  place(editor, start, end, '', text, select || [text.length, text.length]);
}

/**
 * The editor: a block's markup in place of lines `first`–`last`, round `inner`, on lines of its own: after `kept`
 * (words that stay, a line of their own), a blank line from the lines round it, as Markdown reads a block.
 */
export function putBlock(editor, markup, first, last, inner = '', kept = '') {
  const prev = kept || (first > 0 ? editor.getLine(first - 1) : '');
  const next = last < editor.lastLine() ? editor.getLine(last + 1) : '';
  const { text, select } = writeHtml(markup, inner, editor.getValue());
  const before = (kept ? `${kept}\n` : '') + (prev.trim() ? '\n' : '');
  place(editor, { line: first, ch: 0 }, { line: last, ch: editor.getLine(last).length }, before, text + (next.trim() ? '\n' : ''), select || [text.length, text.length]);
}

// `text` written over `from`–`to` after `before`, `select` (in `text`) selected.
function place(editor, from, to, before, text, select) {
  editor.replaceRange(before + text, from, to);
  const base = editor.posToOffset(from) + before.length;
  editor.setSelection(editor.offsetToPos(base + select[0]), editor.offsetToPos(base + select[1]));
}
