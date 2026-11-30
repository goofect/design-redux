/* ------------------------------------------------------------------ */
/* The library index: what screens read of the vault                   */
/*                                                                     */
/* Folders, the notes in each, who links to whom, and each folder's    */
/* form (the properties most of its notes have), worked out once and   */
/* kept until a file is made, moved or deleted, a link or a property   */
/* changes.                                                            */
/* A screen asks here instead of walking the vault, which is what      */
/* keeps a vault of thousands of notes instant.                        */
/* ------------------------------------------------------------------ */

import { TFile, TFolder } from 'obsidian';
import { noteProps, tally, valuesOf } from './notes.js';
import { byName } from './text.js';

export class LibraryIndex {
  constructor(plugin) {
    this.plugin = plugin;
    this.tree = null;
    this.links = null;
    this.forms = new Map();
  }

  get app() {
    return this.plugin.app;
  }

  /** Forgets what was worked out about files (`links` only: about links and properties). */
  forget(linksOnly) {
    this.links = null;
    this.forms.clear();
    if (!linksOnly) this.tree = null;
  }

  /** Forgets the folders' forms, when a note's properties change. */
  forgetForms() {
    this.forms.clear();
  }

  /**
   * A folder's form: the properties at least half of its notes have (and two at the least), learned from them, never
   * set. [{ key, values }] in the order they are usually written, each its name as most notes spell it and its values
   * most used first. Obsidian's own list of a note's classes is no part of it.
   */
  form(folder) {
    const at = folder ? folder.path : '/';
    if (this.forms.has(at)) return this.forms.get(at);
    const notes = this.notes(folder);
    const seen = new Map(); // by name in small letters: { spellings, places, values }
    notes.forEach((note) => {
      const keys = Object.keys(noteProps(this.app, note)).filter((k) => !/^cssclass(es)?$/i.test(k));
      keys.forEach((key, i) => {
        const id = key.toLowerCase();
        if (!seen.has(id)) seen.set(id, { spellings: [], places: [], values: [] });
        const one = seen.get(id);
        one.spellings.push([key]);
        one.places.push(i / Math.max(1, keys.length - 1));
        one.values.push(valuesOf(this.plugin.notes.get(note, key)));
      });
    });
    const enough = Math.max(2, Math.ceil(notes.length / 2));
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const form = Array.from(seen.values()).filter((one) => one.places.length >= enough)
      .sort((a, b) => mean(a.places) - mean(b.places))
      .map((one) => ({ key: tally(one.spellings)[0][0], values: tally(one.values).map(([v]) => v) }));
    this.forms.set(at, form);
    return form;
  }

  build() {
    if (this.tree) return this.tree;
    const files = this.plugin.files;
    const tree = { folders: [], notes: new Map(), subfolders: new Map(), totals: new Map() };
    const visit = (folder) => {
      if (folder.path !== '/') tree.folders.push(folder);
      const notes = [];
      const subs = [];
      folder.children.forEach((child) => {
        if (child instanceof TFolder) {
          if (!child.name.startsWith('.')) subs.push(child);
        } else if (child instanceof TFile && child.extension === 'md') {
          if (!files.isFolderNote(child)) notes.push(child);
        }
      });
      notes.sort((a, b) => byName(a.basename, b.basename));
      subs.sort((a, b) => byName(a.name, b.name));
      const total = notes.length + subs.reduce((n, sub) => n + visit(sub), 0);
      tree.notes.set(folder.path, notes);
      tree.subfolders.set(folder.path, subs);
      tree.totals.set(folder.path, total);
      return total;
    };
    visit(this.app.vault.getRoot());
    this.tree = tree;
    return tree;
  }

  /** Every folder, parents before their children. */
  folders() {
    return this.build().folders;
  }

  /** A folder's own notes, by name; its folder note left out. */
  notes(folder) {
    return this.build().notes.get(folder ? folder.path : '/') || [];
  }

  /** A folder's folders, by name. */
  subfolders(folder) {
    return this.build().subfolders.get(folder ? folder.path : '/') || [];
  }

  /** How many notes a folder holds, with those of the folders inside it. */
  count(folder) {
    return this.build().totals.get(folder ? folder.path : '/') || 0;
  }

  /** Every note in the vault. */
  markdown() {
    const tree = this.build();
    return Array.from(tree.notes.values()).flat();
  }

  /** The values a property takes across the vault, most used first: [[value, count]]. From Obsidian's cache, so no file is read. */
  values(key) {
    return tally(this.markdown().map((f) => valuesOf(this.plugin.notes.get(f, key))));
  }

  linkMaps() {
    if (this.links) return this.links;
    const resolved = this.app.metadataCache.resolvedLinks || {};
    const incoming = new Map();
    Object.keys(resolved).forEach((from) => {
      Object.keys(resolved[from]).forEach((to) => {
        if (!incoming.has(to)) incoming.set(to, []);
        incoming.get(to).push(from);
      });
    });
    this.links = { resolved, incoming };
    return this.links;
  }

  /** The links that lead nowhere, by the note they are in: { path: { link: count } }. */
  unresolved() {
    return this.app.metadataCache.unresolvedLinks || {};
  }

  /** The notes that link to a file. */
  incoming(file) {
    return (this.linkMaps().incoming.get(file.path) || []).map((p) => this.app.vault.getFileByPath(p)).filter(Boolean);
  }
}
