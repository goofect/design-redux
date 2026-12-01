# Design Redux

An Obsidian plugin that turns the vault into a library: the folders as a tree
in the left sidebar, the index and a folder's notes as lists in the page, a
note head (its path, title and properties as a ledger), what links to it,
and pages, property tools, and a one-way
backup of the vault to Google Drive or OneDrive (the only thing that goes
on the network).
One look, reduced and raw, a catalogue site's: names as written and small
capital labels in the interface font, black, white and one grey, space instead of lines, and
Obsidian's chrome hidden. Desktop only.

This file is the only design document: the principles below are the
design, the look's values are in `styles/00-tokens.css`, and the tests hold
what a machine can check. Don't add a docs folder or a design document: a
principle that changes is changed here. How-to for agents is split by where
it applies, never restating a principle: `.claude/rules/` (code, screens and
styles, tests; loaded when those files are touched), `.claude/skills/`
(releasing), `.claude/hooks/guard.mjs` (the bans a machine can hold).
The old plugin (`legacy/`) is gone from the tree; to learn what a feature
did, read it in git history (before 4.0.4). Never build or copy it.

## Principles

The author's own, from a catalogue site's six rules and a screenshot of two
framed panes. They are law for how the plugin looks and how quiet it is, not
a cap on what it can do: a new ability is welcome when it lives in the
person's text, the keys, the command palette or Obsidian's menus, and the
screen at rest shows nothing more. When a principle is in doubt, take
something away.

1. **Subtract until it breaks.** No feature, control, setting, glyph, label
   or line that the screen works without. A feature that only adds commands
   has no switch. When asked to change something, see first whether taking
   it away serves; when something is missing, build it so it adds nothing
   to look at.
2. **An inventory, not a showcase.** A collection is one list, like a
   stock sheet: names in rows, parted by space. No grid of cards, no
   images, no counts, no numbers, no decoration that carries nothing.
3. **One job per pane.** The sidebar is a level of folders with one open:
   the one in front in the page (a folder's page, or the open note's
   folder) until another is opened there. The folders before it, it in
   ink, its list in a box of its own that scrolls while they stay (its
   folders, its pinned notes, then its notes under their first letter,
   kept at the top as they scroll), the folders after; ".." over them up a
   level. A folder's name pressed goes inside it: it alone, its name at the
   top, its list the whole sidebar, a note of its own opened staying
   there; pressed again, out to its level. → goes in, ← out. A folder's title is its first pinned note's name. A letter
   typed filters the list; nothing else.
   Notes stand in a catalogue's order (unless another is chosen): coded
   ones first by their code, the rest by name, dates newest first. The
   vault's page is the index: its folders side by side, each its name
   over its notes. A
   folder's page is its path, then only the notes directly in it; its
   subfolders live in the tree. Where notes have a code, it stands before
   each name, grey, as a catalogue's. Search fills the sidebar, each
   match with its line. A note shows its path and title on one line, under
   them its properties as a ledger (rows, name grey, value ink, edited
   where they stand), its text, headings at the body's size, and at its
   foot its linked mentions, each with the line that links, the unlinked
   folded under them. The ledger is the one place properties are shown:
   the note's own as written, then those of its folder's form it lacks,
   empty, to fill. A folder's form is what most of its notes have, learned
   from them, never set: no schema, default, rule or list to keep. All that
   can be done to a property, here or everywhere, is on its row's menu.
   Obsidian's own properties block is hidden, and nothing returns the
   right sidebar.
