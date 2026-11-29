/* ------------------------------------------------------------------ */
/* The indent guides of the note in front, checked as a person sees    */
/* them                                                                */
/*                                                                     */
/* A line's indent says where its guides go, as Obsidian draws them   */
/* on its own lists, and every guide drawn is checked against it, on   */
/* Obsidian's lines and on those the plugin draws:                     */
/*   1. a line has one guide for each level of its indent (a tab, or a */
/*      tab's width of spaces); a blank line those that run on through */
/*      it, as many as the lines either side share;                    */
/*   2. every guide of a level stands where that level's guides do,    */
/*      one list indent from the level before.                         */
/* A command runs it on the person's own note, in their theme and      */
/* settings, and gives a report to copy; the real-app tests run the    */
/* same code on notes of every shape.                                  */
/* ------------------------------------------------------------------ */

import { MarkdownView, Notice } from 'obsidian';
import { copyText } from '../core/dom.js';
import { Feature } from '../core/feature.js';
import { guidesThrough, indentOf, indentParts } from '../core/text.js';
import { row, rows } from '../ui/row.js';
import { Sheet } from '../ui/sheet.js';
import { sayso } from '../ui/state.js';

/** `view` is CodeMirror's EditorView of the note. Returns { step, lines, violations: [{ line, text, why }] }. */
export function auditGuides(view) {
  const doc = view.state.doc;
  const tab = view.state.tabSize || 4;
  const text = (i) => doc.line(i + 1).text;
  // The element a line is drawn in, its .cm-line; none for a line the editor has not drawn (past what it shows).
  const lineEl = (i) => {
    const line = doc.line(i + 1);
    if (line.from > view.viewport.to || line.to < view.viewport.from) return null;
    const { node, offset } = view.domAtPos(line.from);
    const el = node === view.contentDOM ? node.childNodes[offset] : (node.nodeType === 1 ? node : node.parentElement).closest('.cm-line');
    return el && el.classList && el.classList.contains('cm-line') ? el : null;
  };
  const win = view.dom.ownerDocument.defaultView;
  // Every guide drawn on a line: Obsidian's, on each level of its indent. Only what can be seen: a guide hidden (by a theme,
  // a snippet, or anything) is a guide missing.
  const guides = (el) => {
    const shown = (g) => { const cs = win.getComputedStyle(g); return g.getClientRects().length > 0 && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0; };
    const xs = [];
    Array.from(el.querySelectorAll('.cm-indent')).filter(shown).forEach((s) => {
      const before = win.getComputedStyle(s, '::before');
      const bw = parseFloat(before.borderInlineEndWidth);
      if (before.content === 'none' || !(bw > 0) || before.display === 'none' || before.visibility === 'hidden' || before.borderInlineEndColor === 'rgba(0, 0, 0, 0)') return;
      xs.push(s.getBoundingClientRect().left + parseFloat(before.marginInlineStart || 0) + parseFloat(before.width || 0) + bw);
    });
    return xs.sort((a, b) => a - b);
  };
  const seen = [];
  for (let i = 0; i < doc.lines; i++) {
    const el = lineEl(i);
    if (el) seen.push({ i, want: text(i).trim() ? indentParts(text(i), tab).levels : guidesThrough(text, i, doc.lines, tab).want, xs: guides(el) });
  }
  // Where the guides stand, as most lines have them: the first level's, and the step from one level to the next.
  const most = (values) => {
    const tally = new Map();
    values.forEach((v) => tally.set(v, (tally.get(v) || 0) + 1));
    const best = [...tally].sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : null;
  };
  const first = most(seen.filter((s) => s.xs.length).map((s) => Math.round(s.xs[0])));
  const step = most(seen.filter((s) => s.xs.length > 1).flatMap((s) => s.xs.slice(1).map((x, k) => Math.round(x - s.xs[k]))));
  const violations = [];
  const say = (i, why) => violations.push({ line: i + 1, text: text(i), why });
  const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
  seen.forEach(({ i, want, xs }) => {
    if (xs.length !== want) return void say(i, `${counted(xs.length, 'guide')} for the ${counted(want, 'level')} of its indent`);
    xs.forEach((x, k) => {
      if (first === null || (k && step === null)) return;
      const off = x - (first + k * (step || 0));
      if (Math.abs(off) > 1.5) say(i, `guide ${k + 1} stands ${Math.round(off)}px from where its level's guides do`);
    });
  });
  return { step, lines: seen.length, violations };
}

/** A line's indent made visible: a tab →, a space ·, a non-breaking space ⍽, anything else its code; then the words. */
export function showIndent(text) {
  const ws = indentOf(text);
  return Array.from(ws).map((c) => (c === '\t' ? '→' : c === ' ' ? '·' : c === ' ' ? '⍽' : `\\u${c.charCodeAt(0).toString(16)}`)).join('') + text.slice(ws.length);
}

export class GuideCheck extends Feature {
  /** The audit of the note in front, in the editor; null when there is none. */
  audit() {
    const md = this.app.workspace.getActiveViewOfType(MarkdownView);
    const cm = md && md.editor && md.editor.cm; // CodeMirror's view: not public, so behind a check
    if (!cm || typeof cm.domAtPos !== 'function') return null;
    return Object.assign(auditGuides(cm), { md });
  }

  /** What the report says beside the problems: what draws the guides, in this note. Nothing of the note's other text. */
  setting(md) {
    const vault = this.app.vault;
    const config = (k) => (typeof vault.getConfig === 'function' ? vault.getConfig(k) : undefined);
    const css = this.app.customCss;
    const s = this.settings;
    return [
      `Design Redux ${this.plugin.manifest.version}; ${md.getMode && md.getMode() === 'source' ? (md.getState().source ? 'source mode' : 'live preview') : 'reading view'}`,
      `Look: ${s.look}, ${s.lookScope}; theme: ${(css && css.theme) || 'default'}; snippets on: ${css && css.enabledSnippets ? css.enabledSnippets.size : 0}`,
      `Indentation guides: ${config('showIndentGuide') !== false ? 'on' : 'off'}; tab size ${config('tabSize') || 4}; indent with ${config('useTab') === false ? 'spaces' : 'tabs'}`,
    ];
  }

  check() {
    const got = this.audit();
    if (!got) return void new Notice('Open a note in the editor to check its indent guides.');
    const { md, violations } = got;
    const report = [`Indent guides of ${md.file ? md.file.path : 'a note'}: ${violations.length ? `${violations.length} problems` : 'no problems'}`, ...this.setting(md), '']
      .concat(violations.map((v) => `Line ${v.line}: ${v.why}\n  ${showIndent(v.text)}`))
      .join('\n');
    new Sheet(this.app, {
      title: 'Indent guides',
      text: violations.length ? 'These lines are drawn otherwise than their indent says. The report says where and how, each line\'s indent shown: → a tab, · a space, ⍽ a non-breaking space.' : 'Every line has a guide for each level of its indent, each where Obsidian draws its own.',
      build: (matter) => {
        if (!violations.length) return void sayso(matter, { label: 'Nothing to mend' });
        const list = rows(matter);
        violations.slice(0, 60).forEach((v) => row(list, { name: v.text.trim() || 'A blank line', end: v.why, error: true }));
      },
      actions: [{ text: 'Copy report', run: () => void copyText(report, 'Report copied.') }, { text: 'Close' }],
    }).open();
    return got;
  }

  actions() {
    return [{ id: 'check-guides', name: 'Check the indent guides of this note', on: 'editor', menu: false, run: () => this.check() }];
  }
}
