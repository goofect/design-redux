/* ------------------------------------------------------------------ */
/* Lists written as text: what Markdown takes for code under them      */
/*                                                                     */
/* A line indented past its list after a blank line is code to         */
/* Markdown. Under a list, and above all under an outline written as   */
/* text (2.1., i.), that is the note's own words and items, indented   */
/* to sit under them: they are drawn as the text they are, each run of */
/* lines rendered as Markdown at its indent. In the editor each stays  */
/* a line of its own, laid out as a line of Obsidian's lists, its      */
/* words drawn as text but where the cursor is, as live preview shows  */
/* the rest of a note.                                                 */
/* The note's text is left as written. Fenced code, and indented code  */
/* after words at the margin, stay code.                               */
/* ------------------------------------------------------------------ */

import { Component, Keymap, MarkdownRenderChild, MarkdownRenderer } from 'obsidian';
import { syntaxTree } from '@codemirror/language';
import { RangeSetBuilder, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import { indentDepth, indentOf } from '../core/text.js';
import { layLine } from './lists-editor.js';
import { numberHead } from './outline-layout.js';

// A list item of any kind: a dash, a number, an outline number, a letter or numeral.
const LISTISH = /^[ \t\u00a0]*(?:[-*+]|\d+(?:\.\d+)*[.)]?|[a-z]+[.)])[ \t]/i;

/** Lines in runs split at blank lines. */
function groupsOf(lines) {
  const groups = [];
  let open = null;
  lines.forEach((line) => {
    if (!line.trim()) return void (open = null);
    if (!open) groups.push((open = []));
    open.push(line);
  });
  return groups;
}

/**
 * Renders lines of a note as its text into `root`: each run of lines
 * Markdown on its own, its first line's indent taken off and given back
 * as an indent (--dr-indent levels), so no line is code. `levelOf(group,
 * i)` gives a run's level; by default its indent from the margin.
 */
export function renderAsText(app, root, lines, sourcePath, component, levelOf = (group) => Math.round(indentDepth(group[0]) / 4)) {
  const doc = root.ownerDocument;
  groupsOf(lines).forEach((group, i) => {
    const part = root.appendChild(doc.createElement('div'));
    part.className = 'dr-as-text';
    part.style.setProperty('--dr-indent', String(Math.max(0, levelOf(group, i))));
    // Lines after the first carry on its paragraph, whatever their indent: Markdown never makes them code.
    MarkdownRenderer.render(app, [group[0].replace(/^[ \t\u00a0]+/, '')].concat(group.slice(1)).join('\n'), part, sourcePath, component);
  });
}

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

/**
 * What follows the indent of a line Markdown takes for code, drawn as the note's text in its place in the line: an
 * item's marker (`head`) as the marker of a line of Obsidian's lists, and the words rendered as Markdown (Obsidian's
 * own renderer), a link opening what it links to. The line itself stays the editor's, as every line of Obsidian's own
 * lists is: a block in its place would be painted on a pixel grid of its own (Obsidian contains the paint of every
 * block in the editor), and its guides would stand a pixel off the lines' at a fractional size.
 */
class Words extends WidgetType {
  constructor(app, head, text, path) {
    super();
    this.app = app;
    this.head = head;
    this.text = text;
    this.path = path;
  }

  eq(other) {
    return other.head === this.head && other.text === this.text && other.path === this.path;
  }

  toDOM(view) {
    const doc = view.dom.ownerDocument;
    const span = doc.createElement('span');
    span.className = 'dr-as-text-words';
    if (this.head) {
      const marker = span.appendChild(doc.createElement('span'));
      marker.className = 'dr-list-prefix cm-formatting-list cm-formatting-list-ol';
      marker.textContent = this.head;
    }
    // Obsidian's class for rendered Markdown, so the words are drawn as its own are.
    const words = span.appendChild(doc.createElement('span'));
    words.className = 'markdown-rendered';
    span.drComponent = new Component();
    span.drComponent.load();
    if (this.text.trim()) MarkdownRenderer.render(this.app, this.text, words, this.path, span.drComponent).then(() => view.requestMeasure());
    span.addEventListener('mousedown', (e) => {
      const link = e.target.closest && e.target.closest('a.internal-link');
      if (!link) return;
      e.preventDefault();
      this.app.workspace.openLinkText(link.getAttribute('data-href') || link.textContent, this.path, Keymap.isModEvent(e));
    });
    return span;
  }

