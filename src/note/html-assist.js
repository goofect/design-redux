/* ------------------------------------------------------------------ */
/* Help writing HTML: tags suggested, a style set, the HTML checked    */
/*                                                                     */
/* Suggestions: after < and a letter, the tags that begin so, each     */
/* named in plain words; inside a tag, its attributes; inside a style, */
/* its properties. Obsidian's own suggestion list, open only while     */
/* what is typed fits (the author's one exception to typing staying    */
/* Obsidian's). A command offers the same at the cursor in a chooser.  */
/* Style the HTML…: a property of the style round the cursor named in  */
/* plain words (line colour, roundness, fill…), its value asked for.   */
/* An abbreviation written out (html-abbrev.js), and HTML selected     */
/* turned into Markdown by Obsidian's own reader.                      */
/* Check the HTML: what is wrong with a note's HTML, each in words     */
/* with its line (html-check.js); one chosen is gone to, and fixed     */
/* where the fix is sure.                                              */
/* ------------------------------------------------------------------ */

import { EditorSuggest, Notice, htmlToMarkdown } from 'obsidian';
import { codeLines } from '../core/text.js';
import { Feature } from '../core/feature.js';
import { choose } from '../ui/choose.js';
import { ask } from '../ui/sheet.js';
import { abbreviationStart, expandAbbreviation } from './html-abbrev.js';
import { htmlProblems } from './html-check.js';
import { htmlAt, styleChange, styleOf } from './html-edit.js';
import { isBlockHtml, putBlock, putHtml, writeHtml } from './html-text.js';

// The tags, each in plain words, and what choosing it writes, in Add HTML…'s marks (html-text.js): ⟨value⟩ is
// left selected, ⟦⟧ is where the cursor goes.
const TAGS = [
  ['div', 'A block: a box, columns, a layout', '<div>\n\n⟦⟧\n\n</div>'],
  ['span', 'Words styled inside a line', '<span style="⟦⟧"></span>'],
  ['details', 'Text that folds under a summary', '<details>\n<summary>⟨Summary⟩</summary>\n\n\n\n</details>'],
  ['fieldset', 'A box with a title', '<fieldset>\n<legend>⟨Title⟩</legend>\n\n\n\n</fieldset>'],
  ['figure', 'An image with a caption', '<figure>\n\n⟦⟧\n\n<figcaption></figcaption>\n\n</figure>'],
  ['blockquote', 'A quote', '<blockquote>\n\n⟦⟧\n\n</blockquote>'],
  ['aside', 'A side note', '<aside>\n\n⟦⟧\n\n</aside>'],
  ['section', 'A part of the note', '<section>\n\n⟦⟧\n\n</section>'],
  ['nav', 'A list of links', '<nav>\n\n⟦⟧\n\n</nav>'],
  ['table', 'A table whose cells can be joined', '<table>\n<tr><th>⟨Heading⟩</th><th>Heading</th></tr>\n<tr><td>Cell</td><td>Cell</td></tr>\n</table>'],
  ['tr', 'A row of a table', '<tr><td>⟦⟧</td></tr>'],
  ['td', 'A cell of a table', '<td>⟦⟧</td>'],
  ['th', 'A heading cell of a table', '<th>⟦⟧</th>'],
  ['caption', 'A table’s title', '<caption>⟦⟧</caption>'],
  ['a', 'A link to a web address', '<a href="⟦⟧"></a>'],
  ['img', 'An image from an address', '<img src="⟦⟧" alt="">'],
  ['iframe', 'A web page or video in the note', '<iframe src="⟦⟧" style="width: 100%; height: 400px; border: 0"></iframe>'],
  ['mark', 'Highlighted text', '<mark>⟦⟧</mark>'],
  ['u', 'Underlined text', '<u>⟦⟧</u>'],
  ['s', 'Struck-through text', '<s>⟦⟧</s>'],
  ['ins', 'Text marked as added', '<ins>⟦⟧</ins>'],
  ['del', 'Text marked as taken out', '<del>⟦⟧</del>'],
  ['small', 'Small print', '<small>⟦⟧</small>'],
  ['sup', 'Superscript', '<sup>⟦⟧</sup>'],
  ['sub', 'Subscript', '<sub>⟦⟧</sub>'],
  ['kbd', 'A key on the keyboard', '<kbd>⟦⟧</kbd>'],
  ['abbr', 'An abbreviation and what it stands for', '<abbr title="">⟦⟧</abbr>'],
  ['dfn', 'A term, defined where it stands', '<dfn>⟦⟧</dfn>'],
  ['q', 'A quotation inside a line', '<q>⟦⟧</q>'],
  ['cite', 'The title of a work, or who said it', '<cite>⟦⟧</cite>'],
  ['time', 'A date or a time', '<time>⟦⟧</time>'],
  ['code', 'Code inside a line', '<code>⟦⟧</code>'],
  ['br', 'A line break inside a line', '<br>⟦⟧'],
  ['hr', 'A line across', '<hr>⟦⟧'],
  ['progress', 'A progress bar', '<progress value="⟨0⟩" max="10"></progress>'],
  ['meter', 'A gauge', '<meter value="⟨0.6⟩"></meter>'],
  ['input', 'A box to tick, or a field to fill in', '<input type="⟨checkbox⟩">'],
  ['label', 'Words that go with a box or a field', '<label>⟦⟧</label>'],
  ['select', 'A choice from a list', '<select><option>⟦⟧</option><option></option></select>'],
  ['option', 'A choice of a list', '<option>⟦⟧</option>'],
  ['output', 'A sum of a column, drawn from the note', '<output data-sum="⟨Price⟩"></output>'],
  ['ruby', 'How words are said, written over them', '<ruby>⟦⟧<rt></rt></ruby>'],
  ['dl', 'Terms and what they mean', '<dl>\n<dt>⟦⟧</dt>\n<dd></dd>\n</dl>'],
  ['hgroup', 'A heading with a line under it', '<hgroup>\n<h2>⟦⟧</h2>\n<p></p>\n</hgroup>'],
].map(([name, words, snippet]) => ({ kind: 'tag', name, words, snippet }));

