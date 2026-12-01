/* ------------------------------------------------------------------ */
/* Property tools: a property changed everywhere it is used            */
/*                                                                     */
/* Rename a property (into one that exists: the two are one), rename  */
/* one of its values or a tag, change its type, remove it; and give    */
/* one note's value to every note beside it. Each says what would      */
/* change, asks, and is one Undo (tools/bulk.js). From the palette,    */
/* and from a property's row in the ledger, where it acts on that one. */
/* And a note's code, as a catalogue's: the next in its folder, AR-05 */
/* after AR-04, written to its `code`; a folder with none is asked its */
/* prefix first. Never one a note has, never of its own accord.        */
/* ------------------------------------------------------------------ */

import { Notice } from 'obsidian';
import { Feature } from '../core/feature.js';
import { assignedType, blank, copyValue, keyOf, namesIn, offerUndo, readCode, sameValue, valuesOf } from '../core/notes.js';
import { counted } from '../core/text.js';
import { choose } from '../ui/choose.js';
import { Sheet, ask } from '../ui/sheet.js';
import { Bulk, FRONTMATTER, VALUE_TYPES, renameKey, renameTagInText, replaceValue, retype } from './bulk.js';

/** Every property name in use, most used first: [[name, count]]. */
export const propertyNames = (plugin, files) => namesIn(plugin.app, files || plugin.index.markdown());

/** The values a property takes, most used first: [[value, count]]. */
export const propertyValues = (plugin, key) => plugin.index.values(key);

/** The next code among a folder's: its prefix the one most used, one past the highest number, as many figures. Null where none is. */
export function nextCode(codes) {
  if (!codes.length) return null;
  const counts = new Map();
  codes.forEach((c) => counts.set(c.prefix, (counts.get(c.prefix) || 0) + 1));
  const prefix = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
  const same = codes.filter((c) => c.prefix === prefix);
  const n = Math.max(...same.map((c) => c.n)) + 1;
  return `${prefix}-${String(n).padStart(Math.max(2, ...same.map((c) => c.width)), '0')}`;
}

/** A prefix offered for a folder with no codes: its name's first two letters, capitals. */
export const prefixFor = (name) => (String(name).replace(/[^A-Za-z]/g, '').slice(0, 2) || 'NO').toUpperCase();

// Obsidian's own icon for each type, as its properties show them.
const TYPE_ICONS = { text: 'text', multitext: 'list', number: 'binary', checkbox: 'check-square', date: 'calendar', datetime: 'clock' };

export class PropertyTools extends Feature {
  constructor(plugin) {
    super(plugin);
    this.bulk = new Bulk(plugin);
  }

  notes(folder) {
    const all = this.plugin.index.markdown();
    return folder && folder.path !== '/' ? all.filter((f) => f.path.startsWith(`${folder.path}/`)) : all;
  }

  having(key, files) {
    return (files || this.notes()).filter((f) => this.plugin.notes.get(f, key) !== undefined);
  }

  chooseKey(placeholder, files) {
    return choose(this.app, propertyNames(this.plugin, files), { placeholder, name: ([k, n]) => `${k}  (${n})` }).then((picked) => (picked ? picked[0] : null));
  }

  async renameProperty(from, to) {
    const key = from || (await this.chooseKey('Rename which property?'));
    if (!key) return 0;
    const name = to || (await ask(this.app, { title: `Rename ${key} everywhere`, value: key, action: 'Rename' }));
    if (!name || name === key) return 0;
    const files = this.having(key);
    if (!to && !(await this.bulk.ask(`Rename ${key} to ${name}`, files, `${key} becomes ${name}`, 'Rename'))) return 0;
    const n = await this.bulk.run(files, `${key} renamed to ${name}`, (fm) => void renameKey(fm, key, name));
    return n;
  }

