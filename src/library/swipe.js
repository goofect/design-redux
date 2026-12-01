/* ------------------------------------------------------------------ */
/* The library: back and forward by a swipe                            */
/*                                                                     */
/* Two fingers sideways on a trackpad over a page go back to the one   */
/* seen before it in that pane (fingers to the right) or forward again */
/* (to the left), as a browser does: Obsidian's own history of the     */
/* pane. One step a swipe, its glide included.                         */
/* Anything under the hand that scrolls sideways itself keeps the      */
/* swipe. Nothing to look at.                                          */
/* ------------------------------------------------------------------ */


// How far sideways, in pixels, makes a swipe, and how long a pause ends one.
const PULL = 80;
const GAP = 250;

/** Whether something between the element and the page scrolls sideways (a wide table, a code block). */
function scrollsSideways(el) {
  const win = el.ownerDocument.defaultView;
  for (; el && el !== el.ownerDocument.body; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 1) continue;
    const overflow = win.getComputedStyle(el).overflowX;
    if (overflow === 'auto' || overflow === 'scroll') return true;
  }
  return false;
}

export class NoteSwipe {
  constructor(feature) {
    this.feature = feature;
    this.gesture = null;
  }

  get app() {
    return this.feature.app;
  }

  /** Listens on every window while the library is on. */
  start() {
    this.feature.eachWindow((doc) => this.feature.listenDom(doc, 'wheel', (e) => this.onWheel(e), { passive: true }));
  }

  onWheel(e) {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    let g = this.gesture;
    if (!g || e.timeStamp - g.last > GAP) g = this.gesture = { x: 0, y: 0, leaf: this.leafUnder(e.target) };
    g.last = e.timeStamp;
    g.x += e.deltaX * unit;
    g.y += e.deltaY * unit;
    if (!g.leaf || Math.abs(g.x) < PULL || Math.abs(g.x) < Math.abs(g.y) * 2) return;
    const leaf = g.leaf;
    g.leaf = null;
    // Fingers moving left scroll the page right: deltaX above zero, forward; to the right, back.
    this.go(leaf, g.x > 0 ? 'forward' : 'back');
  }

  /** Steps a pane back or forward through the pages seen in it: Obsidian's own Go back and Go forward, on that pane. */
  go(leaf, way) {
    const ws = this.app.workspace;
    if (ws.activeLeaf !== leaf && typeof ws.setActiveLeaf === 'function') ws.setActiveLeaf(leaf, { focus: false });
    const commands = this.app.commands;
    if (commands && typeof commands.executeCommandById === 'function' && commands.executeCommandById(`app:go-${way}`)) return;
    // Where the command is not there, the pane's own history (not public, so behind a check).
    const history = leaf.history;
    if (history && typeof history[way] === 'function') history[way]();
  }

  /** The pane in the main area under the hand (a note, the library's page, any), unless what's there scrolls sideways itself. */
  leafUnder(target) {
    const el = target && target.nodeType === 1 ? target : target && target.parentElement;
    if (!el || scrollsSideways(el)) return null;
    let found = null;
    const ws = this.app.workspace;
    if (typeof ws.iterateRootLeaves !== 'function') return null;
    ws.iterateRootLeaves((leaf) => {
      const view = leaf.view;
      if (!found && view && view.containerEl && view.containerEl.contains(el)) found = leaf;
    });
    return found;
  }

}