// Attributes: any element's, then one element's own. Choosing one writes it, the cursor between its quotes.
const COMMON = [['style', 'How it looks'], ['title', 'Words shown when pointed at'], ['class', 'A name a CSS snippet styles'], ['id', 'A name a link goes to']];
const OWN = {
  a: [['href', 'The address it goes to']], img: [['src', 'The image’s address'], ['alt', 'Words for who can’t see it'], ['width', 'How wide']],
  iframe: [['src', 'The page’s address'], ['width', 'How wide'], ['height', 'How tall']], td: [['colspan', 'Columns it covers'], ['rowspan', 'Rows it covers']],
  th: [['colspan', 'Columns it covers'], ['rowspan', 'Rows it covers']], details: [['open', 'Open when the note opens', true], ['name', 'The group of folds of which one is open']],
  input: [['type', 'checkbox, radio, text, number, date, time, range or color'], ['value', 'What it holds'], ['checked', 'Ticked', true], ['name', 'The group of radios it is in'], ['min', 'The least'], ['max', 'The most'], ['step', 'How far one step goes'], ['placeholder', 'Words shown while it is empty']],
  option: [['selected', 'The one chosen', true]],
  progress: [['value', 'How far'], ['max', 'How far is full'], ['data-of', 'tasks: drawn from the note’s tasks'], ['data-under', 'The heading whose tasks it counts']], meter: [['value', 'Its value'], ['min', 'The least'], ['max', 'The most']],
  label: [['for', 'The id of the box or field it names']],
  ol: [['start', 'The first number'], ['reversed', 'Counting down', true]], abbr: [['title', 'What it stands for']], dfn: [['title', 'Its meaning, where the sentence round it says more']],
  output: [['data-sum', 'The column it sums'], ['data-average', 'The column it averages'], ['data-min', 'The column whose least it shows'], ['data-max', 'The column whose most it shows'], ['data-count', 'The column whose numbers it counts'], ['data-in', 'folder: a property of the notes in its folder, not a column'], ['data-of', 'tasks: how many are done, in words'], ['data-under', 'The heading whose tasks it counts']],
};

