/* ------------------------------------------------------------------ */
/* A view drawn once it knows what it is of                           */
/*                                                                     */
/* Obsidian opens a view, then gives it its state: a view that draws   */
/* from its state waits for both, and draws once for the two.          */
/* ------------------------------------------------------------------ */

import { ItemView } from 'obsidian';

/** An ItemView that calls `build()` once it is open and its state is known; `cls` is its content's class. */
export class BuiltView extends ItemView {
  constructor(leaf, plugin, cls) {
    super(leaf);
    this.plugin = plugin;
    this.cls = cls;
  }

  async onOpen() {
    this.contentEl.classList.add('dr', this.cls);
    this.schedule();
  }

  /** Builds after this turn, once however many times it is asked for in it. */
  schedule() {
    if (this.pending) return;
    this.pending = window.setTimeout(() => {
      this.pending = null;
      if (this.leaf && this.contentEl.isConnected) this.build();
    }, 0);
  }

  async onClose() {
    if (this.pending) window.clearTimeout(this.pending);
    this.pending = null;
  }
}
