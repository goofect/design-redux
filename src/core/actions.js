/* ------------------------------------------------------------------ */
/* Actions: what can be done, written once                             */
/*                                                                     */
/* A feature lists what it can do as { id, name, on, when(ctx),        */
/* disabled(ctx), run(ctx), menu, section }. `disabled` says why it    */
/* can't be done here: the palette leaves it out, a menu shows it grey */
/* with the words why under it. `on` says what it acts on, and so where */
/* it is offered:                                                      */
/*   app     nothing in particular: ctx {}                             */
/*   note    the note open: { file }                                   */
/*   file    the file open, of any kind: { file }                      */
/*   editor  the note being written in: { file, editor, view }         */
/*   folder  the folder open or picked, or the open note's: { folder } */
/*   property one of a note's properties, its row in the ledger (from  */
/*           the palette, the row the keys are on): { file, key,       */
/*           value, present (the note has it, not only its folder) }   */
/* Commands are made from the list (the id is the old plugin's: a      */
/* hotkey hangs on it), and so are the entries of a menu of that       */
/* thing. `menu: false` keeps one off menus; `palette: false` off the  */
/* command palette. In a menu an entry has its words and an `icon`     */
/* (Obsidian's own set, as its own entries have), and the actions of   */
/* one `group` are one entry that opens them, with the group's icon.   */
/* ------------------------------------------------------------------ */

import { MarkdownView, TFile, TFolder } from 'obsidian';

/** What an action of each kind acts on right now, or null when there is nothing of that kind. */
export const ACTION_CONTEXTS = {
  app: () => ({}),
  note: (plugin) => {
    const file = plugin.app.workspace.getActiveFile();
    return file instanceof TFile && file.extension === 'md' ? { file } : null;
  },
  file: (plugin) => {
    const file = plugin.app.workspace.getActiveFile();
    return file instanceof TFile ? { file } : null;
  },
  editor: (plugin) => {
    const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || !view.editor || (typeof view.getMode === 'function' && view.getMode() !== 'source')) return null;
    return { file: view.file, editor: view.editor, view };
  },
  folder: (plugin) => {
    const folder = plugin.currentFolder ? plugin.currentFolder() : null;
    return folder instanceof TFolder ? { folder } : null;
  },
  property: (plugin) => {
    const file = plugin.app.workspace.getActiveFile();
    const at = activeWindow.document.activeElement;
    const row = at && at.closest ? at.closest('.dr-note-head .dr-prop[data-key]') : null;
    return row && file instanceof TFile ? propertyContext(plugin, file, row.dataset.key) : null;
  },
};

/** A property of a note as an action acts on it. */
export function propertyContext(plugin, file, key) {
  const props = plugin.notes.props(file);
  return { file, key, value: props[key], present: key in props };
}

/** The context an action would run in from the palette, or null. */
export function actionContext(plugin, action) {
  const find = ACTION_CONTEXTS[action.on || 'app'];
  const ctx = find ? find(plugin) : null;
  return ctx ? Object.assign(ctx, { from: 'palette' }) : null;
}

/** Whether an action applies to a context. */
export function applies(action, ctx) {
  return !!ctx && (!action.when || !!action.when(ctx));
}

/** An action as one of Obsidian's commands. */
export function actionCommand(plugin, action) {
  return {
    id: action.id,
    name: action.name,
    ...(action.hotkeys ? { hotkeys: action.hotkeys } : {}),
    checkCallback: (checking) => {
      const ctx = actionContext(plugin, action);
      if (!applies(action, ctx) || (action.disabled && action.disabled(ctx))) return false;
      if (!checking) action.run(ctx);
      return true;
    },
  };
}

/** An entry's words over the words that say why it can't be done here, as one title. */
function twoLines(title, why) {
  const words = activeDocument.createDocumentFragment();
  [title, why].forEach((text, i) => {
    if (i) words.appendChild(activeDocument.createElement('br'));
    words.appendChild(activeDocument.createTextNode(text));
  });
  return words;
}

/** A menu entry's own menu, where Obsidian gives one (not public, so behind a check); null where it doesn't. */
export function submenu(item) {
  return typeof item.setSubmenu === 'function' ? item.setSubmenu() : null;
}

// The icon of an entry that opens a group's actions.
export const GROUP_ICONS = { Properties: 'list', 'Open as': 'layout-grid', Share: 'share', HTML: 'code-xml', Table: 'table', Type: 'shapes' };

/**
 * Adds to a menu the actions that act on `on` and apply to `ctx`. Actions of
 * one `group` ("Properties") are fused into one entry that opens them; where
 * there is no such entry, they stand in the menu, the group's name before
 * each. Returns how many actions.
 */
export function addActionItems(menu, actions, on, ctx, section = 'action') {
  const apply = actions.filter((a) => (a.on || 'app') === on && a.menu !== false && !(a.feature && a.feature.on === false) && applies(a, ctx));
  const dress = (item, action, before = '') => {
    const title = before + (typeof action.menu === 'string' ? action.menu : action.name);
    const why = action.disabled ? action.disabled(ctx) : null;
    item.setTitle(why ? twoLines(title, why) : title).setSection(action.section || section);
    if (why && typeof item.setDisabled === 'function') item.setDisabled(true);
    if (action.icon) item.setIcon(action.icon);
    if (action.danger && typeof item.setWarning === 'function') item.setWarning(true);
    if (action.checked && typeof item.setChecked === 'function') item.setChecked(!!action.checked(ctx));
    item.onClick(() => action.run(Object.assign({ from: 'menu' }, ctx)));
  };
  const fused = new Set();
  apply.forEach((action) => {
    // A group's actions in their `rank` (what adds, then what changes, then the rest), else as listed.
    const kin = action.group ? apply.filter((a) => a.group === action.group).map((a, i) => [a, i]).sort((x, y) => ((x[0].rank || 99) - (y[0].rank || 99)) || x[1] - y[1]).map(([a]) => a) : [];
    if (kin.length < 2) return void menu.addItem((item) => dress(item, action));
    if (fused.has(action.group)) return;
    fused.add(action.group);
    let sub = null;
    menu.addItem((item) => {
      item.setTitle(action.group).setSection(action.section || section);
      if (GROUP_ICONS[action.group]) item.setIcon(GROUP_ICONS[action.group]);
      sub = submenu(item);
      if (!sub) dress(item, kin[0], `${action.group}: `);
    });
    (sub ? kin : kin.slice(1)).forEach((a) => (sub || menu).addItem((item) => dress(item, a, sub ? '' : `${action.group}: `)));
  });
  return apply.length;
}
