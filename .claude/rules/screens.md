---
paths:
  - "src/ui/**"
  - "src/library/**"
  - "src/note/**"
  - "src/maps/**"
  - "src/tools/**"
  - "src/plugin/**"
  - "styles/**"
  - "assets/icons/**"
  - "tools/specimen/**"
  - "tests/obsidian/**"
---

# Screens, styles and glyphs

- A screen is built only from the shared pieces in `src/ui/` (button, row,
  head, segments, field, sheet, say-so) and the plugin's glyphs
  (`glyph(el, name)`). State is the element's ARIA attribute; the styles
  read nothing else. The pieces draw what things are: a list a `ul` of
  `li`, the properties a `dl` (a date a `time`), a pane's or section's title
  a heading, a group that folds a `details`, a sheet a modal `dialog` (a
  `header` with its title, a `footer` of buttons), the sidebar a `nav`, the
  library's page `main`, a note's head a `header`, search a `search`. A
  region is named by `nameRegion`, never an `aria-label`, over which
  Obsidian draws a tooltip.
- The look: `body.dr-active` and a `dr-region-<name>` class a region, added
  to every window by `Appearance` and removed on unload. Rules on Obsidian's
  own DOM are gated by both and listed in the selector map at the top of
  the part they are in. The plugin's own `dr-` classes are not gated.
- `styles/NN-name.css`, joined in name order, the order the cascade: 00
  tokens, 01 the map onto Obsidian's variables, 10–29 shared components,
  30–39 the plugin's places, 40–59 Obsidian's own regions, 60+ features.
  The first comment of each part says what it holds.
- Hover styles only inside `@media (any-hover: hover)`. The only inline
  style is geometry a script must set (`--dr-size`, positions on a map, an
  editor line's hang).
- Obsidian's own styles outweigh a plain `dr-` class: `.markdown-source-view
  .mod-cm6 .cm-line` zeroes every editor line's padding, and Obsidian puts
  an inline style on indented lines. Before styling an element Obsidian
  draws, read what it sets: `app.css` is in
  `~/Library/Application Support/obsidian/obsidian-<version>.asar`. An
  editor line's style is beaten only by a line decoration's.
- Glyphs: `assets/icons/actions/*.svg`, one file each, bundled as `dr:icons`,
  held to the icon grammar by `tests/test_glyphs.js`. A plugin control never
  shows one of Obsidian's icons. A menu entry is no control of the plugin's:
  it is Obsidian's, and has an icon from Obsidian's set (an action's `icon`,
  a group's in `GROUP_ICONS`); `app.e2e.mjs` checks every entry draws one.
- `tests/_specimen.html` (`npm run specimen`, not committed) shows every
  glyph, component and screen; `npm run screenshots` compares it with the
  approved images. A new screen is added to it (`tools/specimen/`).
- Words the plugin writes (commands, menu entries, notices, a sheet's
  buttons) name what the person gets, not how the code does it; a command
  starts with its verb, and its notice uses the same word done ("Back up
  now" → "Backed up"). An error says what failed and what to do, in
  words, never a code. Anything a drag does has a command or a menu entry.
- Every control of the plugin's has a name, is reached by the keys, and is
  24 by 24 or 24 apart: `tests/obsidian/access.mjs` measures it on screen.
  A new screen is added to that `it` in `app.e2e.mjs`.
