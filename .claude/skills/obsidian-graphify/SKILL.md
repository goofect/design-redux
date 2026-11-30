---
name: obsidian-graphify
description: Build or refresh the graphify graph of Obsidian's components (from a running Obsidian, no model) and join a plugin's code to it. Use to map Obsidian's internals or what a plugin touches.
---

# Obsidian's components as a graphify graph

This skill starts a real Obsidian in CI or headlessly, and extracts what makes it up:
- from the running app;
- from the app's own code;
- from the public typings.

It writes the result in [graphify](https://pypi.org/project/graphifyy/)'s own graph
format. With that graph, an AI can answer questions with `graphify query`, `explain` and
`path` instead of guessing:
- "what is `app.workspace` made of";
- "which events does the metadata cache emit";
- "where is `--tab-*` used";
- "what in Obsidian does `lists.js` depend on".

It needs no model at any step: extraction is code, and graphify's clustering and community
names run with `GRAPHIFY_BACKEND=none`.

## What it captures (Obsidian 1.15.1: 11,396 nodes, 24,453 links)

| Source | Node kinds | Relations |
| --- | --- | --- |
| **The live app** (`scripts/extract-live.js`, run inside Obsidian) | every export of `obsidian` (101 classes with 1,238 methods, 36 static methods and 15 getters, 51 functions, 7 objects); the `app` object and what it holds, lists and maps included (454 runtime objects: `app.workspace`, `app.vault.adapter`, `app.internalPlugins`, …); 180 internal classes with their 2,083 methods; all 30 core plugins (each turned on, which were on by default recorded) and the community plugins; 23 view types and 25 file extensions; 228 commands by owner; 93 events with live listeners or fired during the run, on every emitter; 116 CLI handlers; the DOM's regions, all of `body` (views inside, modals, menus, popovers, notices, and the editor's and a rendered note's parts in the throwaway vault), with each element's other classes; body classes; 68 globals; 1,979 icons; property types, settings tabs, ribbon actions, embeds, code block languages; each settings tab's rows (158: name, description, control) under its headings; the menus shown (items, sections, icons); the editor's CodeMirror view plugins | `exports`, `method`, `static_method`, `property`, `inherits`, `has`, `instance_of`, `extends_internally`, `contains`, `registers_view`, `opens_in`, `embeds`, `provides_command`, `emits`, `triggers`, `provides_cli`, `contains_dom`, `also_class`, `has_class`, `defines_global`, `has_icon`, `registers_type`, `has_tab`, `has_row`, `has_action`, `renders_code_block`, `opens_menu`, `has_item`, `in_section`, `uses_icon`, `uses_cm_extension` |
| **Developer mode** (section 10 of `extract-live.js`: the Chrome DevTools Protocol through Electron's debugger) | every live instance in memory of each public class (1,146 instances of 133 classes), so classes no path from `app` reaches are found too: the views (backlink, outline, search, tag, file explorer, …), the editor, embeds, canvas nodes, the Bases toolbar and table, suggesters named by their field (38 classes found only this way); `metadata.liveInstances` on each public class (`Setting` 343, `View` 40); the scripts, stylesheets and fonts the app loaded | `inherits`, `method`, `implements_view`, `contains_component` (a component's `_children`), `loads` |
| **The app's code** (`scripts/build-graph.mjs`, from the `.asar` the CI downloads) | 69 triggered event names; 54 settings with defaults; startup stages; URI actions; modules a plugin can `require`; 54 IPC channels; config files; storage and local storage keys; libraries; 1,227 CSS variables in 131 families; everything `app.css` styles (classes, 149 attributes such as `[data-type="pdf"]`, ids), with the variables each uses and sets, what it is styled under and the 25 `@media` / `@container` / `@supports` conditions it is styled when; the 1,160 classes `app.js` gives the elements it makes; 57 menu sections | `triggers`, `is_event`, `has_setting`, `contains`, `handles_uri`, `provides_to_plugins`, `handles_ipc`, `uses_file`, `stores_in`, `bundles`, `defines`, `styles`, `uses_css_var`, `sets_css_var`, `scoped_by`, `styled_when`, `value_of`, `creates_class`, `has_menu_section` |
| **The typings** (graphify's own code graph of `obsidian.d.ts`) | every declared class, interface and member | graphify's `contains`, `method`, `inherits`, `implements` |

How the three join:
- **Shared ids.** The live extractor uses graphify's own code ids for public classes and
  methods (`obsidian_d_workspace`, `obsidian_d_workspace_getleaf`), so the live and typed
  versions are the same node.
- **Typed or not.** Every live class, method, static method and getter carries
  `metadata.typed`. On 1.15.1, **911 live members of public classes are not in the
  typings**, and every `internal-class` and `internal-method` is untyped: internal API, worth
  knowing before using one.
- **Other ids:**
  - runtime objects: `obsidian_rt_<path>`; internal classes: `obsidian_internal_<first path>`;
  - `obsidian_core_plugin_<id>`, `obsidian_view_<type>`, `obsidian_command_<id>`;
  - `obsidian_event_<emitter>_<name>` (a live listener) and `obsidian_event_name_<name>`;
  - `obsidian_setting_<key>`, `obsidian_css_<--var>`, `obsidian_dom_<class>`,
    `obsidian_cli_<name>`;
  - `obsidian_css_attr_<name>[_<value>]`, `obsidian_css_id_<id>`, `obsidian_css_at_<condition>`;
  - `obsidian_setting_row_<tab>_<name>`, `obsidian_menu_<event>`, `obsidian_menu_item_<menu>_<title>`,
    `obsidian_menu_section_<name>`, `obsidian_cm_plugin_<what it is>`.
- **Opened by.** A DOM region, menu or modal found only while the run had something open
  carries `metadata.openedBy`: the step (`command-palette:open`, `file-menu`,
  `settings: appearance`).
- **Node metadata.** `metadata.kind` holds the node's kind. A runtime object also records
  its public class, its internal methods and its fields.

## Run it

Locally, or in any CI, with Node 20+ and Python 3.11+:

```sh
npm i --no-save @wdio/cli@9 @wdio/local-runner@9 @wdio/mocha-framework@9 \
  wdio-obsidian-service wdio-obsidian-reporter obsidian
pip install graphifyy
npx wdio run <skill>/ci/wdio.conf.mjs        # Linux without a display: xvfb-run -a npx wdio run …
GRAPHIFY_BACKEND=none node <skill>/scripts/build-graph.mjs --dts node_modules/obsidian
```

`wdio-obsidian-service` downloads Obsidian into `.obsidian-cache/`. That folder also holds
the `.asar` the builder reads. The outputs, in `obsidian-graph/`:
- `live.json`: the live extraction;
- `graph.json`: the full graph, which validates with 0 errors;
- `graphify-out/`: `GRAPH_REPORT.md`, `graph.html` and the clustered `graph.json`, with
  communities named after their hubs (`app.workspace`, `Workspace`, `--tab-*`,
  `editor: (commands)`, …).

Choose versions with environment variables:
- `OBSIDIAN_APP`: `latest` (default), `latest-beta` or `1.x.y`. `latest-beta` needs
  `OBSIDIAN_EMAIL` and `OBSIDIAN_PASSWORD` of an Insiders account with 2FA off.
- `OBSIDIAN_INSTALLER`: `latest`, `earliest` or `1.x.y`.
- `OBSIDIAN_GRAPH_DEPTH`: how deep the runtime object walk goes (default 2).

The steps:
- `ci/wdio.conf.mjs` makes a fresh vault: notes with properties, tasks and links, a note
  with every kind of Markdown (callouts, tables, math, Mermaid, footnotes, embeds), an
  image, a PDF, a sound, a canvas, a base and a templates folder, with Obsidian's own menus
  on (not the system's). It installs `ci/probe-plugin/`, which uses each registration API
  once (view, extension, code block, post-processor, editor extension and suggest, hover
  source, URI action, command, ribbon, status bar, settings tab, a file menu item).
- `ci/extract.e2e.mjs` waits for layout-ready and an empty indexing queue, then:
  - wraps `Events.trigger`, `Menu.showAtPosition` and `Modal.open`, so each event fired,
    menu shown and modal opened is recorded (the extractor puts them back);
  - turns on every core plugin (the vault is thrown away) and opens each kind of file and
    every view that needs none;
  - opens each thing that exists only while open (`TRANSIENT`: the file, files, editor and
    tab menus, link and tag suggestions, a hover preview, a notice, the command palette,
    the switcher and other modals, the find bar), and keeps a DOM snapshot of each in the
    same call, since a menu closes once the driver moves on;
  - opens Settings and visits every tab (core and plugin), keeping its rows and a snapshot;
  - puts the every-syntax note in front, runs the extractor, and writes `live.json`.
- `build-graph.mjs` also writes `coverage.json`: how many of the classes `app.js` makes and
  `app.css` styles, the events it fires and the commands it registers the live run found,
  with the first missing of each. On 1.15.1: classes made 357 of 1,160 (40 before the
  snapshots and the full DOM walk), styled 402 of 1,549, events 48 of 69, commands 188 of
  204. Read it after changing the run, to see what a change found.

In CI: `ci/obsidian-graph.yml` is a GitHub Actions workflow.
- It runs every Monday and on demand, caches Obsidian's downloads and uploads
  `obsidian-graph/` as an artifact.
- In a plugin's repository, it also links the plugin (below).
- With `publish: true`, it commits the graph to an `obsidian-graph` branch.
- Copy it to `.github/workflows/` and set `SKILL` to where this skill lives.

Without a CI, `build-graph.mjs` alone still makes the app-code and typings parts from an
installed Obsidian's `.asar`, found automatically on macOS and Linux or given with
`--asar`. `extract-live.js` also runs pasted into DevTools:
`await (async function (app, obsidian, options) { …file… })(app, require('obsidian'), {})`.
Its options: `depth` (default 2), `domDepth` (default 16), `census: false` to skip developer
mode. Pasted into a real vault, leave `content` off: it walks the classes inside notes (a tag
can be one), which only the throwaway vault should.

## Join a plugin

```sh
GRAPHIFY_BACKEND=none graphify update <plugin> --no-cluster    # the plugin's own code graph, no model
node <skill>/scripts/link-plugin.mjs --plugin <plugin> --obsidian obsidian-graph/graph.json
```

graphify gives everything a plugin imports from `obsidian` one node, `ref_obsidian`.
`link-plugin.mjs` instead reads each source file and links it to the components it uses:

| In the plugin's code | Relation | To |
| --- | --- | --- |
| `import { … } from 'obsidian'` | `uses_api` | the public class or function |
| `import * as obsidian`, `require('obsidian')` | `uses_api` | the public class or function |
| `app.x`, `app.x.y`, `app.x.y.z`, or a name given one (`const { vault } = this.app`) | `uses` | the deepest runtime object it names |
| `.on('e')`, `.off('e')` / `.trigger('e')` | `listens_to` / `triggers` | the event's name, and that emitter's event when the receiver reaches an `app` object |
| `executeCommandById('id')` | `runs_command` | the command |
| a view type it opens or finds | `uses_view` | the view type |
| `setIcon(el, 'x')`, `addRibbonIcon('x')` | `uses_icon` | the icon |
| `registerMarkdownCodeBlockProcessor('x')` | `renders_code_block` | the language |
| `getConfig('key')` | `reads_setting` | the setting |
| `getPluginById('id')` | `uses_core_plugin` | the core plugin |
| `var(--x)` in its CSS | `uses_css_var` | Obsidian's CSS variable |
| an Obsidian class in its selectors | `styles_region` | the DOM region |

The files are git's (tracked and untracked, not ignored), so copies in worktrees, test vaults
and build output stay out; any folder starting with a dot is left out too, and so are the
plugin graph's nodes from such copies. Tests and tools join only with `--all`: a test's
stand-in for Obsidian is not a use of it. Tests anywhere, and a top-level `tools/` or `scripts/`, count as tooling; `src/tools/` is code.
Each link's `source_location` is its line (graphify prints `at=src/x.js:L12`). A use the
text states (an import, a call with the name) is `EXTRACTED`. A use read from a name is
`INFERRED`: an alias, `type: 'x'`, `icon: 'x'`, or an event on an emitter it can't tell.
On Design Redux: 277 uses from 71 of its 111 files.

## Serve it while you work (MCP)

```json
{ "mcpServers": { "graph": { "command": "node", "args": ["<skill>/scripts/serve.mjs"] } } }
```

In a plugin's `.mcp.json`, `scripts/serve.mjs` runs `graphify-mcp` (needs `graphifyy[mcp]`)
on the plugin's graph joined to Obsidian's, and keeps it current. It rebuilds when the code
changed since the last build (git's commit and uncommitted changes), and again 3 s after
files change while it runs. graphify-mcp reloads the file when it changes.
- **Rebuilds take about 1.5 s:** graphify's update is incremental, then the join; the graph
  is moved into place whole, at `.claude-cache/graph/graph.json`.
- **First start:** the server is up in about 1 s on an empty graph, and the graph arrives
  about 2 s later.
- **Without `obsidian-graph/graph.json`:** it builds Obsidian's app-code and typings part
  once from the installed app. The live part needs the CI run.
- **Not clustered:** graphify's clustering merges methods that share a name across classes
  (335 nodes on 1.15.1), and these questions don't need communities.
- **Ask by file path** (`src/note/ledger.js`) when two files share a name.

On Design Redux, against grep for the same questions:

| Question | Graph tool | Graph | grep |
| --- | --- | --- | --- |
| What depends on `ledger.js`, two steps out | `affected` | 600 chars, one call | the direct importers only (88 chars); one more grep per step |
| How `ledger.js` reaches `app.metadataCache` | `shortest_path` | 171 chars | read the files in between |
| What in Obsidian `ledger.js` uses | `get_neighbors`, `relation_filter: "uses"` | 267 chars | read the file |
| Which files use `app.workspace` | `get_neighbors` | 969 chars, the same 26 files | 553 chars (paths only) |
| Who listens to `metadataCache.on('changed')` | `get_neighbors` | 173 chars | 135 chars |

The graph wins on how things connect; grep stays better for literal text. The free-text
`query_graph` returned 6,611 chars, cut to its token budget, for one question that
`get_neighbors` answered in 173: name the node instead. The server's 12 tool definitions
total 8,260 chars, and Claude Code defers them until a search needs them.

## Ask the graph

```sh
cd obsidian-graph          # or obsidian-graph/with-plugin
graphify explain "app.workspace"              # its class, children, events, and (joined) the plugin files using it
graphify path "app.vault" "alwaysUpdateLinks"  # how two components connect
graphify query "which events does the metadata cache emit?"
graphify-mcp graphify-out/graph.json          # serve it to an assistant over MCP (needs graphifyy[mcp])
```

In an assistant with the graphify skill, `/graphify` reads the same `graphify-out/`.

How to read the answers:
- **Nodes in `graphify explain`.** A node's `Source` is `obsidian-runtime` (live),
  `app.js` / `main.js` / `app.css` (the app's code) or `obsidian.d.ts` (typings).
- **Internal API.** `metadata.typed: false` marks a live class or method that isn't
  public.
- **Paths.** A path through the root node `Obsidian 1.x.y` only says both ends belong to
  Obsidian. Read the specific hops.

## Limits, and why

- **The live part holds what this vault and session created.** Every core plugin is on, but
  a community plugin's views and commands, or an event no one listens to yet, aren't live. The app's code fills in events, settings and the CLI.
- **Developer mode needs Electron's debugger** (`electron.remote`'s web contents). Without
  it, or with `census: false`, section 10 is skipped and `inventory.census.attached` is false.
  It queries only the root public classes (29 heap queries, about 16 s), skips the person's
  files and prototypes, and detaches and releases what it held when done. An instance no
  path reaches is named by what it shows: its view type, its element's class, the field a
  suggester serves, or its first fields (`{collapseAll, extraContext, sortOrder}`).
- **Internal classes are named by path** (`app.commands`, built on `Events`), because their
  own names are minified (`Mw`, `ci`). Methods and fields keep their real names.
- **The runtime walk stops at depth 2**, and two levels deeper for the main services
  (workspace, vault, metadata cache, plugins, CSS, settings, views, keymap). It follows the
  class instances in a list or map of up to 40; a longer one is sampled, one instance of
  each class (`metadata["<field>.sampled"]`). The person's data is counted, never listed: a
  file or folder, anything keyed by a path, a file name or a content hash, the caches, the
  hotkeys and each settings row (the rows section 12 reads come from the DOM of the
  throwaway vault's Settings).
- **The trace starts after layout-ready**, so events fired while the app starts aren't
  recorded; a class that overrides `trigger` without calling `Events`' own isn't either.
- **The DOM regions are what the run opened.** `coverage.json` names the classes the app's
  code makes that no step showed (most are states, mobile, and rarer modals and views).
- **Community names without a model can take two passes.** The first `cluster-only` may save
  "Community N" placeholders; the second names each after its hub. Both scripts run two, and
  clear the last clustering first (graphify refuses a graph that lost nodes).
- **The plugin linking reads source text.** It finds direct uses and the names a file
  gives `app` objects, so a call through a helper, a parameter or a computed name is not
  linked.
- **A CSS rule's variables go to what it styles**, its selector's last compound with a class
  (`.a .b`: `.b`, scoped_by `.a`), else with an id, else an attribute, not to every class in
  the selector. A nested CSS rule counts as its own rule. A link's
  `source_location` is the selector; a variable set only under a scope lists its selectors
  in `selectors`.
- **graphify's `graph.html` loads vis-network from unpkg**, so it needs the network to
  render. Above 5,000 nodes the scripts pass `--no-viz`, so the full graph has no
  `graph.html`: query it, or serve it over MCP.

## Pitfalls already solved here, in case you change the scripts

- **The heap returns instances in a different order each run.** Classes the census names by
  what an instance shows can read alike (several suggesters are `{isOpen, win, app}`), and
  the first met took the plain id. The census sorts instances by minified class name, methods
  and that name first, so two runs give the same graph, byte for byte.
- **WebDriver's script timeout is 30 s by default**; the census takes longer, so
  `extract.e2e.mjs` sets it to 10 minutes, and the mocha timeout matches.
- **WebDriver's result serialisation loses values in a large object.** The extractor
  returns a JSON string, parsed in Node.
- **Every `Events` object keeps its listeners in `_`.** The path `app.commands._`
  normalises to the same id as `app.commands`. The walk skips `_` (listeners are read
  separately), and ids are made unique per path.
- **`app.cli.handlers` is a `Map`.**
- **Running Obsidian's own executable as root needs `--no-sandbox`**, and a container's
  small `/dev/shm` needs `--disable-dev-shm-usage`. `ci/wdio.conf.mjs` sets the second.
- **macOS shows Obsidian's menus as native ones by default**, which have no DOM; the vault's
  `app.json` sets `nativeMenus: false`.
- **The settings defaults are read by evaluating the object literal around
  `alwaysUpdateLinks:` in `app.js`.** If a future version breaks that, the builder skips
  the defaults and says so; it doesn't stop.

## Files

- `scripts/extract-live.js`: the live extractor (runs inside Obsidian, so it stands alone):
  one function per section, run in order at the bottom; section 10 is developer mode.
- `scripts/build-graph.mjs`: live + app code + typings into `graph.json`, then clusters it;
  one function per part of the app's code.
- `scripts/link-plugin.mjs`: joins a plugin's code graph to Obsidian's.
- `scripts/graph.mjs`: what the Node scripts share: graphify's ids, the graph, clustering.
- `scripts/serve.mjs`: serves a plugin's joined graph over MCP and keeps it current.
- `ci/wdio.conf.mjs`, `ci/extract.e2e.mjs`: the real Obsidian, and the run (each step that
  makes components exist is a named function).
- `ci/probe-plugin/`: the plugin that uses each registration API once.
- `ci/obsidian-graph.yml`: the GitHub Actions workflow.

The full skill folder is in the Design Redux repository at
`.claude/skills/obsidian-graphify/` (github.com/goofect/design-redux). The `obsidian-api`
skill explains what the components do; this one maps them.
