/* ------------------------------------------------------------------ */
/* Settings: every key the plugin keeps in data.json, and its default  */
/*                                                                     */
/* The names are the old plugin's wherever the thing is still there,   */
/* so a vault's data.json opens with nothing to redo (core/migrate.js  */
/* converts it once). A key that is keyed by a path, or holds paths,   */
/* is listed below so it follows a rename and a delete.                */
/* ------------------------------------------------------------------ */

/** The regions of the look, each with a body class and a setting of its own. */
export const REGIONS = ['chrome', 'sidebars', 'editor', 'overlays', 'canvas', 'graph', 'icons', 'workspace'];

/** The regions that are Obsidian's own: off when the look is kept to what the plugin draws. */
export const OBSIDIAN_REGIONS = ['chrome', 'sidebars', 'editor', 'overlays', 'canvas', 'graph', 'icons'];

/** Marks a data.json this plugin wrote; the old plugin's stopped at 34. Each step past 100 is one change of a default, made once (core/migrate.js). */
export const SETTINGS_VERSION = 113;

/** A data.json marked lower is the old plugin's, converted once. */
export const REWRITE_VERSION = 100;

export const DEFAULTS = {
  settingsVersion: SETTINGS_VERSION,

  // The look
  look: 'redux', // 'theme' leaves the window to the person's theme
  lookScope: 'plugin', // 'window': Obsidian's own regions restyled too; 'plugin': the palette and the bare workspace only
  lookShown: [], // the parts the look hides that were brought back: ribbon, tabs, status, header, toolbars
  font: 'interface', // 'monospace': the plugin's words in the person's monospace font

  // The library
  library: true,
  newTabIndex: false, // a new, empty tab shows the index
  defaultSort: 'name',
  albumSorts: {}, // by folder path: the order chosen there
  albumOrders: {}, // by folder path: { names: [...] }, the person's own order
  pinOrder: [],
  recentSearches: [],

  // Folders as collections
  albums: {}, // by folder path: { includes, related, featured }
  smartAlbumList: [],

  // The note
  notePage: true,
  notePages: true,
  pagesOpen: {}, // by note path: the page left open
  htmlParts: [], // the person's own parts for Add HTML…: { name, markup }

  // Properties: by folder path, the one shown before each note's name in its lists
  besideNames: {},

  // The graph
  graphFilters: {},
  graphRouting: {},
  graphRouteProperty: 'parent',

  // Obsidian's menus
};

/** Settings whose keys are paths: a rename moves the key, a delete drops it. */
export const PATH_KEYED = ['albums', 'albumSorts', 'albumOrders', 'besideNames', 'pagesOpen'];

/** `path` after `from` became `to`: itself, or moved with the folder it was under. */
export function movedPath(path, from, to) {
  if (path === from) return to;
  return String(path).startsWith(`${from}/`) ? to + String(path).slice(from.length) : path;
}

/** The folder a path is in, '/' at the vault's root (the key of `albumOrders`). */
const folderOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '/');

/**
 * Every path the settings hold, put through `to`: a path it returns is kept there, null drops it.
 * Changes `settings` in place; returns whether anything changed.
 */
function remapPaths(settings, to) {
  let changed = false;
  PATH_KEYED.forEach((key) => {
    const kept = settings[key] || {};
    const entries = Object.keys(kept).map((p) => [p, to(p)]);
    if (entries.every(([p, q]) => p === q)) return;
    settings[key] = Object.fromEntries(entries.filter(([, q]) => q !== null).map(([p, q]) => [q, kept[p]]));
    changed = true;
  });
  const lists = [[settings, 'pinOrder']].concat(Object.values(settings.albums || {}).flatMap((a) => ['includes', 'related', 'featured'].map((f) => [a, f])));
  lists.forEach(([holder, field]) => {
    const list = holder && holder[field];
    if (!Array.isArray(list)) return;
    const moved = list.map(to);
    if (moved.every((p, i) => p === list[i])) return;
    holder[field] = moved.filter((p) => p !== null);
    changed = true;
  });
  return changed;
}

/** A note's name in its folder's own order, renamed (`newName`) or taken out (none). Returns whether it was there. */
function reorderName(settings, path, newName) {
  const order = (settings.albumOrders || {})[folderOf(path)];
  const name = path.split('/').pop();
  if (!order || !Array.isArray(order.names) || !order.names.includes(name)) return false;
  order.names = newName ? order.names.map((n) => (n === name ? newName : n)) : order.names.filter((n) => n !== name);
  return true;
}

/**
 * The settings after a file or folder moved from `from` to `to`. Changes
 * `settings` in place; returns whether anything changed.
 */
export function followRename(settings, from, to, isFolder) {
  let changed = remapPaths(settings, (p) => movedPath(p, from, to));
  // A note keeps its place in its folder's own order when renamed there, and leaves it when moved away.
  if (!isFolder) changed = reorderName(settings, from, folderOf(from) === folderOf(to) && to.split('/').pop()) || changed;
  return changed;
}

/** The settings after a file or folder at `gone` was deleted. Changes `settings` in place; returns whether anything changed. */
export function followDelete(settings, gone) {
  const changed = remapPaths(settings, (p) => (p === gone || String(p).startsWith(`${gone}/`) ? null : p));
  return reorderName(settings, gone) || changed;
}
