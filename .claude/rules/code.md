---
paths:
  - "src/**/*.js"
  - "build.mjs"
---

# Code layout

- `src/<area>/name.js`, ES modules, in layers: `core`, `ui`, then the
  features by place (`library`, `note`, `maps`, `tools`, `backup`), then
  `plugin`. A module imports from its own area and those below; feature
  areas don't import each other. `build.mjs` bundles it and refuses what
  breaks the layers.
- Core services: `plugin.notes` (properties and text), `plugin.files`,
  `plugin.index` (screens read it, never the vault), `plugin.selection`.
  Notes are never rewritten by an upgrade.
- No module over 400 lines; `src/main.js` exports the plugin. The build
  refuses a module over 400 lines, one in no area, one nothing imports, an
  import up or across the layers, and a name exported by two modules.
- The backup's sign-in apps come from the environment at build
  (`DR_GOOGLE_CLIENT_ID`, `DR_GOOGLE_CLIENT_SECRET`, `DR_ONEDRIVE_CLIENT_ID`;
  the repo's secrets for a release); a service with no id is left out.
- A feature is a `class X extends Feature` (`core/feature.js`): `register()`
  once, `enable()` and `disable()` safe to repeat, and everything it adds
  goes through `this.add(...)` so `disable()` takes it all away. `X.key` is
  the setting that turns it on. Features are listed once, in
  `plugin/features.js`. A feature that only adds commands has no switch.
- What a feature can do is written once, in `actions()`: `{ id, name, glyph,
  on, when, run }`. `on` says what it acts on (app, note, file, editor,
  folder). Commands and menu entries are both made from that list
  (`core/actions.js`). Command ids are the old plugin's: hotkeys hang on
  them, and `tests/test_contract.js` holds every kept id. A command that
  goes is removed, never kept as a stub that does nothing.
- Menu entries need a section (`setSection('action')` and so on).
- Settings: `core/settings.js` holds every key and its default. A key that
  holds paths is in `PATH_KEYED`, so it follows renames and deletes. An
  older `data.json` is converted once by `core/migrate.js` and saved: every
  old key is read, migrated, or listed there as retired with why, and a
  retired key's value is dropped, never kept unread. Settings code uses
  `containerEl.ownerDocument` (Settings opens in a window of its own).
- `plugin.notes.write(file, change)` returns an undo that keeps later edits;
  `editText(file, change)` is one read-and-write. `processFrontMatter` only
  in `core/notes.js`. `plugin.index` has the links too (`linkMaps()`,
  `unresolved()`).
- No `scope` field on a `Modal`. A `MutationObserver` is scoped to one
  container, debounced, and its line marked `// scoped`.
- How files connect: the `graph` MCP server (`.mcp.json`) answers in one call what
  imports or depends on a file (`affected`), what in Obsidian it uses (`get_neighbors`,
  `relation_filter: "uses"`), who uses an Obsidian part (`get_neighbors "app.workspace"`)
  and the path between two (`shortest_path`). It rebuilds itself as files change.
  Literal text is still grep's; its free-text `query_graph` returns too much.
- Finding a module: `modules` (the `symbols` server, or `node tools/symbols.mjs
  modules src/note`) lists each with its header's title.
- Reading a module: the `symbols` MCP server (`tools/symbols.mjs`) gives its
  `outline` (each function, class member and constant with its lines), then
  `read_symbol` reads one. A whole read of a `src/` module over 80 lines is
  refused (`guard.mjs`); a line range is fine.