4. **Names as written, labels like a catalogue's codes.** One face, the
   person's interface font, at 13px for everything the plugin draws. A
   label the plugin writes (a property's name, a section's) is in
   capitals, a little apart, regular weight; never bold, never bigger. A
   name (a folder's, a note's, the path, a tab's) and the person's own
   words (a note's text, a property's value) stay as written. It must read
   as a catalogue site, never as a terminal.
5. **Black, white, one grey.** Following Obsidian's mode: white ground and
   black ink, or the inverse. Grey is what is not here (FEMALE beside MALE):
   the folders not open, the path above. The only other colour is red for an
   error, with its words. Colour in the person's content is theirs.
6. **No lines, no boxes: space.** No frame round a pane, no rule under a
   head, no rule between rows, no box round a word. Panes, heads and rows are
   parted by space alone. Nothing has a border (but a field's line), a
   radius, a shadow or a blur. A folder's page has no head: its path is it.
   The palette and a sheet are a page of their own on the bare ground; a
   scrollbar shows only under the pointer.
7. **Say it with characters before glyphs.** A folder that holds more ends in
   a slash ("Politics/"). Where a word or a character will do, no icon. The
   plugin's few glyphs are for tools that have no plain word (a map's fit,
   zoom, fold). A menu is words on the ground, no frame, its groups parted
   by space; each of the plugin's entries still carries an icon from
   Obsidian's own set, as Obsidian's entries do, which the look hides; kin
   go under one entry that opens them (HTML, Table, Properties, Share), so
   a menu stays short. While a menu is open, everything but the thing it
   is open on is grey.
8. **No buttons at rest.** The library's panes show none, and the sidebar
   has no head; Obsidian's settings are Cmd-, and the palette's. Everything
   else is in the command palette and Obsidian's own menus. Search is a
   command, not a field.
9. **One cue per state.** Hover underlines. Focus is a 2px ink outline. Open
   or picked is black where its list is grey (in the tree, the path, the
   palette), or underlined where its list is black. Disabled is grey, with
   the words why under it. No fills.
10. **The panes are the whole window.** With the look on, Obsidian's chrome
    goes: the right sidebar and the sidebar's tab for good; the ribbon,
    the tab bar, the status bar, view headers and panes' toolbars until a
    command brings each back. Every first line stands six units down. The
    tab bar, brought back, is a row of names over the note's column: grey,
    the one in front ink and underlined, each as wide as its name; no box,
    icon, close button or +. The look off puts it all back; one command
    turns it off and on. Hide, never move or remove Obsidian's own nodes.
11. **Fast and still.** No motion, no transitions, no carousels; draw from
    the index, never walk the vault for a screen; one redraw for many
    changes.

## The code

- `src/<area>/name.js`, ES modules in layers; `.claude/rules/code.md` has
  the layout and the core services. `main.js` and `styles.css` are built
  (`npm run build`), not committed.
- Hard bans: no regex lookbehind, no `innerHTML`, no `!important`, no inline
  style but script-set geometry. JS never moves, clones or removes
  Obsidian's own DOM nodes (a post-processor may rebuild rendered text).
  Obsidian's unofficial internals only behind `typeof` checks.
- `manifest.json`, `versions.json`: never edit versions by hand. `README.md`:
  don't update unless asked.

## Working here

- The smallest complete change. Report changed files and tests run, briefly.
- Bring a better idea when you see one: say it in a line; build it when it
  is small and keeps the principles; ask first when it is big.
- Test in rising order: `node tests/run.js <suite>` while working, `npm
  run check` once at the end (`-- --screenshots` when the look changed,
  `-- --obsidian` when it meets Obsidian's DOM, styles or editor; one spec:
  `npm run test:obsidian -- --spec tests/obsidian/x.e2e.mjs`). Obsidian runs
  in a Linux VM on its own virtual screen (tools/vm.mjs), never on the
  author's. `npm run digest` says what changed without the diff.
  Never use the author's vault or Obsidian settings to try something.
- Commit locally; push only when the author asks, with `npm run push`.
  A push to main releases (the `release-ci` skill).
- Keep usage down: grep before reading, read the lines needed, long output
  through `tail`. Two tries at the same failure, then stop and report what
  was seen, not a third guess. A long task keeps `.claude-cache/checkpoint.md` current.
- Replies to the author: short, plain.
