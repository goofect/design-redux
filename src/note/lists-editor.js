/* ------------------------------------------------------------------ */
/* Lettered, roman and outline lists: in the editor                    */
/*                                                                     */
/* An item's line is drawn as Obsidian draws a line of its own         */
/* numbered lists: its list-line classes (spacing, a tab a level wide, */
/* the fold arrow's place) and its marker's (grey, the live preview's  */
/* inset); its indent, and every line that is no item, are left to    */
/* Obsidian. A long item wraps under its words: Obsidian already hangs */
/* an indented line by its indent, each level a span --list-indent     */
/* wide, with a style on the line; the item's style comes after it and */
/* adds the inset and the marker, held in a span as wide as the hang   */
/* reckons (its figures as the font has them, as measured), so the     */
/* words start just where the wrap does. Code, maths and frontmatter   */
/* are left be. And a note's numbering (numbering.js): the numbered    */
/* items of Obsidian's own lists drawn with their labels in live       */
/* preview, the number Obsidian keeps showing where the cursor is.     */
/* ------------------------------------------------------------------ */

import { syntaxTree } from '@codemirror/language';
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view';
import { depth, guidesThrough, indentOf, indentParts } from '../core/text.js';
import { labelOf, ORDERED, pathAt } from './numbering.js';
import { hangCss, levelOf, typedHead } from './outline-layout.js';

// The marker as Obsidian marks a number of its own lists: grey, set in by the live preview's inset.
const PREFIX = Decoration.mark({ class: 'dr-list-prefix cm-formatting-list cm-formatting-list-ol' });

/**
 * Whether a line's text is in code, maths, a comment or frontmatter, by
 * the names of Obsidian's syntax nodes, read where the text starts: a line
 * indented into a code block (hmd-indented-code) has no node over its indent.
 */
// Obsidian's tokens for code, maths, comments and frontmatter. A node's name is its tokens joined by "_", and since 1.15.0 a
// closing token gains a "formatting-…-end" segment, so a name is read a segment at a time, never matched whole.
const SKIPPED = new Set(['hmd-codeblock', 'hmd-indented-code', 'inline-code', 'formatting-code', 'hmd-frontmatter', 'math', 'formatting-math', 'comment', 'formatting-comment']);

function ignored(state, line, indent) {
  for (const pos of [line.from, line.from + indent]) {
    for (let node = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
      if (node.name.split('_').some((segment) => SKIPPED.has(segment))) return true;
    }
  }
  return false;
}

/**
 * Makes `span` an indent (indentParts) as Obsidian draws a line of its lists: a cm-indent a level, so
 * Obsidian's own styles give it its width and its guides (as its setting has them), then the spaces left over.
 */
function listIndent(span, { levels, rest }) {
  const doc = span.ownerDocument;
  span.className = `dr-list-indent cm-hmd-list-indent cm-hmd-list-indent-${levels}`;
  for (let i = 0; i < levels; i++) span.appendChild(doc.createElement('span')).className = 'cm-indent';
  if (rest) span.appendChild(doc.createTextNode(' '.repeat(rest)));
  return span;
}

/**
 * An indent where Obsidian draws none, on a line it takes for code: Obsidian's own, as listIndent draws
 * it. Where the code's text follows (`back`), Obsidian pads it .3em at its start, which the indent gives
 * back (dr-code-indent).
 */
class ListIndent extends WidgetType {
  constructor(parts, back) {
    super();
    this.parts = parts;
    this.back = back;
  }

  eq(other) {
    return other.parts.levels === this.parts.levels && other.parts.rest === this.parts.rest && other.back === this.back;
  }

  toDOM(view) {
    const span = listIndent(view.dom.ownerDocument.createElement('span'), this.parts);
    if (this.back) span.classList.add('dr-code-indent');
    return span;
  }

  ignoreEvent() {
    return false;
  }
}

/**
 * The guides that run on through a blank line (guidesThrough), past those Obsidian draws on its own
 * indent: Obsidian's cm-indent a level, out of the line's flow (the caret, its height and typing are
 * the line's own), a level's room kept empty for each guide Obsidian draws there itself.
 */
class GuidesThrough extends WidgetType {
  constructor(have, want) {
    super();
    this.have = have;
    this.want = want;
  }

