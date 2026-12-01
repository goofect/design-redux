/* ------------------------------------------------------------------ */
/* The ledger: a note's properties as rows                             */
/*                                                                     */
/* A spec sheet under the note's title: each property a row, its name  */
/* grey in a fixed column and its value in ink, parted by space. The   */
/* note's own properties as written, then those of its folder's form   */
/* it lacks (what most notes beside it have), empty, to fill. A value  */
/* is edited where it stands (Enter writes it, with an Undo; Escape    */
/* leaves it); a value wrong for its type is red, the reason after it. */
/* A row's menu holds what can be done to the property, here and       */
/* everywhere: the actions on a property, from every feature. No       */
/* heading, no buttons, no icons: a property is added where they       */
/* stand, a row at the ledger's foot, name and value typed in place.   */
/* Properties copy and paste as text does: rows selected, or one       */
/* focused, and ⌘C; ⌘V on a row, or several lines pasted into a field. */
/* They travel as "name: value" lines. While a value is typed, the     */
/* values it may take are offered: those its folder uses first, then  */
/* those used for it across the vault, most used first.                */
/* ------------------------------------------------------------------ */

import { Keymap, Menu, parseYaml, stringifyYaml } from 'obsidian';
import { addActionItems, propertyContext } from '../core/actions.js';
import { clear, clipboardText, copyText, el, menuSubject } from '../core/dom.js';
import { blank, copyValue, keyOf, linkOf, namesIn, setInOrder, typedValue, valueShown, valuesOf } from '../core/notes.js';
import { counted, listOf } from '../core/text.js';
import { link } from '../ui/button.js';
import { suggestInto } from '../ui/choose.js';
import { textInput } from '../ui/field.js';
import { propRow, termList } from '../ui/row.js';
import { ask } from '../ui/sheet.js';

/** What was typed, as a value of the kind the property had (or, for a number, is typed as): a list stays a list, a number a number. */
export function parseValue(text, was, kind) {
  const t = String(text).trim();
  if (Array.isArray(was)) return listOf(t);
  if ((typeof was === 'number' || kind === 'number') && t !== '' && Number.isFinite(Number(t))) return Number(t);
  if (typeof was === 'boolean' && /^(true|false|yes|no)$/i.test(t)) return /^(true|yes)$/i.test(t);
  return t;
}

/** A value as the text it is edited as. */
export const valueText = (value) => valuesOf(value).join(', ');

/**
 * What a property holds, for the field it is edited in: Obsidian's own type for it where it
 * keeps one (not public, so behind a check), else what the value looks like. 'list',
 * 'checkbox', 'date', 'datetime', 'number' or 'text'.
 */
export function valueKind(plugin, key, value) {
  if (Array.isArray(value)) return 'list';
  const types = plugin.app.metadataTypeManager;
  const assigned = types && typeof types.getAssignedWidget === 'function' ? types.getAssignedWidget(key) : null;
  if (['checkbox', 'date', 'datetime', 'number'].includes(assigned)) return assigned;
  if (typeof value === 'boolean') return 'checkbox';
  if (typeof value === 'number') return 'number';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(value))) return 'datetime';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return 'date';
  return 'text';
}

// The browser's own field for a kind, and the text it takes: a value written another way stays a text field, never emptied.
const NATIVE = {
  date: ['date', /^\d{4}-\d{2}-\d{2}$/],
  datetime: ['datetime-local', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/],
  number: ['number', /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i],
};

/** Makes a text input the browser's own date, date and time, or number field, where the value is one. Returns whether it did. */
export function nativeField(input, kind, text) {
  const native = NATIVE[kind];
  if (!native || (text !== '' && !native[1].test(text))) return false;
  input.type = native[0];
  if (kind === 'datetime' && /T\d{2}:\d{2}:\d{2}/.test(text)) input.step = '1';
  if (kind === 'number') input.step = 'any';
  input.value = text;
  return input.value === text;
}

const HAS_IT = 'This note already has it.';

/** A field typed in where the properties stand: Enter and Escape do `keys`' enter and escape, and no key or press goes past it to the row. */
function keepKeys(input, keys) {
  input.addEventListener('keydown', (e) => {
    const run = e.key === 'Enter' ? keys.enter : e.key === 'Escape' ? keys.escape : null;
    if (run) {
      e.preventDefault();
      run();
    }
    e.stopPropagation();
  });
  input.addEventListener('click', (e) => e.stopPropagation());
}

/** Writes one property, with an Undo that says what was done to it. */
export const setValue = (plugin, file, key, value, done = 'changed') => plugin.notes.write(file, (fm) => (fm[key] = value), { undo: `${key} ${done}.` });