  destroy(dom) {
    if (dom.drComponent) dom.drComponent.unload();
  }

  // A press on a link is the link's; anywhere else the editor puts the cursor there, and the line shows as typed.
  ignoreEvent(event) {
    return !!(event.target && event.target.closest && event.target.closest('a'));
  }
}

/**
 * The editor's part, a state field: `pathOf(state)` the note's path,
 * `live(state)` whether live preview is on (source mode shows the text as
 * it is).
 */
export function codeAsTextField(app, pathOf, live, widthOf) {
  const build = (state, runs) => {
    const out = new RangeSetBuilder();
    const doc = state.doc;
    const isLive = live(state);
    const width = widthOf();
    const tab = state.tabSize || 4;
    const lineOf = (i) => (i >= 0 && i < doc.lines ? doc.line(i + 1).text : '');
    runs.forEach(({ from, to }) => {
      // Every line a line of the editor's, laid out as every line of the list is (lists-editor.js), not at its tab stops
      // as code. In live preview its words are drawn as the note's text but on the line the cursor is on, as live preview
      // shows the rest of a note; in source mode every line as typed.
      for (let n = from; n <= to; n++) {
        const line = doc.line(n);
        if (!line.text.trim()) continue;
        const head = numberHead(lineOf, n - 1);
        const after = line.from + indentOf(line.text).length;
        const words = doc.sliceString(after + head.length, line.to);
        const typing = state.selection.ranges.some((r) => r.from <= line.to && r.to >= line.from);
        const drawn = isLive && !typing && !BLOCKISH.test(words);
        layLine(out, line, head, width, tab, { code: true, drawn, extra: 'dr-as-text-raw' });
        if (drawn) out.add(after, line.to, Decoration.replace({ widget: new Words(app, head, words, pathOf(state)) }));
      }
    });
    return { runs, live: isLive, deco: out.finish() };
  };
  return StateField.define({
    create: (state) => build(state, codeRuns(state)),
    update: (value, tr) => {
      const reparsed = tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState);
      if (!reparsed && !tr.selection && live(tr.state) === value.live) return value;
      return build(tr.state, reparsed ? codeRuns(tr.state) : value.runs);
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
  });
}

/**
 * Reading view: a code block Obsidian rendered in a list item, indented
 * there (not fenced), rendered as the note's text in its place.
 */
export function codeAsTextReading(app, root, ctx) {
  const info = ctx && typeof ctx.getSectionInfo === 'function' ? ctx.getSectionInfo(root) : null;
  if (!info) return;
  const source = info.text.split('\n').slice(info.lineStart, info.lineEnd + 1);
  root.querySelectorAll('li > pre').forEach((pre) => {
    const code = pre.querySelector('code');
    if (!code || /language-/.test(code.className)) return;
    const lines = code.textContent.replace(/\n$/, '').split('\n');
    const first = lines.find((l) => l.trim());
    const at = first ? source.findIndex((l) => l.trim() === first.trim()) : -1;
    if (at < 0) return;
    for (let i = at - 1; i >= 0; i--) {
      if (!source[i].trim()) continue;
      if (/^[ \t\u00a0]*(```|~~~)/.test(source[i])) return;
      break;
    }
    // Each run at its indent in the note, counted from the item the block is in: the code's own lines lose that indent.
    const within = [];
    for (let li = pre.parentElement; li && root.contains(li); li = li.parentElement) if (li.tagName === 'LI') within.push(li);
    let from = at;
    const levelOf = (group) => {
      const n = source.findIndex((l, i) => i >= from && l.trim() === group[0].trim());
      if (n < 0) return 0;
      from = n + 1;
      return Math.round(indentDepth(source[n]) / 4) - (within.length - 1);
    };
    const div = root.ownerDocument.createElement('div');
    div.className = 'dr-as-text-block';
    const child = new MarkdownRenderChild(div);
    ctx.addChild(child);
    renderAsText(app, div, lines, ctx.sourcePath, child, levelOf);
    pre.replaceWith(div);
  });
}
