/* ------------------------------------------------------------------ */
/* Lists written as text: what Markdown takes for code under them      */
/*                                                                     */
/* A line indented past its list after a blank line is code to         */
/* Markdown. Under a list, and above all under an outline written as   */
/* text (2.1., i.), that is the note's own words and items, indented   */
/* to sit under them. In the editor each such line stays a line of its */
/* own, laid out as a line of Obsidian's lists, its words drawn as     */
/* live preview draws any line's. (Reading view renders such a list as */
/* Obsidian's own, own-lists.js.) The note's text is left as written.  */
/* Fenced code, and indented code after words at the margin, stay code.*/
/* ------------------------------------------------------------------ */

import { Component, Keymap, MarkdownRenderer } from 'obsidian';
import { syntaxTree } from '@codemirror/language';
import { StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { indentOf } from '../core/text.js';
import { layLine } from './lists-editor.js';
import { EMPHASIS, inlineParts } from './inline-text.js';
import { numberHead } from './outline-layout.js';

// A list item of any kind: a dash, a number, an outline number, a letter or numeral.
const LISTISH = /^[ \t\u00a0]*(?:[-*+]|\d+(?:\.\d+)*[.)]?|[a-z]+[.)])[ \t]/i;

/** Whether the block above a line, past blank lines, is a list: an item, or a line indented under one. */
function underList(lineAt, n) {
  for (let i = n - 1; i >= 0; i--) {
    const text = lineAt(i);
    if (!text.trim()) continue;
    return /^[ \t\u00a0]/.test(text) || LISTISH.test(text);
  }
  return false;
}

/** The runs of lines Markdown takes for indented code under a list: [{ from, to }] line numbers, from 1. */
export function codeRuns(state) {
  const doc = state.doc;
  const code = new Set();
  // Tokens a segment at a time (1.15.0 adds segments to names), never the whole name.
  syntaxTree(state).iterate({ enter: (node) => void (node.name.split('_').includes('hmd-indented-code') && code.add(doc.lineAt(node.from).number)) });
  const runs = [];
  Array.from(code).sort((a, b) => a - b).forEach((n) => {
    const last = runs[runs.length - 1];
    let joined = !!last;
    for (let i = last ? last.to + 1 : n; joined && i < n; i++) joined = !doc.line(i).text.trim();
    if (joined) last.to = n;
    else runs.push({ from: n, to: n });
  });
  return runs.filter((r) => underList((i) => doc.line(i + 1).text, r.from - 1));
}

// Words that open a block of their own (a list, a quote, a heading, a table, a fence) stay as typed: drawn in the line, they would not be a line.
const BLOCKISH = /^(?:[-*+](?:[ \t]|$)|>|#{1,6}(?:[ \t]|$)|\||`{3}|~{3})/;
const HIDE = Decoration.replace({});
// Each of these lines' words, out of Obsidian's code: a span round them, outside Obsidian's code span, that gives back the
// code's padding and takes off its look (dr-code-text).
const WORDS = Decoration.mark({ class: 'dr-code-text' });

/** An element Obsidian draws as a widget where the cursor is not (an embed, maths): drawn by Obsidian's renderer. */
class Rendered extends WidgetType {
  constructor(app, source, path) {
    super();
    this.app = app;
    this.source = source;
    this.path = path;
  }

  eq(other) {
    return other.source === this.source && other.path === this.path;
  }

  toDOM(view) {
    const span = view.dom.ownerDocument.createElement('span');
    span.className = 'dr-as-text-words markdown-rendered';
    span.drComponent = new Component();
    span.drComponent.load();
    MarkdownRenderer.render(this.app, this.source, span, this.path, span.drComponent).then(() => view.requestMeasure());
    return span;
  }

  destroy(dom) {
    if (dom.drComponent) dom.drComponent.unload();
  }
}

/**
 * A link whose marks are hidden, the cursor not in it, drawn as live preview draws one: an internal link
 * `cm-hmd-internal-link > is-unresolved > cm-underline`, a link out `cm-link > cm-underline` and its address's mark
 * (its icon drawn by Obsidian's styles), each with the classes of what it is in (`cls`). Pressed, it opens.
 */
class Link extends WidgetType {
  constructor(app, { words, href, internal, unresolved, alias, cls, path }) {
    super();
    this.app = app;
    this.spec = { words, href, internal, unresolved, alias, cls, path };
    this.key = JSON.stringify(this.spec);
  }

  eq(other) {
    return other.key === this.key;
  }

  toDOM(view) {
    const { words, href, internal, unresolved, alias, cls, path } = this.spec;
    const doc = view.dom.ownerDocument;
    const root = doc.createElement('span');
    const outer = root.appendChild(doc.createElement('span'));
    outer.className = cls.concat(internal ? ['cm-hmd-internal-link'].concat(alias ? ['cm-link-alias'] : []) : ['cm-link']).join(' ');
    const holder = internal && unresolved ? outer.appendChild(doc.createElement('span')) : outer;
    if (holder !== outer) holder.className = 'is-unresolved';
    const underline = holder.appendChild(doc.createElement('span'));
    underline.className = 'cm-underline';
    underline.tabIndex = -1;
    underline.textContent = words;
    if (!internal) root.appendChild(doc.createElement('span')).className = cls.concat(['cm-formatting', 'cm-formatting-link-string', 'cm-string', 'cm-url', 'external-link']).join(' ');
    root.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (internal) this.app.workspace.openLinkText(href, path, Keymap.isModEvent(e));
      else window.open(href);
    });
    return root;
  }

  ignoreEvent(event) {
    return event.type === 'mousedown';
  }
}