/** A style's properties, in plain words, with a value to show what one looks like. */
export const STYLE_PROPS = [
  ['border', 'The line round it', '1px solid'], ['border-color', 'The line’s colour', 'teal'], ['border-width', 'The line’s thickness', '2px'],
  ['border-style', 'The line’s kind: solid, dashed, dotted, double', 'dashed'], ['border-radius', 'Roundness of the corners', '8px'],
  ['border-left', 'A line on the left only', '4px solid orange'], ['background', 'The fill behind it', 'rgb(0 128 128 / 15%)'],
  ['color', 'The colour of its text', 'navy'], ['padding', 'Space inside it', '1em'], ['margin', 'Space round it', '1em 0'],
  ['max-width', 'How wide it may be', '30em'], ['box-shadow', 'A shadow under it', '0 2px 8px rgb(0 0 0 / 20%)'],
  ['font-size', 'The size of its text', '1.2em'], ['font-weight', 'How heavy its text is', '600'], ['text-align', 'Its lines set left, center or right', 'center'],
  ['columns', 'Its text in columns', '2'], ['display', 'How it is laid out: block, flex, grid', 'flex'], ['gap', 'Space between its parts', '1em'],
  ['opacity', 'How see-through it is', '0.6'],
].map(([name, words, example]) => ({ kind: 'css', name, words, example }));

// The properties that take a colour, and the theme's colours (Obsidian's --color-*, which follow light and dark), each with
// the value it has outside Obsidian, as a web page.
const COLOURED = new Set(['color', 'background', 'background-color', 'border-color']);
const THEME_COLOURS = [['Red', '#e93147', '233, 49, 71'], ['Orange', '#ec7500', '236, 117, 0'], ['Yellow', '#e0ac00', '224, 172, 0'], ['Green', '#08b94e', '8, 185, 78'],
  ['Cyan', '#00bfbc', '0, 191, 188'], ['Blue', '#086ddd', '8, 109, 221'], ['Purple', '#7852ee', '120, 82, 238'], ['Pink', '#d53984', '213, 57, 132']];