/** What was typed to add a property: "name", or "name: value". */
export function parseAdded(text) {
  const t = String(text).trim();
  const at = t.indexOf(':');
  return at < 0 ? { key: t, value: '' } : { key: t.slice(0, at).trim(), value: t.slice(at + 1).trim() };
}

/** Properties as the text they are copied as: "name: value" lines, as a note's own head has them. */
export const propsText = (props) => stringifyYaml(props);

/** Text read back as properties, { name: value }, or null when it is not any. */
export function readProps(text) {
  let props = null;
  try {
    props = parseYaml(String(text || ''));
  } catch (err) {
    props = null;
  }
  return props && typeof props === 'object' && !Array.isArray(props) && Object.keys(props).length ? props : null;
}

/** Several lines of properties, as pasted: what a paste into a field gives way to. One line stays text. */
const pastedProps = (text) => (/\n\s*\S/.test(String(text).trim()) ? readProps(text) : null);

/** Takes several lines of properties pasted into an input, as `run(props)`; anything else pastes as text. */
function onPastedProps(input, run) {
  input.addEventListener('paste', (e) => {
    const props = e.clipboardData ? pastedProps(e.clipboardData.getData('text/plain')) : null;
    if (!props) return;
    e.preventDefault();
    run(props);
  });
}

/** Pastes properties onto a note, as text is pasted: one it has gives way to the pasted one. One Undo. */
export function pasteProps(plugin, file, props) {
  return plugin.notes.write(file, (fm) => Object.assign(fm, copyValue(props)), { undo: `${counted(Object.keys(props).length, 'property', 'properties')} pasted.` });
}

/** Asks for a property in a sheet, "name" or "name: value", and adds it: where the note shows no ledger to add it in. Properties pasted into its field, several lines of them, are added at once. */
export async function addProperty(plugin, file) {
  let pasted = null;
  const text = await ask(plugin.app, {
    title: 'Add a property',
    label: 'Its name, or name: value',
    placeholder: 'status: draft',
    action: 'Add',
    check: (v) => (!parseAdded(v).key ? 'It needs a name.' : parseAdded(v).key in plugin.notes.props(file) ? HAS_IT : null),
    onPaste: (t) => !!(pasted = pastedProps(t)),
  });
  if (pasted) return pasteProps(plugin, file, pasted);
  if (!text) return null;
  const { key, value } = parseAdded(text);
  return setValue(plugin, file, key, typedValue(plugin.app, key, value), 'added');
}

/**
 * Adds a property where the properties stand: a new row at the foot of the
 * ledger in `host` (made if the note has none), its name and value typed in
 * place. Names the vault uses are offered, then that property's values. Enter
 * in the name goes to the value, Enter there writes it (one Undo); "name:
 * value" in the name writes at once. Escape, or leaving it with no name, takes
 * it away. Several lines of properties pasted into it are added at once.
 */
export function addRow(plugin, host, file) {
  const open = host.querySelector('.dr-prop-new input');
  if (open) return void open.focus();
  let list = host.querySelector('.dr-ledger');
  if (!list) {
    list = termList(host);
    list.classList.add('dr-ledger');
  }
  const node = el(list, 'div', 'dr-prop dr-prop-new');
  // Each a field as the plugin draws one: a line under its text, the focus outline round it while typed in.
  const name = textInput(el(node, 'dt', 'dr-prop-name dr-field-box'), { label: 'Property name', placeholder: 'name' });
  const value = textInput(el(node, 'dd', 'dr-prop-value dr-field-box'), { label: 'Value', placeholder: 'value' });
  const why = el(node, 'dd', 'dr-prop-why');
  const has = () => plugin.notes.props(file);
  const stops = [
    suggestInto(plugin.app, name, { words: () => namesIn(plugin.app, plugin.index.markdown()).filter(([k]) => !(k in has())).map(([k]) => ({ text: k, shown: k })), picked: () => value.focus() }),
    suggestInto(plugin.app, value, { words: () => valueWords(plugin, file, name.value.trim()) }),
  ];
  let done = false;
  // Done with the keys, the focus goes back where it was (the text, where "---" was typed).
  const back = host.ownerDocument.activeElement;
  const close = (giveBack = true) => {
    if (done) return;
    done = true;
    stops.forEach((stop) => stop());
    node.remove();
    if (!list.querySelector('.dr-prop')) list.remove();
    if (giveBack && back && back !== host.ownerDocument.body && back.isConnected && typeof back.focus === 'function') back.focus();
  };
  // `leaving`: focus went elsewhere, so a name the note has already is dropped rather than asked again.
  const commit = async (leaving) => {
    const typed = name.value.includes(':') && !value.value.trim() ? parseAdded(name.value) : { key: name.value.trim(), value: value.value.trim() };
    if (!typed.key) return close(!leaving);
    if (typed.key in has()) {
      if (leaving) return close(false);
      name.setAttribute('aria-invalid', 'true');
      why.textContent = HAS_IT;
      return void name.focus();
    }
    close(!leaving);
    await setValue(plugin, file, typed.key, typedValue(plugin.app, typed.key, typed.value), 'added');
  };
  [name, value].forEach((input) => {
    keepKeys(input, {
      enter: () => (input === name && name.value.trim() && !name.value.includes(':') ? value.focus() : commit(false)),
      escape: () => close(),
    });
    input.addEventListener('input', () => {
      name.removeAttribute('aria-invalid');
      why.textContent = '';
    });
    onPastedProps(input, (props) => {
      close();
      return pasteProps(plugin, file, props);
    });
  });
  node.addEventListener('focusout', (e) => {
    if (!e.relatedTarget || !node.contains(e.relatedTarget)) setTimeout(() => !done && !node.contains(node.ownerDocument.activeElement) && commit(true), 0);
  });
  name.focus();
}

