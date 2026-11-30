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
- The Obsidian specs run on GitHub, never on the author's screen: commit,
  then `npm run test:remote` (the commit on the branch test-run; nothing is
  released). A test CI lists as flaky (passed only on its retry) is a
  failure: a new or changed `it` is fixed until it passes on its first try.
- A test that fails is read from its own lines (`tests/run.js` prints only
  failures, without Node's frames); rerun only the suite or spec that failed.
- A shot is looked at only when the look changed, and only through `npm run
  shot -- <name>` (the pane in front, cropped and shrunk, in
  `.claude-cache/shots/`); `ci-output/` and `tests/screenshots/` images stay
  unread. Where things stand is measured (`guides.mjs`, an `it`'s rects),
  not looked at.
