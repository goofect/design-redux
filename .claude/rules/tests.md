---
paths:
  - "tests/**"
---

# Tests

- `tests/test_*.js`: jsdom suites, Obsidian stood in for by
  `tests/obsidian.js`. `tests/harness.js` gives a suite the whole source as
  one object (`load()`) and a vault to try it in (`world()`). `test_reset`,
  `test_design`, `test_tokens` hold the look. A stand-in can't show how
  Obsidian's own styles and editor meet the plugin's.
- `tests/obsidian/*.e2e.mjs`: the real, latest Obsidian (WebdriverIO; the
  app cached in `.obsidian-cache/`). What draws in the note's text, the
  editor or Obsidian's own regions gets an `it` here.
- Outlines are checked by what a person sees, not by what the layout code
  means: `tests/obsidian/guides.mjs` audits every guide and indent on
  screen against the outline's indentation alone, in each look, mode and
  cursor place; a list drawing change adds its shape to its notes.
- A new or changed `it` in Obsidian is run three times with no retry before
  it is committed: `for i in 1 2 3; do WDIO_RETRIES=0 npm run test:obsidian
  -- --spec tests/obsidian/x.e2e.mjs || break; done`. CI's one retry hides a
  flake; this finds it first. They run in the Linux VM (tools/vm.mjs), never
  on the author's screen; `npm run test:remote` runs them on GitHub.
- To try something in the real app before or instead of writing an `it`, use
  the `obsidian-vm` MCP server (tools/obsidian-mcp.mjs): a sandboxed Obsidian
  in the VM with a copy of the test vault and the plugin as built: `start`,
  then `note` (a note open in a mode, cursor put), `eval`, `keys` and `click`
  (each with `read` for what to check after), `dom` (what is drawn, as text:
  before a `screenshot`), `logs`; `reload` after a change.
  Without the server loaded: `node tools/obsidian-mcp.mjs <tool> '<json>'`.
  What it shows is checked; what must stay so becomes an `it`.
- A test that fails is read from its own lines (`tests/run.js` prints only
  failures, without Node's frames); rerun only the suite or spec that failed.
- A shot is looked at only when the look changed, and only through `npm run
  shot -- <name>` (the pane in front, cropped and shrunk, in
  `.claude-cache/shots/`); `ci-output/` and `tests/screenshots/` images stay
  unread. Where things stand is measured (`guides.mjs`, an `it`'s rects),
  not looked at.