/** A property's own menu: rename it, remove it, add another in the ledger at `host` (or in a sheet). */
/** A property's menu: every action on a property that applies to it, from every feature. `host` is the ledger's head, where a property is added in place. */
export function propertyMenu(plugin, file, key, host) {
  const menu = new Menu();
  // What changes the property first, then the notes it leads to, then what takes it away (Obsidian's own order of
  // sections, not public, so behind a check; without it, the order the entries come in).
  if (typeof menu.addSections === 'function') menu.addSections(['action', 'view', 'danger']);
  addActionItems(menu, plugin.actions(), 'property', Object.assign(propertyContext(plugin, file, key), { host }));
  return menu;
}

/** Renames a property in one note, in its place among the others. */
export async function renameHere(plugin, file, key) {
  const to = await ask(plugin.app, { title: `Rename ${key}`, value: key, action: 'Rename', check: (v) => (v !== key && v in plugin.notes.props(file) ? HAS_IT : null) });
  if (!to || to === key) return null;
  return plugin.notes.write(file, (fm) => setInOrder(fm, Object.keys(fm).map((k) => [k === key ? to : k, fm[k]])), { undo: `${key} renamed to ${to}.` });
}

/** The ledger's rows: the note's own properties as written, then those of its folder's form it lacks. [{ key, present }]. */
export function ledgerKeys(plugin, file) {
  const props = plugin.notes.props(file);
  const own = Object.keys(props).map((key) => ({ key, present: true }));
  const lacks = plugin.index.form(file.parent).filter((f) => keyOf(props, f.key) === undefined).map((f) => ({ key: f.key, present: false }));
  return own.concat(lacks);
}

/** One property's row: edited where it stands, a menu of its own, red where its folder's schema says it is wrong. */
export function ledgerRow(plugin, host, file, key, value, redraw) {
  const wrong = plugin.notes.check(file, key, value);
  // A yes or no is turned where it stands, as Obsidian's own checkbox property is; anything else opens its field.
  const kind = valueKind(plugin, key, value);
  const flip = () => kind === 'checkbox' && (typeof value === 'boolean' || value == null) && setValue(plugin, file, key, value !== true).then(redraw);
  const datetime = (kind === 'date' || kind === 'datetime') && NATIVE[kind][1].test(String(value)) ? String(value) : null;
  const node = propRow(host, { name: key, value: valueShown(value), datetime, invalid: wrong, run: () => selecting(node) || flip() || editValue(plugin, node, file, key, value, redraw) });
  node.dataset.key = key;
  // A link in the value is a link: pressed, it opens what it links to (with Cmd, in a new tab); the rest of the row
  // still edits the value. It is inside the value's button, so it is no Tab stop of its own: from the keys, Alt+Enter
  // on the value opens its first link.
  const press = node.querySelector('.dr-prop-press');
  const parts = valuesOf(value);
  const first = parts.map(linkOf).find(Boolean);
  if (first) {
    const cell = clear(press);
    parts.forEach((v, i) => {
      if (i) cell.appendChild(cell.ownerDocument.createTextNode(', '));
      const to = linkOf(v);
      if (!to) return void cell.appendChild(cell.ownerDocument.createTextNode(v));
      link(cell, to.shown, (e) => {
        e.stopPropagation();
        plugin.app.workspace.openLinkText(to.to, file.path, Keymap.isModEvent(e));
      });
      // A button's content is its words to a screen reader, so the link is only drawn as one there.
      ['role', 'tabindex'].forEach((a) => cell.lastChild.removeAttribute(a));
    });
    press.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      plugin.app.workspace.openLinkText(first.to, file.path, e.metaKey || e.ctrlKey);
    }, true);
  }
  // As text is copied and pasted: on a row, ⌘C copies it, ⌘V pastes properties onto the note.
  node.addEventListener('keydown', async (e) => {
    if (e.target !== press || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    const k = e.key.toLowerCase();
    if (k !== 'c' && k !== 'v') return;
    e.preventDefault();
    e.stopPropagation();
    if (k === 'c') return void (await copyText(propsText({ [key]: value })));
    const props = readProps(await clipboardText());
    if (props) await pasteProps(plugin, file, props);
  });
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    menuSubject(propertyMenu(plugin, file, key, host.parentElement), node.ownerDocument, () => [node]).showAtMouseEvent(e);
  });
  return node;
}