const END = { strongem: 'cm-formatting-strong-end cm-formatting-em-end', strong: 'cm-formatting-strong-end', em: 'cm-formatting-em-end', strike: 'cm-formatting-strikethrough-end', highlight: 'cm-formatting-highlight-end' };

/**
 * The words of a line Markdown takes for code (`text`, at `base` in the document), drawn as live preview draws the words
 * of any other line: each token in a span of Obsidian's own classes, an element's marks hidden but where it is `shown`
 * (the cursor touches it in a focused editor, or in source mode always), a link opening what it links to.
 */
function paintWords(app, text, base, path, shown, add) {
  const mark = (from, to, cls, attributes) => from < to && add(base + from, base + to, Decoration.mark(attributes ? { class: cls.join(' '), attributes } : { class: cls.join(' ') }));
  const hide = (from, to) => from < to && add(base + from, base + to, HIDE);
  const range = (from, to, parts, cls) => {
    let at = from;
    parts.forEach((part) => {
      if (cls.length) mark(at, part.from, cls);
      paint(part, cls);
      at = part.to;
    });
    if (cls.length) mark(at, to, cls);
  };
  const paint = (part, cls) => {
    const show = shown(base + part.from, base + part.to);
    const src = text.slice(part.from, part.to);
    if (EMPHASIS[part.kind]) {
      const words = cls.concat(EMPHASIS[part.kind].words.split(' '));
      const format = words.concat(EMPHASIS[part.kind].format.split(' '));
      if (show) mark(...part.open, format);
      else hide(...part.open);
      range(...part.inner, part.parts, words);
      if (show) mark(...part.close, format.concat(END[part.kind].split(' ')));
      else hide(...part.close);
    } else if (part.kind === 'code') {
      const code = cls.concat(['cm-inline-code', 'dr-code']);
      const format = code.concat(['cm-formatting', 'cm-formatting-code']);
      if (show) mark(...part.open, format);
      else hide(...part.open);
      mark(...part.inner, code);
      if (show) mark(...part.close, format.concat(['cm-formatting-code-end']));
      else hide(...part.close);
    } else if (part.kind === 'wikilink') {
      const target = text.slice(...part.target);
      const linkpath = target.split('#')[0].split('^')[0].trim();
      const unresolved = !!linkpath && !app.metadataCache.getFirstLinkpathDest(linkpath, path);
      // Shown, each token one span, as Obsidian's are: an unresolved link's class with them (it outweighs the link's colour, as
      // it does inside it).
      const link = (from, to, extra) => mark(from, to, cls.concat(['cm-hmd-internal-link'], extra, unresolved ? ['is-unresolved'] : []));
      if (show) {
        mark(...part.open, cls.concat(['cm-formatting-link', 'cm-formatting-link-start']));
        link(...part.target, []);
        if (part.alias) {
          link(part.target[1], part.alias[0], ['cm-link-alias-pipe']);
          link(...part.alias, ['cm-link-alias']);
        }
        mark(...part.close, cls.concat(['cm-formatting-link', 'cm-formatting-link-end']));
      } else {
        const words = text.slice(...(part.alias || part.target));
        add(base + part.from, base + part.to, Decoration.replace({ widget: new Link(app, { words, href: target, internal: true, unresolved, alias: !!part.alias, cls, path }) }));
      }
    } else if (part.kind === 'link') {
      const url = text.slice(...part.url);
      if (show) {
        const bracket = cls.concat(['cm-formatting', 'cm-formatting-link', 'cm-link']);
        const string = cls.concat(['cm-formatting', 'cm-formatting-link-string', 'cm-string', 'cm-url']);
        mark(...part.open, bracket);
        range(...part.label, part.parts, cls.concat(['cm-link']));
        mark(part.label[1], part.label[1] + 1, bracket);
        mark(part.label[1] + 1, part.url[0], string);
        mark(...part.url, cls.concat(['cm-string', 'cm-url']));
        mark(part.url[1], part.to, string);
      } else {
        const words = text.slice(...part.label).replace(/[*_~=`]/g, '');
        add(base + part.from, base + part.to, Decoration.replace({ widget: new Link(app, { words, href: url, internal: false, unresolved: false, alias: false, cls, path }) }));
      }
    } else if (part.kind === 'embed' || part.kind === 'math') {
      if (!show) return void add(base + part.from, base + part.to, Decoration.replace({ widget: new Rendered(app, src, path) }));
      const math = part.kind === 'math';
      mark(...part.open, cls.concat(math ? ['cm-formatting', 'cm-formatting-math', 'cm-formatting-math-begin', 'cm-math'] : ['cm-formatting', 'cm-formatting-embed', 'cm-formatting-link', 'cm-formatting-link-start']));
      mark(...part.inner, cls.concat(math ? ['cm-math'] : ['cm-hmd-embed', 'cm-hmd-internal-link']));
      mark(...part.close, cls.concat(math ? ['cm-formatting', 'cm-formatting-math', 'cm-formatting-math-end', 'cm-math'] : ['cm-formatting-link', 'cm-formatting-link-end']));
    } else if (part.kind === 'footref') {
      const ref = cls.concat(['cm-footref', 'cm-hmd-barelink']);
      mark(...part.open, ref.concat(['cm-formatting', 'cm-formatting-link', 'cm-formatting-link-start']));
      mark(...part.inner, ref);
      mark(...part.close, ref.concat(['cm-formatting', 'cm-formatting-link', 'cm-formatting-link-end']));
    } else if (part.kind === 'tag') {
      const tag = cls.concat(['cm-hashtag', 'cm-meta', `cm-tag-${part.name}`]);
      mark(...part.open, tag.concat(['cm-formatting', 'cm-formatting-hashtag', 'cm-hashtag-begin']));
      mark(...part.inner, tag.concat(['cm-hashtag-end']));
    }
  };
  range(0, text.length, inlineParts(text), []);
}

// The runs of lines Markdown takes for code under a list, kept as the document and its parse change.
const runsField = StateField.define({
  create: (state) => codeRuns(state),
  update: (runs, tr) => (tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState) ? codeRuns(tr.state) : runs),
});

/** Each non-blank line of those runs that the editor shows: [line, the line's number]. */
function runLines(view) {
  const doc = view.state.doc;
  const out = [];
  view.state.field(runsField).forEach(({ from, to }) => {
    for (let n = from; n <= to; n++) {
      const line = doc.line(n);
      if (line.text.trim() && view.visibleRanges.some((r) => r.from <= line.to && r.to >= line.from)) out.push([line, n]);
    }
  });
  return out;
}

/**
 * The editor's part: every line Markdown takes for code under a list stays a line of the editor's, laid out as every line
 * of the list is (lists-editor.js), its words drawn as live preview draws the words of any other line (paintWords), its
 * indent and guides Obsidian's own. `pathOf(state)` the note's path, `live(state)` whether live preview is on.
 */
export function codeAsText(app, pathOf, live, widthOf) {
  const changed = (u) => u.docChanged || u.viewportChanged || syntaxTree(u.state) !== syntaxTree(u.startState) || live(u.state) !== live(u.startState);
  const words = ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = this.build(view);
      }

      update(u) {
        if (changed(u)) this.decorations = this.build(u.view);
      }

      build(view) {
        const ranges = [];
        runLines(view).forEach(([line]) => {
          const after = line.from + indentOf(line.text).length;
          if (after < line.to) ranges.push(WORDS.range(after, line.to));
        });
        return Decoration.set(ranges, true);
      }
    },
    // Drawn round every other decoration, so round Obsidian's code span, whose look it takes off.
    { provide: (plugin) => EditorView.outerDecorations.of((view) => (view.plugin(plugin) ? view.plugin(plugin).decorations : Decoration.none)) }
  );
  const lines = ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = this.build(view);
      }

      update(u) {
        if (changed(u) || u.selectionSet || u.focusChanged) this.decorations = this.build(u.view);
      }

      build(view) {
        const state = view.state;
        const isLive = live(state);
        const width = widthOf();
        const tab = state.tabSize || 4;
        const doc = state.doc;
        const lineOf = (i) => (i >= 0 && i < doc.lines ? doc.line(i + 1).text : '');
        const path = pathOf(state);
        // As live preview shows any line's words: an element's marks only where the cursor touches it, in the editor in focus.
        const shown = (from, to) => !isLive || (view.hasFocus && state.selection.ranges.some((r) => r.from <= to && r.to >= from));
        const ranges = [];
        const add = (from, to, deco) => ranges.push(deco.range(from, to));
        runLines(view).forEach(([line, n]) => {
          const head = numberHead(lineOf, n - 1);
          layLine({ add }, line, head, width, tab, { extra: 'dr-as-text-raw' });
          const start = line.from + indentOf(line.text).length + head.length;
          const text = doc.sliceString(start, line.to);
          if (!BLOCKISH.test(text)) paintWords(app, text, start, path, shown, add);
        });
        return Decoration.set(ranges, true);
      }
    },
    { decorations: (v) => v.decorations }
  );
  return [runsField, words, lines];
}
