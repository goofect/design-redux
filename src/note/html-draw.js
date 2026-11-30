/* ------------------------------------------------------------------ */
/* HTML that holds Markdown, drawn whole                               */
/*                                                                     */
/* Each element html-blocks.js finds is drawn as GitHub draws it: its  */
/* own tags rendered (and cleaned) by Obsidian, the Markdown inside    */
/* rendered by Obsidian into it, so a <details> folds its text and a   */
/* <div style="columns: 2"> sets its text in columns. In reading view  */
/* the block where the element starts draws it, and the blocks of it   */
/* further down are left empty (reading-runs.js). In live preview it   */
/* is one block, as Obsidian draws any HTML: its source is shown where */
/* the cursor is in it in the editor in focus. The note is left as     */
/* written.                                                            */
/* ------------------------------------------------------------------ */

import { Component, Keymap, MarkdownRenderChild, MarkdownRenderer } from 'obsidian';
import { Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { clear } from '../core/dom.js';
import { blocksOf, htmlBlocks } from './html-blocks.js';
import { drawsRun } from './reading-runs.js';

/** Markdown rendered by Obsidian, as the nodes it made. */
async function rendered(app, text, path, component, doc) {
  const holder = doc.createElement('div');
  if (text.trim()) await MarkdownRenderer.render(app, text, holder, path, component);
  return Array.from(holder.childNodes);
}

/**
 * Lines `from` up to `to` of `lines` drawn, as the nodes made: Markdown rendered by Obsidian, the elements holding
 * Markdown among them (`blocks`, found in `lines`) each drawn whole.
 */
export async function drawLines(app, lines, from, to, blocks, path, component, doc) {
  const out = [];
  let at = from;
  for (const block of blocks) {
    out.push(...(await rendered(app, lines.slice(at, block.from).join('\n'), path, component, doc)));
    out.push(...(await drawBlock(app, lines, block, path, component, doc)));
    at = block.to + 1;
  }
  out.push(...(await rendered(app, lines.slice(at, to).join('\n'), path, component, doc)));
  return out;
}

/** An element that holds Markdown (`block`, found in `lines`), drawn: its own tags rendered, and its Markdown rendered into it. */
async function drawBlock(app, lines, block, path, component, doc) {
  const head = await rendered(app, lines.slice(block.from, block.head + 1).join('\n'), path, component, doc);
  const box = head.find((n) => n.nodeType === 1 && n.tagName.toLowerCase() === block.name);
  // The element taken out by Obsidian's sanitizer: drawn as Obsidian draws it.
  if (!box) return rendered(app, lines.slice(block.from, block.to + 1).join('\n'), path, component, doc);
  box.append(...(await drawLines(app, lines, block.head + 1, block.to, block.inner, path, component, doc)));
  return head;
}

/**
 * Reading view: the block `root` (its place `info`, from the post-processor's context) drawn where it lies in an
 * element that holds Markdown. The block where the element starts draws it whole, with the block's own lines
 * before it; a block further in is left empty, but for its own lines after it. `stale()` is asked for when a block
 * further in finds the element drawn from other text. Returns whether it took the block.
 */
export function renderHtmlBlocks(app, root, ctx, info, stale) {
  const blocks = blocksOf(info.text).filter((b) => b.from <= info.lineEnd && b.to >= info.lineStart);
  if (!blocks.length) return false;
  const lines = info.text.split('\n');
  const parts = [];
  let at = info.lineStart;
  blocks.forEach((b) => {
    const draws = drawsRun(ctx.sourcePath, b.from, lines.slice(b.from, b.to + 1).join('\n'), info.lineStart, stale);
    if (draws && b.from > at) parts.push({ from: at, to: b.from });
    if (draws) parts.push({ block: b });
    at = b.to + 1;
  });
  if (info.lineEnd >= at) parts.push({ from: at, to: info.lineEnd + 1 });
  clear(root);
  if (!parts.length) return true;
  const doc = root.ownerDocument;
  const child = new MarkdownRenderChild(root);
  ctx.addChild(child);
  (async () => {
    const nodes = [];
    for (const p of parts) nodes.push(...(await (p.block ? drawBlock(app, lines, p.block, ctx.sourcePath, child, doc) : rendered(app, lines.slice(p.from, p.to).join('\n'), ctx.sourcePath, child, doc))));
    root.append(...nodes);
  })();
  return true;
}

/** An element that holds Markdown, in live preview: drawn whole, as one block. */
class HtmlBlock extends WidgetType {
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
    const doc = view.dom.ownerDocument;
    const box = doc.createElement('div');
    box.className = 'cm-embed-block cm-html-embed markdown-rendered dr-html-block';
    box.drComponent = new Component();
    box.drComponent.load();
    const lines = this.source.split('\n');
    const [block] = htmlBlocks(lines);
    const measure = () => view.requestMeasure();
    if (block) drawBlock(this.app, lines, block, this.path, box.drComponent, doc).then((nodes) => { box.append(...nodes); measure(); });
    // A summary opened or closed, or an image come in, changes how tall the block is.
    box.addEventListener('toggle', measure, true);
    box.addEventListener('load', measure, true);
    box.addEventListener('click', (e) => {
      const link = e.target.closest && e.target.closest('a');
      if (!link || e.button !== 0) return;
      e.preventDefault();
      if (link.classList.contains('internal-link')) this.app.workspace.openLinkText(link.dataset.href || link.getAttribute('href'), this.path, Keymap.isModEvent(e));
      else if (link.href) doc.defaultView.open(link.href);
    });
    return box;
  }

  // A summary folds and a link opens; pressed anywhere else, the block is the cursor's, and shows its source.
  ignoreEvent(e) {
    return !!(e.target && e.target.closest && e.target.closest('summary, a'));
  }

  destroy(dom) {
    if (dom.drComponent) dom.drComponent.unload();
  }
}