  async renameTag(from, to) {
    const old = (from || (await ask(this.app, { title: 'Rename a tag everywhere', label: 'The tag', placeholder: 'draft', action: 'Next' })) || '').replace(/^#/, '');
    const name = old ? (to || (await ask(this.app, { title: `Rename #${old}`, value: old, action: 'Rename' })) || '').replace(/^#/, '') : '';
    if (!old || !name || old === name) return 0;
    const files = this.notes();
    const inProps = (fm) => ['tags', 'tag'].forEach((key) => {
      const k = keyOf(fm, key);
      if (!k) return;
      const list = valuesOf(fm[k]).map((t) => { const bare = t.replace(/^#/, ''); return bare.toLowerCase() === old.toLowerCase() ? name : bare.toLowerCase().startsWith(`${old.toLowerCase()}/`) ? name + bare.slice(old.length) : t; });
      if (list.join('\n') !== valuesOf(fm[k]).join('\n')) fm[k] = Array.isArray(fm[k]) ? list : list[0];
    });
    return this.bulk.run(files, `#${old} renamed to #${name}`, inProps, (text) => {
      const fm = FRONTMATTER.exec(text);
      const head = fm ? fm[0] : '';
      return head + renameTagInText(text.slice(head.length), old, name);
    });
  }

  async renameValue(key, from, to) {
    const k = key || (await this.chooseKey('A value of which property?'));
    if (!k) return 0;
    const picked = from !== undefined ? from : await choose(this.app, propertyValues(this.plugin, k), { placeholder: `Which value of ${k}?`, name: ([v, n]) => `${v}  (${n})` }).then((p) => (p ? p[0] : null));
    if (picked == null) return 0;
    const next = to !== undefined ? to : await ask(this.app, { title: `Rename “${picked}”`, value: picked, action: 'Rename' });
    if (next == null || next === picked) return 0;
    return this.bulk.run(this.having(k), `${k}: “${picked}” renamed to “${next}”`, (fm) => void replaceValue(fm, k, picked, next));
  }

  async changeType(key, type) {
    const k = key || (await this.chooseKey('Change which property’s type?'));
    const t = k ? type || (await choose(this.app, Object.keys(VALUE_TYPES), { placeholder: `${k} becomes…`, name: (id) => VALUE_TYPES[id] })) : null;
    if (!k || !t) return 0;
    const files = this.having(k);
    const unreadable = files.filter((f) => retype(this.plugin.notes.get(f, k), t) === undefined);
    const n = await this.bulk.run(files, `${k} made ${VALUE_TYPES[t].toLowerCase()}`, (fm) => {
      const kk = keyOf(fm, k);
      const next = kk ? retype(fm[kk], t) : undefined;
      if (next !== undefined) fm[kk] = next;
    });
    // Obsidian keeps a property's type of its own; told too, where it lets us.
    const types = this.app.metadataTypeManager;
    if (types && typeof types.setType === 'function') types.setType(k, t);
    if (unreadable.length) new Notice(`${unreadable.length} could not be read as ${VALUE_TYPES[t].toLowerCase()} and were left as they are.`);
    return n;
  }

  /** Removes a property from every note that has it. */
  async removeEverywhere(key) {
    const k = key || (await this.chooseKey('Remove which property everywhere?'));
    if (!k) return 0;
    const files = this.having(k);
    if (!(await this.bulk.ask(`Remove ${k} everywhere`, files, `${k} and its value go`, 'Remove'))) return 0;
    return this.bulk.run(files, `${k} removed`, (fm) => Object.keys(fm).filter((x) => x.toLowerCase() === k.toLowerCase()).forEach((x) => delete fm[x]));
  }

  /** Gives `key`'s value on `file` to the other notes of its folder. `replace`: also where a note has its own. */
  async give(file, key, replace) {
    const value = this.plugin.notes.get(file, key);
    const others = this.plugin.index.notes(file.parent).filter((f) => f !== file);
    const records = [];
    for (const note of others) {
      const own = this.plugin.notes.get(note, key);
      if (sameValue(own, value) || (!blank(own) && !replace)) continue;
      // Written under the name as the note spells it ("Status"), never beside it.
      const record = await this.plugin.notes.write(note, (fm) => (fm[keyOf(fm, key) || key] = copyValue(value)), { failure: false });
      if (record && Object.keys(record.before).length) records.push(record);
    }
    if (records.length) offerUndo(this.plugin, `${key} given to ${counted(records.length, 'note')}.`, () => this.plugin.notes.undo(records));
    else new Notice('Every note in the folder already has that value.');
    return records.length;
  }

  /** Gives a note's value to its folder, asking first where notes there have one of their own. */
  giveToFolder(file, key) {
    const value = this.plugin.notes.get(file, key);
    const own = this.plugin.index.notes(file.parent).filter((f) => f !== file && !blank(this.plugin.notes.get(f, key)) && !sameValue(this.plugin.notes.get(f, key), value));
    if (!own.length) return this.give(file, key, false);
    new Sheet(this.app, {
      title: `${key} for the whole folder`,
      text: `${counted(own.length, 'note has', 'notes have')} a value of ${own.length === 1 ? 'its' : 'their'} own.`,
      actions: [{ text: 'Cancel' }, { text: 'Keep theirs', run: () => void this.give(file, key, false) }, { text: 'Replace theirs', run: () => void this.give(file, key, true) }],
    }).open();
    return null;
  }

  /** One of a property's values renamed everywhere: the one it has, or of a list, the one picked. */
  async renameOneValue(key, value) {
    const values = valuesOf(value);
    const one = values.length === 1 ? values[0] : await choose(this.app, values, { placeholder: `Which value of ${key}?` });
    return one == null ? 0 : this.renameValue(key, one);
  }

  /** A note's code, as written, or null. */
  codeOf(file) {
    const code = this.plugin.notes.get(file, 'code');
    return valuesOf(code).length ? valuesOf(code)[0] : null;
  }

  /** Gives a note the next code in its folder, asking a folder with none for its prefix. Resolves the code written, or null. */
  async assignCode(file) {
    if (this.codeOf(file)) return null;
    const folder = file.parent;
    const codes = this.plugin.index.notes(folder).map((n) => readCode(this.plugin.notes.get(n, 'code'))).filter(Boolean);
    let code = nextCode(codes);
    if (!code) {
      const name = folder && folder.path !== '/' ? `${folder.name}/` : 'the vault';
      const prefix = await ask(this.app, { title: 'Assign code', text: `No codes in ${name} yet.`, label: 'Prefix', value: prefixFor(folder && folder.path !== '/' ? folder.name : this.app.vault.getName()), action: 'Assign', check: (v) => (/^\s*[A-Za-z]{1,6}\s*$/.test(v) ? null : 'Letters only, six at the most.') });
      if (!prefix) return null;
      code = `${prefix.trim().toUpperCase()}-01`;
    }
    await this.plugin.notes.write(file, (fm) => (fm.code = code), { undo: `${code} written to ${file.basename}.` });
    return code;
  }

  actions() {
    const types = Object.keys(VALUE_TYPES).map((t) => ({
      id: `property-type-${t}`, icon: TYPE_ICONS[t], name: VALUE_TYPES[t], on: 'property', palette: false, group: 'Type',
      checked: (ctx) => (assignedType(this.app, ctx.key) || 'text') === t,
      run: (ctx) => this.changeType(ctx.key, t),
    }));
    return [
      { id: 'rename-property-everywhere', name: 'Rename a property everywhere…', run: () => this.renameProperty() },
      { id: 'rename-value-everywhere', name: 'Rename a property value everywhere…', run: () => this.renameValue() },
      { id: 'change-property-type', name: 'Change a property’s type…', run: () => this.changeType() },
      { id: 'remove-property-everywhere', name: 'Remove a property everywhere…', run: () => this.removeEverywhere() },
      { id: 'rename-tag-everywhere', name: 'Rename a tag everywhere…', run: () => this.renameTag() },
      { id: 'undo-bulk-change', name: 'Undo the last bulk change', when: () => !!this.bulk.last, run: () => this.bulk.undo() },
      { id: 'assign-code', icon: 'hash', name: 'Assign code', on: 'note', section: 'system', disabled: (ctx) => (this.codeOf(ctx.file) ? `Has ${this.codeOf(ctx.file)}` : null), run: (ctx) => this.assignCode(ctx.file) },
      // On a property's row: the same, for that property.
      { id: 'property-rename-everywhere', icon: 'pencil-line', name: 'Rename everywhere…', on: 'property', palette: false, run: (ctx) => this.renameProperty(ctx.key) },
      { id: 'property-value-everywhere', icon: 'replace', name: 'Rename this value everywhere…', on: 'property', palette: false, when: (ctx) => ctx.present && valuesOf(ctx.value).length > 0, run: (ctx) => this.renameOneValue(ctx.key, ctx.value) },
      ...types,
      { id: 'property-to-album', icon: 'folder-up', name: 'Give this value to the folder…', on: 'property', palette: false, when: (ctx) => ctx.present && !!ctx.file.parent, run: (ctx) => this.giveToFolder(ctx.file, ctx.key) },
      { id: 'property-remove-everywhere', icon: 'trash', name: 'Remove everywhere…', on: 'property', palette: false, section: 'danger', run: (ctx) => this.removeEverywhere(ctx.key) },
    ];
  }
}
PropertyTools.title = 'Property tools';
PropertyTools.section = 'Tools';
PropertyTools.about = 'Rename, retype or remove a property everywhere, rename a value or a tag, give a value to a folder; each one Undo.';