  eq(other) {
    return other.have === this.have && other.want === this.want;
  }

  toDOM(view) {
    const doc = view.dom.ownerDocument;
    const span = doc.createElement('span');
    span.className = 'dr-blank-guides';
    span.setAttribute('aria-hidden', 'true');
    for (let k = 0; k < this.want; k++) {
      const level = span.appendChild(doc.createElement('span'));
      level.className = k < this.have ? 'dr-guide-room' : 'cm-indent';
      level.dataset.drLevel = String(k);
    }
    return span;
  }

  ignoreEvent() {
    return true;
  }
}

/**
 * Obsidian brightens the guide of the branch the cursor is in (cm-active-indent) on the lines it draws;
 * each guide the plugin draws (on a blank line, on a line drawn as text) takes it from the guide of
 * its level on the lines of Obsidian's nearest it, above and below, that reach that level.
 */
function matchActive(dom) {
  const rows = Array.from(dom.children);
  const ours = (s) => !!s.closest('.dr-list-indent, .dr-blank-guides');
  const own = rows.map((r) => Array.from(r.querySelectorAll('.cm-indent')).filter((s) => !ours(s)));
  const drawn = rows.map((r) => Array.from(r.querySelectorAll('.dr-list-indent > .cm-indent, .dr-blank-guides > .cm-indent')));
  const changes = [];
  rows.forEach((row, i) => drawn[i].forEach((span) => {
    const k = span.dataset.drLevel != null ? Number(span.dataset.drLevel) : Array.from(span.parentElement.children).indexOf(span);
    const sides = [-1, 1].map((step) => {
      for (let j = i + step; j >= 0 && j < rows.length; j += step) if (own[j].length || (rows[j].textContent.trim() && !drawn[j].length)) return own[j];
      return [];
    }).filter((levels) => levels.length > k);
    const active = sides.length > 0 && sides.every((levels) => levels[k].classList.contains('cm-active-indent'));
    if (active !== span.classList.contains('cm-active-indent')) changes.push([span, active]);
  }));
  return changes;
}

/**
 * Draws one line of a list written as text as Obsidian draws its own (outline-layout.js): an item
 * (`head`, its marker as typed) with Obsidian's list-line classes for its level and its marker's
 * class, hung by its indent, the inset and the marker; a line of words hung by its indent. On a line
 * Obsidian takes for code (`code`), its indent drawn as Obsidian's; on any other, the indent is
 * Obsidian's own. `drawn`: what follows the indent is drawn by the caller (its marker too), so no code
 * follows it. `extra`: a class more.
 */
export function layLine(out, line, head, width, tab, { code = false, drawn = false, extra = '' } = {}) {
  const ws = indentOf(line.text);
  const parts = indentParts(line.text, tab);
  const mark = head ? width(head) : null;
  const hang = hangCss(parts, mark, width, tab);
  const cls = [head ? `dr-marked-item HyperMD-list-line HyperMD-list-line-${levelOf(parts)}` : '', extra].filter(Boolean).join(' ');
  // An item has a list line's spacing above and below, as each of Obsidian's does, though Obsidian takes a line of code for
  // a list's bulletless continuation and leaves it none above.
  const spacing = head ? '; padding-block: var(--list-spacing)' : '';
  out.add(line.from, line.from, Decoration.line({ class: cls, attributes: { style: `--dr-mark: ${mark || 0}px; padding-inline-start: ${hang}; text-indent: calc(-1 * ${hang})${spacing}` } }));
  if (code && ws.length) out.add(line.from, line.from + ws.length, Decoration.replace({ widget: new ListIndent(parts, !drawn) }));
  if (head && !drawn) out.add(line.from + ws.length, line.from + ws.length + head.length, PREFIX);
}

/**
 * The items between `from` and `to` of lists written as text, each drawn as
 * a line of Obsidian's own numbered lists at its level, and the guides that
 * run on through a list's blank lines. Every other line is left to Obsidian.
 * `width(text)` measures in the editor's font; `tab` is how many spaces a
 * tab is.
 */