const focused = StateEffect.define();

/**
 * Live preview: each element that holds Markdown drawn whole, as one block, but where the cursor is in it in the
 * editor in focus. `pathOf(state)` the note's path, `live(state)` whether live preview is on.
 */
export function htmlBlocksField(app, pathOf, live) {
  // Without word of the focus, the editor is taken to have it: a block the cursor is in shows its source.
  const knowsFocus = !!EditorView.focusChangeEffect;
  const find = (state) => {
    const lines = state.doc.toString().split('\n');
    return htmlBlocks(lines).map((b) => ({ from: b.from, to: b.to, source: lines.slice(b.from, b.to + 1).join('\n') }));
  };
  const build = (state, blocks, focus) => {
    if (!live(state)) return Decoration.none;
    const doc = state.doc;
    const path = pathOf(state);
    const ranges = [];
    blocks.forEach((b) => {
      const from = doc.line(b.from + 1).from;
      const to = doc.line(b.to + 1).to;
      if (focus && state.selection.ranges.some((r) => r.from <= to && r.to >= from)) return;
      ranges.push(Decoration.replace({ widget: new HtmlBlock(app, b.source, path), block: true }).range(from, to));
    });
    return Decoration.set(ranges);
  };
  const field = StateField.define({
    create(state) {
      const blocks = find(state);
      return { blocks, focus: !knowsFocus, deco: build(state, blocks, !knowsFocus) };
    },
    update(value, tr) {
      let focus = value.focus;
      tr.effects.forEach((e) => { if (e.is(focused)) focus = e.value; });
      const flipped = live(tr.state) !== live(tr.startState);
      if (!tr.docChanged && !tr.selection && focus === value.focus && !flipped) return value;
      const blocks = tr.docChanged ? find(tr.state) : value.blocks;
      return { blocks, focus, deco: build(tr.state, blocks, focus) };
    },
    // Over Obsidian's own drawing of the same lines, which shows the Markdown in them as typed.
    provide: (f) => Prec.highest(EditorView.decorations.from(f, (v) => v.deco)),
  });
  // A note opened in an editor that has the focus: no change of focus says so, so it is read as the field is made,
  // else the block the cursor is put in is drawn over it and what is typed goes after it.
  const told = ViewPlugin.define((view) => {
    let gone = false;
    Promise.resolve().then(() => {
      const value = !gone && view.state.field(field, false);
      if (value && value.focus !== view.hasFocus) view.dispatch({ effects: focused.of(view.hasFocus) });
    });
    return { destroy: () => { gone = true; } };
  });
  return [field, knowsFocus ? [EditorView.focusChangeEffect.of((state, focusing) => focused.of(focusing)), told] : []];
}
