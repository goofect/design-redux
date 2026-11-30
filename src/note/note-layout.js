/* ------------------------------------------------------------------ */
/* A note's layout: chosen by a command, written as its cssclasses     */
/*                                                                     */
/* Obsidian puts the classes a note's cssclasses property names on     */
/* its view (both modes, and a PDF of it); the plugin's styles give a  */
/* few of them a layout (62-layouts.css): wide, narrow, centred, set   */
/* for print, two columns when printed. Being a property, a layout is  */
/* found, filtered and kept in a saved view like any other. The        */
/* person's own classes in the property are left as they are.          */
/* ------------------------------------------------------------------ */

import { Feature } from '../core/feature.js';
import { valuesOf } from '../core/notes.js';
import { choose } from '../ui/choose.js';

/** The layouts, each a class the plugin's styles give a layout; several may stand together but for the widths. */
export const LAYOUTS = [
  { cls: 'dr-wide', name: 'Wide', note: 'The text as wide as the pane', width: true },
  { cls: 'dr-narrow', name: 'Narrow', note: 'A short line, for verse or a letter', width: true },
  { cls: 'dr-centred', name: 'Centred', note: 'Each line on the middle: a title page, a poem' },
  { cls: 'dr-print-ready', name: 'Set for print', note: 'In a PDF or on paper, each top heading opens a page and no block is split' },
  { cls: 'dr-print-columns', name: 'Two columns when printed', note: 'In a PDF or on paper, the text in two columns' },
];

const OURS = new Set(LAYOUTS.map((l) => l.cls));

/** A note's cssclasses with a layout put in, or taken out if it is there (a width put in takes the other width out). */
export function toggleLayout(classes, cls) {
  const list = valuesOf(classes).map(String);
  if (list.includes(cls)) return list.filter((c) => c !== cls);
  const layout = LAYOUTS.find((l) => l.cls === cls);
  return list.filter((c) => !(layout.width && LAYOUTS.some((l) => l.width && l.cls === c))).concat([cls]);
}

/** A note's cssclasses with every layout taken out, the person's own left. */
export const withoutLayouts = (classes) => valuesOf(classes).map(String).filter((c) => !OURS.has(c));

export class NoteLayout extends Feature {
  /** The layout chosen put on the note, or taken off it; the usual one takes them all off. */
  async setLayout(file) {
    const now = valuesOf(this.plugin.notes.get(file, 'cssclasses')).map(String);
    const usual = { cls: null, name: 'The usual layout', note: 'Every layout taken off' };
    const items = LAYOUTS.map((l) => Object.assign({}, l, { name: now.includes(l.cls) ? `${l.name} (on: choose to take it off)` : l.name })).concat([usual]);
    const pick = await choose(this.app, items, { placeholder: 'Set this note’s layout…', name: (l) => l.name, note: (l) => l.note });
    if (!pick) return;
    await this.plugin.notes.write(file, (fm) => {
      const next = pick.cls ? toggleLayout(fm.cssclasses, pick.cls) : withoutLayouts(fm.cssclasses);
      if (next.length) fm.cssclasses = next;
      else delete fm.cssclasses;
    }, { undo: 'Layout changed.' });
  }

  actions() {
    return [
      { id: 'set-note-layout', icon: 'layout-template', name: 'Set this note’s layout…', on: 'note', section: 'action', run: (ctx) => this.setLayout(ctx.file) },
    ];
  }
}