/** What the text before the cursor on its line asks to be suggested: { kind, query, start } (the offset in the line where the query starts), or null. */
export function suggestionAt(before, forced = false) {
  const style = /<[a-z][^<>]*\sstyle\s*=\s*["']([^"']*)$/i.exec(before);
  const prop = style && /^\s*([a-z-]*)$/i.exec(style[1].split(';').pop());
  if (style) return prop && (prop[1] || forced) ? { kind: 'css', query: prop[1], start: before.length - prop[1].length } : null;
  const attr = /<([a-z][a-z0-9]*)\b((?:\s+[a-z-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s+([a-z-]*)$/i.exec(before);
  if (attr && (attr[3] || forced)) return { kind: 'attr', tag: attr[1].toLowerCase(), query: attr[3], start: before.length - attr[3].length };
  const tag = /(?:^|[^\\\w<])<([a-z][a-z0-9]*)?$/i.exec(before);
  if (tag && (tag[1] || forced)) return { kind: 'tag', query: tag[1] || '', start: before.length - (tag[1] || '').length - 1 };
  return null;
}

/** What may be suggested for `at` (from suggestionAt), those beginning with what is typed first. */
export function suggestionsFor(at) {
  const q = at.query.toLowerCase();
  const all = at.kind === 'tag' ? TAGS : at.kind === 'css' ? STYLE_PROPS : COMMON.concat(OWN[at.tag] || []).map(([name, words, flag]) => ({ kind: 'attr', name, words, flag }));
  const starts = all.filter((s) => s.name.startsWith(q));
  return starts.concat(all.filter((s) => !s.name.startsWith(q) && s.name.includes(q)));
}

/** A suggestion written: { text, select: [from, to] in it }. */
export function writeSuggestion(s) {
  const markup = s.kind === 'tag' ? s.snippet : s.kind === 'css' ? `${s.name}: ⟨${s.example}⟩` : s.flag ? `${s.name}⟦⟧` : `${s.name}="⟦⟧"`;
  return writeHtml(markup);
}

// A line that holds only a list's or a quote's marks.
const MARKS_ONLY = /^\s*(?:(?:[-*+]|\d+[.)]|>)\s*)*(?:\[.\]\s*)?$/;

/**
 * A suggestion written in the editor over `start`–`end` (on one line), what to type over left selected. A block
 * can't open inside a line, a list or a quote: it goes on lines of its own after the line's words, a mark alone
 * taken away.
 */
function putSuggestion(editor, s, start, end) {
  if (s.kind === 'tag' && isBlockHtml(s.snippet)) {
    const line = editor.getLine(start.line);
    const kept = (line.slice(0, start.ch) + line.slice(end.ch)).trimEnd();
    return void putBlock(editor, s.snippet, start.line, start.line, '', MARKS_ONLY.test(kept) ? '' : kept);
  }
  const { text, select } = writeSuggestion(s);
  editor.replaceRange(text, start, end);
  const base = editor.posToOffset(start);
  editor.setSelection(editor.offsetToPos(base + select[0]), editor.offsetToPos(base + select[1]));
}

/** The suggestion list in the editor: open only while what is typed fits a tag, an attribute or a style's property. */
class HtmlSuggest extends EditorSuggest {
  constructor(feature) {
    super(feature.app);
    this.feature = feature;
    this.limit = 50;
  }

  onTrigger(cursor, editor) {
    if (!this.feature.on) return null;
    const at = suggestionAt(editor.getLine(cursor.line).slice(0, cursor.ch));
    if (!at) return null;
    // Not in code: a fence's lines, or words in backticks before the cursor on its line.
    if (codeLines(editor.getRange({ line: 0, ch: 0 }, { line: cursor.line, ch: 0 }).split('\n').concat([''])).has(cursor.line)) return null;
    if ((editor.getLine(cursor.line).slice(0, cursor.ch).match(/`/g) || []).length % 2) return null;
    this.at = at;
    return { start: { line: cursor.line, ch: at.start }, end: cursor, query: at.query };
  }

  getSuggestions() {
    return suggestionsFor(this.at);
  }

  renderSuggestion(s, el) {
    const doc = el.ownerDocument;
    const content = el.appendChild(doc.createElement('div'));
    content.className = 'suggestion-content';
    content.appendChild(doc.createElement('div')).className = 'suggestion-title';
    content.firstChild.textContent = s.kind === 'tag' ? `<${s.name}>` : s.name;
    content.appendChild(doc.createElement('div')).className = 'suggestion-note';
    content.lastChild.textContent = s.words;
  }

  selectSuggestion(s) {
    const { editor, start, end } = this.context;
    putSuggestion(editor, s, start, end);
    // Closed once chosen: left open, a later Enter would choose again.
    this.close();
  }
}

export class HtmlAssist extends Feature {
  register() {
    this.plugin.registerEditorSuggest(new HtmlSuggest(this));
  }

  /**
   * The editor: what may be written at the cursor offered in a chooser: the attributes or style properties where it
   * is in a tag, else the tags; with words selected, the tags, the one chosen written round them (a block round their whole lines).
   */
  async suggestHere(editor) {
    const cursor = editor.getCursor();
    if (editor.somethingSelected()) {
      const tag = await choose(this.app, suggestionsFor({ kind: 'tag', query: '' }), { placeholder: 'Put the selection in a tag…', name: (x) => `<${x.name}>`, note: (x) => x.words });
      if (tag) putHtml(editor, tag.snippet);
      return;
    }
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const at = suggestionAt(before, true) || { kind: 'tag', query: '', start: cursor.ch };
    const names = { tag: 'Add a tag…', attr: `Add to the <${at.tag}>…`, css: 'Add to its style…' };
    const s = await choose(this.app, suggestionsFor(Object.assign({}, at, { query: '' })), { placeholder: names[at.kind], name: (x) => (x.kind === 'tag' ? `<${x.name}>` : x.name), note: (x) => x.words });
    if (s) putSuggestion(editor, s, { line: cursor.line, ch: at.start }, cursor);
  }

  /** The editor: one property of the style of the HTML round the cursor set, named in plain words, its value asked for. */
  async styleHtml(editor) {
    const text = editor.getValue();
    const el = htmlAt(text, editor.posToOffset(editor.getCursor('from')));
    if (!el) return void new Notice('Put the cursor in the HTML to style.');
    const now = new Map(styleOf(text, el).map((d) => [d.prop, d.value]));
    const prop = await choose(this.app, STYLE_PROPS, { placeholder: `Style the <${el.name}>…`, name: (p) => (now.has(p.name) ? `${p.words}: ${now.get(p.name)}` : p.words), note: (p) => `${p.name}, as ${p.example}` });
    if (!prop) return;
    // A colour: the theme's, by name, first; a fill as a light wash of it. Or a value typed.
    let value = null;
    if (COLOURED.has(prop.name)) {
      const fill = /background/.test(prop.name);
      const items = THEME_COLOURS.map(([name, hex, rgb]) => ({ name, value: fill ? `rgba(var(--color-${name.toLowerCase()}-rgb, ${rgb}), 0.15)` : `var(--color-${name.toLowerCase()}, ${hex})` }))
        .concat([{ name: 'Grey', value: fill ? 'rgb(128 128 128 / 15%)' : 'rgb(128 128 128)' }, { name: 'A value of your own…', value: null }]);
      const pick = await choose(this.app, items, { placeholder: `${prop.words}: the theme’s colours`, name: (c) => c.name, note: (c) => c.value || 'Typed as CSS writes it' });
      if (!pick) return;
      value = pick.value;
    }
    if (value === null) value = await ask(this.app, { title: prop.words, text: `${prop.name}, as ${prop.example}. Nothing takes it off.`, label: 'Value', value: now.get(prop.name) || prop.example, action: 'Set', optional: true });
    if (value === null) return;
    const change = styleChange(text, el, prop.name, value);
    if (!change) return;
    editor.replaceRange(change.insert, editor.offsetToPos(change.from), editor.offsetToPos(change.to));
  }

  /** A note's HTML checked: what is wrong, each in words with its line; one chosen is gone to, and fixed where the fix is sure. */
  async checkHtml(editor) {
    const text = editor.getValue();
    const problems = htmlProblems(text);
    if (!problems.length) return void new Notice('The HTML in this note is sound.');
    const line = (p) => `Line ${editor.offsetToPos(p.at).line + 1}${p.fix ? `: choose to ${p.fix.says}` : ''}`;
    const pick = await choose(this.app, problems, { placeholder: `${problems.length === 1 ? 'One thing' : `${problems.length} things`} to fix in this note’s HTML: choose one to go to it`, name: (p) => p.words, note: line });
    if (!pick) return;
    if (pick.fix) {
      // One change of the editor's: one undo takes it back.
      const pos = (i) => editor.offsetToPos(i);
      editor.transaction({ changes: pick.fix.changes.map((c) => ({ from: pos(c.from), to: pos(c.to), text: c.insert })) });
    }
    editor.setCursor(editor.offsetToPos(pick.at));
  }

  /** The editor: the abbreviation before the cursor (or the one selected) written out as HTML, the cursor in its first empty place. */
  expand(editor) {
    const cursor = editor.getCursor();
    let from = editor.getCursor('from');
    let src = editor.getSelection();
    if (!src) {
      const before = editor.getLine(cursor.line).slice(0, cursor.ch);
      const start = abbreviationStart(before);
      if (start < 0) return void new Notice('Write an abbreviation before the cursor first, as ul>li*3.');
      from = { line: cursor.line, ch: start };
      src = before.slice(start);
    }
    const out = expandAbbreviation(src);
    if (!out) return void new Notice(`“${src}” is no abbreviation: write one as ul>li*3 or table>tr*2>td*3.`);
    const to = editor.somethingSelected() ? editor.getCursor('to') : cursor;
    editor.replaceRange(out.text, from, to);
    editor.setCursor(editor.offsetToPos(editor.posToOffset(from) + out.at));
  }

  /** The editor: the HTML selected written as Markdown, by Obsidian's own reader. */
  toMarkdown(editor) {
    const html = editor.getSelection();
    if (!/<[a-z][^>]*>/i.test(html)) return void new Notice('Select the HTML to turn into Markdown: the selection holds none.');
    editor.replaceSelection(htmlToMarkdown(html).trim());
  }

  actions() {
    const inHtml = (ctx) => !!htmlAt(ctx.editor.getValue(), ctx.editor.posToOffset(ctx.editor.getCursor('from')));
    return [
      { id: 'suggest-html', name: 'Suggest HTML at the cursor, or round the selection', on: 'editor', menu: false, run: (ctx) => this.suggestHere(ctx.editor) },
      { id: 'style-html', rank: 5, icon: 'palette', name: 'Style the HTML round the cursor…', on: 'editor', group: 'HTML', menu: 'Style the HTML…', when: inHtml, run: (ctx) => this.styleHtml(ctx.editor) },
      { id: 'check-html', rank: 10, icon: 'check-check', name: 'Check the HTML in this note', on: 'editor', group: 'HTML', menu: 'Check the HTML', run: (ctx) => this.checkHtml(ctx.editor) },
      { id: 'expand-html-abbreviation', name: 'Write out the HTML abbreviation before the cursor', on: 'editor', menu: false, run: (ctx) => this.expand(ctx.editor) },
      { id: 'html-to-markdown', rank: 8, icon: 'file-text', name: 'Turn the selected HTML into Markdown', on: 'editor', group: 'HTML', menu: 'Turn into Markdown', when: (ctx) => ctx.editor.somethingSelected(), run: (ctx) => this.toMarkdown(ctx.editor) },
    ];
  }
}