/** The ledger: every property of the note as a row, then its folder's it lacks, empty; nothing at all when there are none. */
export function drawLedger(plugin, host, file, redraw) {
  const keys = ledgerKeys(plugin, file);
  if (!keys.length) return null;
  const props = plugin.notes.props(file);
  const list = termList(host);
  list.classList.add('dr-ledger');
  keys.forEach(({ key, present }) => {
    const row = ledgerRow(plugin, list, file, key, props[key], redraw);
    // A property of the folder's the note lacks: no copy of a value it has not got.
    if (!present) row.dataset.form = 'true';
  });
  // Rows selected as text are copied as properties: "name: value", a line each.
  list.addEventListener('copy', (e) => {
    const sel = list.ownerDocument.getSelection();
    if (!sel || sel.isCollapsed || !e.clipboardData || (e.target.closest && e.target.closest('input'))) return;
    const picked = Array.from(list.querySelectorAll('.dr-prop')).filter((r) => Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i)).some((range) => range.intersectsNode(r))).map((r) => r.dataset.key);
    if (!picked.length) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', propsText(Object.fromEntries(picked.map((k) => [k, props[k]]))));
  });
  return list;
}

/** Whether text is being selected in a row, so a press there is not taken for an edit. */
function selecting(node) {
  const sel = node.ownerDocument.getSelection();
  return !!sel && !sel.isCollapsed && node.contains(sel.anchorNode);
}

/** The values offered while a property is typed: those its folder uses first, most used first, then the rest of the vault's. */
export function valueWords(plugin, file, key) {
  const lower = key.toLowerCase();
  const here = (plugin.index.form(file.parent).find((f) => f.key.toLowerCase() === lower) || { values: [] }).values;
  const all = here.concat(plugin.index.values(key).map(([v]) => v).filter((v) => !here.includes(v)));
  return all.map((text) => ({ text, shown: valueShown(text) }));
}

/** Edits a value where it stands: Enter (or leaving the field) writes it, Escape leaves it as it was; a value offered and taken is written at once, or, in a list, added to it. */
function editValue(plugin, node, file, key, was, redraw) {
  const cell = node.querySelector('.dr-prop-value');
  if (!cell || cell.querySelector('input')) return;
  const input = textInput(clear(cell), { label: key, value: valueText(was) });
  let done = false;
  const list = Array.isArray(was);
  // A date, a date and time, or a number is the browser's own field, its picker open at once; the rest is offered words.
  const kind = valueKind(plugin, key, was);
  const native = nativeField(input, kind, valueText(was));
  const stop = native ? () => {} : suggestInto(plugin.app, input, { list, words: () => valueWords(plugin, file, key), picked: () => !list && finish(true) });
  const finish = async (write) => {
    if (done) return;
    done = true;
    stop();
    if (write && input.value !== valueText(was)) await setValue(plugin, file, key, blank(was) ? typedValue(plugin.app, key, input.value) : parseValue(input.value, was, kind));
    redraw();
  };
  keepKeys(input, { enter: () => finish(true), escape: () => finish(false) });
  input.addEventListener('blur', () => finish(true));
  // Several lines of properties pasted here are pasted onto the note; anything else is the value's text.
  onPastedProps(input, async (props) => {
    done = true;
    stop();
    await pasteProps(plugin, file, props);
    redraw();
  });
  input.focus();
  try {
    if (native && kind !== 'number' && typeof input.showPicker === 'function') input.showPicker();
    else input.select();
  } catch (err) { /* a picker needs the press that opened the field; without one the field is enough */ }
}