export function itemLines(state, from, to, width, tab = 4) {
  const out = new RangeSetBuilder();
  const doc = state.doc;
  const lineOf = (i) => (i >= 0 && i < doc.lines ? doc.line(i + 1).text : '');
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    const line = doc.line(n);
    if (!line.text.trim()) {
      const { have, want } = guidesThrough(lineOf, n - 1, doc.lines, tab);
      if (want > have) out.add(line.to, line.to, Decoration.widget({ widget: new GuidesThrough(have, want), side: 1 }));
      continue;
    }
    if (ignored(state, line, indentOf(line.text).length)) continue;
    const head = typedHead(lineOf, n - 1);
    if (head) layLine(out, line, head, width, tab);
  }
  return out.finish();
}

/** The editor extension: item lines hung in what is on screen, redrawn when the text or the view moves. */
export function listLines(measure) {
  return ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.draw(view);
      }

      update(u) {
        if (u.docChanged || u.viewportChanged || u.geometryChanged) this.draw(u.view);
        else if (u.selectionSet || u.focusChanged) this.matchActive(u.view);
      }

      draw(view) {
        this.decorations = itemLines(view.state, view.viewport.from, view.viewport.to, measure(view), view.state.tabSize || 4);
        this.matchActive(view);
      }

      // Read once the editor has drawn, Obsidian's highlight included; written to the plugin's own guides only.
      matchActive(view) {
        view.requestMeasure({ key: this, read: () => matchActive(view.contentDOM), write: (changes) => changes.forEach(([span, on]) => span.classList.toggle('cm-active-indent', on)) });
      }
    },
    { decorations: (v) => v.decorations }
  );
}

/** A numbered item's label, drawn in the place of the number Obsidian keeps. */
class Label extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }

  eq(other) {
    return other.text === this.text;
  }

  toDOM(view) {
    const span = view.dom.ownerDocument.createElement('span');
    // Obsidian's own marker classes: its grey and its inset, as on the number it stands for.
    span.className = 'dr-number cm-formatting cm-formatting-list cm-formatting-list-ol';
    span.textContent = this.text;
    return span;
  }
}

/**
 * The numbered items of Obsidian's lists between `from` and `to`, each
 * drawn with its label in the place of its marker (the number, its stop
 * and the space after), unless the selection is in the marker, when it
 * shows as typed, as live preview shows other marks. Where the label is
 * wider than the number, the line hangs by it, after Obsidian's own hang.
 */
export function numberedLines(state, from, to, numbering, width, tab = 4) {
  const out = new RangeSetBuilder();
  const doc = state.doc;
  const getLine = (i) => doc.line(i + 1).text;
  const reveal = (a, b) => state.selection.ranges.some((r) => r.from <= b && r.to >= a);
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    const line = doc.line(n);
    const m = ORDERED.exec(line.text);
    if (!m || ignored(state, line, m[1].length)) continue;
    const label = labelOf(numbering, pathAt(getLine, n - 1), m[3]);
    const typed = `${m[2]}${m[3]}`;
    if (label === typed) continue;
    const space = indentOf(line.text.slice(m[0].length));
    const start = line.from + m[1].length;
    const end = start + typed.length + space.length;
    const shown = reveal(start, end) ? typed : label;
    const hang = `calc(${Math.ceil(depth(m[1]) / tab)} * var(--list-indent, ${width(' '.repeat(tab))}px) + var(--dr-inset) + ${width(`${shown} `)}px)`;
    out.add(line.from, line.from, Decoration.line({ class: 'dr-numbered-line', attributes: { style: `padding-inline-start: ${hang}; text-indent: calc(-1 * ${hang})` } }));
    if (shown === label) out.add(start, end, Decoration.replace({ widget: new Label(`${label}${space || ' '}`) }));
  }
  return out.finish();
}

/**
 * The editor extension: `numberingOf(state)` says how the note's lists
 * read (null: as Obsidian numbers them); in live preview only, as source
 * mode shows the text as it is.
 */
export function numberLines(numberingOf, live, measure) {
  return ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.draw(view);
      }

      update(u) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || u.geometryChanged) this.draw(u.view);
      }

      draw(view) {
        const numbering = live(view.state) ? numberingOf(view.state) : null;
        this.decorations = numbering ? numberedLines(view.state, view.viewport.from, view.viewport.to, numbering, measure(view), view.state.tabSize || 4) : Decoration.none;
      }
    },
    { decorations: (v) => v.decorations }
  );
}
