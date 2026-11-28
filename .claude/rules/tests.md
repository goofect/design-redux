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
