/*
 * The library: two panes. The sidebar has no head and holds the vault's
 * folders as a tree (a slash after one that holds more; a name shows the
 * folder in the page, and the tree unfolds to it and shows its notes, as it
 * does to an open note's folder); a folder's page holds the path to it and
 * its notes; the vault's page is the index. No buttons at rest;
 * search is a command. Worked from the keys; a vault of 2,000 notes drawn
 * at once.
 */
const assert = require('assert');
const { load, world, suite, settle, obsidian, front } = require('./harness.js');

const dr = load();
const check = suite('library');
const key = (el, k, more = {}) => el.dispatchEvent(new window.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, more)));
const VAULT = {
  'Inbox/Scrap.md': 'x',
  'Logic/Logic.md': '---\ncover: \n---\nAbout logic.',
  'Logic/Truth tables.md': `# What a table shows\n\n## Building one\n\n${'word '.repeat(900)}`,
  'Logic/Validity.md': 'short',
  'Logic/Week 10.md': '', 'Logic/Week 2.md': '',
  'Logic/Sets/Problem set 1.md': '',
  'Reading/Hume.md': '---\nstatus: draft\ndomain: epistemology\n---\n# Of miracles\n',
  'Empty/.keep': '',
  'Loose.md': '',
};
const sidebar = (w) => w.app.workspace.getLeavesOfType('design-redux-library')[0].view.screen;
const paths = (root, sel) => Array.from(root.querySelectorAll(sel)).map((n) => n.dataset.path);
// A control: what a person presses or types in that isn't the content itself (a row, a cell, a link).
const controls = (root) => Array.from(root.querySelectorAll('.dr-icon-button, .dr-button, input, select, .checkbox-container, .dr-chip[role]'));

(async () => {
  const library = (w) => w.plugin.features.find((f) => f.constructor.name === 'Library');
  const page = async (w, folder) => (await library(w).browse(folder)).view.screen;

  await check('a property changed leaves the tree and a folder\'s page as they are: only search and filters read properties', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    const p = await page(w, w.app.vault.getAbstractFileByPath('Logic'));
    assert.strictEqual(p.host.querySelector('.dr-pane').tagName, 'MAIN', 'the library\'s page is not its main matter');
    const [tree, list] = [s.host.firstChild, p.host.firstChild];
    w.app.workspace.trigger('design-redux:props', w.app.vault.getMarkdownFiles()[0]);
    await settle();
    assert.ok(s.host.firstChild === tree && p.host.firstChild === list, 'a property change drew the tree or a folder page again');
    w.app.workspace.trigger('design-redux:vault');
    await settle();
    assert.ok(s.host.firstChild !== tree, 'a change to the vault should still draw the tree again');
  });

  await check('the sidebar at the vault\'s top: no head, its name, its folders (a slash after each), then its own notes under their first letter; no glyph, no control', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    assert.ok(!s.host.querySelector('.dr-head'), 'a head over the sidebar');
    const pane = s.host.querySelector('.dr-pane');
    assert.deepStrictEqual([pane.tagName, pane.hasAttribute('aria-label'), w.doc.getElementById(pane.getAttribute('aria-labelledby')).textContent], ['NAV', false, 'Library']);
    assert.ok(!s.host.querySelector('.dr-side-up, .dr-side-open'), 'a way up, or a folder open, at the top');
    assert.deepStrictEqual(paths(s.host, '.dr-side-list .dr-row'), ['Inbox', 'Logic', 'Reading', 'Loose.md']);
    assert.deepStrictEqual(Array.from(s.host.querySelectorAll('.dr-side-list .dr-row-name')).map((n) => n.textContent), ['Inbox/', 'Logic/', 'Reading/', 'Loose']);
    assert.deepStrictEqual(Array.from(s.host.querySelectorAll('.dr-side-letter')).map((l) => l.textContent), ['L']);
    assert.ok(!s.host.querySelector('svg'), 'a glyph in the sidebar');
    assert.deepStrictEqual(controls(s.host), []);
  });

  await check('a note open: the folders of its level, its own open in ink and its list in a box under it, its notes under their letters, the open one marked; a folder pressed goes inside it, pressed again out; ".." up a level; → in, ← out', async () => {
    const w = await world(Object.assign({}, VAULT, { 'Reading/Austen.md': '', 'Reading/Hobbes.md': '', 'Reading/Zeno.md': '' }));
    const s = sidebar(w);
    w.plugin.settings.pinOrder = ['Reading/Zeno.md'];
    await w.app.workspace.getLeaf().openFile(w.file('Reading/Hume.md'));
    await settle();
    const words = (sel) => Array.from(s.host.querySelectorAll(sel)).map((n) => n.textContent);
    assert.deepStrictEqual([words('.dr-side-before .dr-row-name'), words('.dr-side-open .dr-row-name'), words('.dr-side-after .dr-row-name')], [['Inbox/', 'Logic/'], ['Reading/'], []]);
    assert.strictEqual(s.host.querySelector('.dr-side-open').getAttribute('aria-expanded'), 'true');
    assert.ok(!s.host.querySelector('.dr-side-up'), '".." over the vault\'s own folders');
    assert.deepStrictEqual(paths(s.host, '.dr-side-box .dr-row'), ['Reading/Zeno.md', 'Reading/Austen.md', 'Reading/Hobbes.md', 'Reading/Hume.md'], 'the pinned note not first');
    assert.deepStrictEqual(words('.dr-side-letter'), ['', 'A', 'H']);
    assert.strictEqual(s.host.querySelector('.dr-row[data-path="Reading/Hume.md"]').getAttribute('aria-current'), 'page');
    // A folder's name pressed goes inside it: it alone, its name at the top, its list the whole sidebar.
    s.host.querySelector('.dr-side-before .dr-row[data-path="Logic"]').click();
    await settle();
    assert.deepStrictEqual([words('.dr-side-before .dr-row-name'), words('.dr-side-open .dr-row-name'), words('.dr-side-after .dr-row-name')], [[], ['Logic/'], []]);
    assert.ok(s.host.querySelector('.dr-side-inside') && !s.host.querySelector('.dr-side-box'), 'not inside');
    assert.deepStrictEqual(paths(s.host, '.dr-side-inside .dr-row'), ['Logic/Sets', 'Logic/Truth tables.md', 'Logic/Validity.md', 'Logic/Week 2.md', 'Logic/Week 10.md']);
    // A note of its own opened: still inside, the note marked.
    s.host.querySelector('.dr-side-inside .dr-row[data-path="Logic/Validity.md"]').click();
    await settle();
    await new Promise((r) => setTimeout(r, 5));
    await settle();
    assert.ok(s.host.querySelector('.dr-side-inside'), 'a note opened inside a folder took the sidebar out of it');
    assert.strictEqual(s.host.querySelector('.dr-row[data-path="Logic/Validity.md"]').getAttribute('aria-current'), 'page');
    // Its name pressed again: out to its level, it open there, the rest around it.
    s.host.querySelector('.dr-row.dr-side-open').click();
    await settle();
    assert.deepStrictEqual([words('.dr-side-before .dr-row-name'), words('.dr-side-open .dr-row-name'), words('.dr-side-after .dr-row-name')], [['Inbox/'], ['Logic/'], ['Reading/']]);
    assert.strictEqual(s.host.querySelector('.dr-side-box .dr-row[data-path="Logic/Validity.md"]').getAttribute('aria-current'), 'page');
    // A folder in its box: inside that; out, its level with ".." over it, back up to Logic.
    s.host.querySelector('.dr-side-box .dr-row[data-path="Logic/Sets"]').click();
    await settle();
    assert.deepStrictEqual(words('.dr-side-open .dr-row-name'), ['Sets/']);
    s.host.querySelector('.dr-row.dr-side-open').click();
    await settle();
    assert.strictEqual(s.host.querySelector('.dr-side-up .dr-row').getAttribute('aria-label'), 'Up to Logic');
    s.host.querySelector('.dr-side-up .dr-row').click();
    await settle();
    assert.deepStrictEqual(words('.dr-side-open .dr-row-name'), ['Logic/']);
    // From the keys: → on a folder goes in, ← comes out.
    const reading = s.host.querySelector('.dr-row[data-path="Reading"]');
    reading.focus();
    key(reading, 'ArrowRight');
    await settle();
    assert.ok(s.host.querySelector('.dr-side-inside') && words('.dr-side-open .dr-row-name')[0] === 'Reading/', '→ did not go in');
    key(s.host.querySelector('.dr-side [tabindex="0"]'), 'ArrowLeft');
    await settle();
    assert.ok(s.host.querySelector('.dr-side-box') && words('.dr-side-before .dr-row-name').length === 2, '← did not come out');
    s.host.querySelector('.dr-row[data-path="Reading/Hume.md"]').click();
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'Reading/Hume.md');
  });

  await check('a letter typed filters the list where the sidebar stands; Enter opens the first, Escape ends it; nothing found offers the search', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    const first = s.host.querySelector('.dr-side [tabindex="0"]');
    first.focus();
    key(first, 'ArrowDown');
    assert.strictEqual(w.doc.activeElement.dataset.path, 'Logic');
    key(w.doc.activeElement, 'l');
    key(s.host.querySelector('.dr-side-filter input'), 'x');
    const input = s.host.querySelector('.dr-side-filter input');
    assert.strictEqual(input.value, 'l');
    input.value = 'lo';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.deepStrictEqual(paths(s.host, '.dr-side-list .dr-row'), ['Logic', 'Loose.md']);
    key(s.host.querySelector('.dr-side-filter input'), 'Enter');
    await settle();
    assert.strictEqual(s.host.querySelector('.dr-side-open .dr-row-name').textContent, 'Logic/', 'Enter did not open the first');
    s.sideFilter = 'week';
    s.draw();
    assert.deepStrictEqual(paths(s.host, '.dr-side-list .dr-row'), ['Logic/Week 2.md', 'Logic/Week 10.md']);
    key(s.host.querySelector('.dr-side-filter input'), 'Escape');
    assert.ok(!s.host.querySelector('.dr-side-filter'), 'Escape left the filter');
    s.sideFilter = 'zzz';
    s.draw();
    assert.strictEqual(s.host.querySelector('.dr-side-none .dr-muted').textContent, 'No matches.');
    s.host.querySelector('.dr-side-none .dr-row').click();
    assert.strictEqual(s.host.querySelector('input.dr-input').value, 'zzz', 'the search did not take what was typed');
  });

  await check('with the look on, the library is kept the tab the left sidebar shows: brought forward after a layout change, and opened again if gone', async () => {
    const w = await world(VAULT);
    const ws = w.app.workspace;
    const library = ws.getLeavesOfType('design-redux-library')[0];
    ws.revealed = null;
    ws.trigger('layout-change');
    await settle();
    assert.strictEqual(ws.revealed, library, 'the library was not brought forward');
    // A second library, as a reload of the plugin can leave, goes.
    await ws.getLeftLeaf(false).setViewState({ type: 'design-redux-library' });
    ws.trigger('layout-change');
    await settle();
    assert.strictEqual(ws.getLeavesOfType('design-redux-library').length, 1, 'two libraries');
    library.detach();
    await settle();
    assert.strictEqual(ws.getLeavesOfType('design-redux-library').length, 1, 'the library was not opened again');
    w.plugin.settings.look = 'theme';
    await w.plugin.saveSettings();
    ws.revealed = null;
    ws.trigger('layout-change');
    await settle();
    assert.strictEqual(ws.revealed, null, 'the library was pushed forward with the look off');
  });

  await check('a folder\'s page: no head, its path, its notes as rows; the sidebar stands in it', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    const p = await page(w, w.file('Logic'));
    await settle();
    assert.strictEqual(p.at, 'Logic');
    assert.ok(!p.host.querySelector('.dr-head'), 'a folder\'s page names itself twice: a head over its path');
    assert.deepStrictEqual(Array.from(p.host.querySelectorAll('.dr-crumb')).map((c) => [c.textContent, c.getAttribute('aria-current')]), [['Vault', null], ['Logic', 'location']]);
    assert.deepStrictEqual(paths(p.host, '.dr-rows .dr-row'), ['Logic/Truth tables.md', 'Logic/Validity.md', 'Logic/Week 2.md', 'Logic/Week 10.md']);
    assert.deepStrictEqual(controls(p.host), []);
    assert.strictEqual(s.host.querySelector('.dr-side-open .dr-row-name').textContent, 'Logic/');
    p.host.querySelector('.dr-crumb').click();
    assert.strictEqual(p.at, '/');
  });

  await check('what is open is filled, and so is what is picked: one sign, nothing beside it', async () => {
    const w = await world(VAULT);
    await w.app.workspace.getLeaf().openFile(w.file('Logic/Validity.md'));
    const p = await page(w, w.file('Logic'));
    await settle();
    assert.strictEqual(p.host.querySelector('.dr-row[data-path="Logic/Validity.md"]').getAttribute('aria-current'), 'page');
    w.plugin.selection.pick(w.file('Logic/Week 2.md'));
    await settle();
    assert.strictEqual(p.host.querySelector('.dr-row[data-path="Logic/Week 2.md"]').getAttribute('aria-selected'), 'true');
    assert.ok(!p.host.querySelector('.dr-slot, .dr-mark'), 'a mark beside a row');
  });

  await check('from the keys: one Tab stop, the arrows through all of it, Enter walks into a folder or opens a note', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    const stops = () => Array.from(s.body.querySelectorAll('.dr-side [tabindex="0"]'));
    assert.strictEqual(stops().length, 1);
    const first = stops()[0];
    first.focus();
    assert.strictEqual(first.dataset.path, 'Inbox');
    key(first, 'ArrowDown');
    key(w.doc.activeElement, 'Enter');
    await settle();
    assert.strictEqual(s.host.querySelector('.dr-side-open .dr-row-name').textContent, 'Logic/');
    const row = s.body.querySelector('.dr-row[data-path="Logic/Validity.md"]');
    row.focus();
    key(row, 'Enter');
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'Logic/Validity.md');
  });

  await check('2,000 notes: drawn at once, and a redraw asked many times is one', async () => {
    const files = {};
    for (let f = 0; f < 40; f++) for (let n = 0; n < 50; n++) files[`Folder ${f}/Note ${n}.md`] = 'x'.repeat((n % 9) * 700);
    const w = await world(files);
    const s = await page(w, null);
    const t = Date.now();
    for (let f = 0; f < 40; f++) s.go(w.file(`Folder ${f}`));
    const took = Date.now() - t;
    assert.strictEqual(s.host.querySelectorAll('.dr-row').length, 50);
    // jsdom is many times slower than the app; this is the ceiling there for 40 pages.
    assert.ok(took < 3000, `40 pages took ${took}ms`);
    let draws = 0;
    const draw = s.draw.bind(s);
    s.draw = () => { draws++; draw(); };
    for (let i = 0; i < 50; i++) s.refresh();
    await settle();
    assert.strictEqual(draws, 1);
    const built = w.plugin.index.build();
    s.draw();
    assert.strictEqual(w.plugin.index.build(), built, 'the vault was walked again for a draw');
  });

  await check('search: in the sidebar, folders and notes by name at once, then the notes whose text has the words, each with its line; the last searches kept; Escape gives the tree back', async () => {
    const w = await world(VAULT);
    const found = dr.searchLibrary(w.plugin, 'tab');
    assert.deepStrictEqual(found.notes.map((f) => f.path), ['Logic/Truth tables.md']);
    assert.deepStrictEqual(dr.searchLibrary(w.plugin, 'log').folders.map((f) => f.path), ['Logic']);
    assert.deepStrictEqual((await dr.searchText(w.plugin, 'miracles')).map((h) => [h.file.path, h.words]), [['Reading/Hume.md', 'Of miracles']]);
    assert.deepStrictEqual((await dr.searchText(w.plugin, 'epistem')).map((h) => h.words), ['domain: epistemology']);
    w.app.commands.executeCommandById('design-redux:search-library');
    await settle();
    const s = sidebar(w);
    const input = s.host.querySelector('input.dr-input');
    assert.ok(input, 'the search is not in the sidebar');
    input.value = 'week';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.deepStrictEqual(paths(s.host, '.dr-search-results .dr-row'), ['Logic/Week 2.md', 'Logic/Week 10.md']);
    input.value = 'miracles';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    await settle();
    const hit = s.host.querySelector('.dr-search-results .dr-row[data-path="Reading/Hume.md"]');
    assert.deepStrictEqual([hit.querySelector('.dr-row-line').textContent, hit.querySelector('.dr-row-line-mark').textContent], ['Of miracles', 'miracles']);
    input.value = 'nothing like it';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    await settle();
    assert.strictEqual(s.host.querySelector('.dr-search-results .dr-state').textContent, 'No matches found.');
    input.value = 'week';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    key(input, 'Enter');
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'Logic/Week 2.md');
    assert.deepStrictEqual(w.plugin.settings.recentSearches, ['week']);
    key(s.host.querySelector('input.dr-input'), 'Escape');
    assert.ok(!s.host.querySelector('input.dr-input') && s.host.querySelector('.dr-side'), 'the sidebar did not come back');
  });

  await check('a folder\'s menu and a note\'s: every entry sectioned, pin, sort, rename, move and delete do what they say', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    const row = s.host.querySelector('[data-path="Logic"]');
    row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
    const menu = obsidian.Menu.shown;
    const base = ['Open', 'New', 'Pin', 'Sort by', 'Beside the names…', 'Open as', 'Rename…', 'Move to…', 'Delete folder'];
    assert.strictEqual(menu.items.find((i) => i.title === 'Open as').section, 'open', 'Open as is not with Open');
    assert.deepStrictEqual(menu.titles().filter((t) => base.includes(t)), base);
    assert.ok(menu.titles().length <= 10, `a folder's menu has ${menu.titles().length} entries: ${menu.titles().join(', ')}`);
    const sub = (t) => menu.items.find((i) => i.title === t).submenu.titles();
    assert.deepStrictEqual(sub('New'), ['Note', 'Folder']);
    assert.deepStrictEqual(sub('Open as').slice().sort(), ['Graph', 'Map']);
    assert.ok(!menu.titles().includes('Glyph…'), 'a folder still offers a glyph');
    ['Cover…', 'Colour…', 'Kind…', 'Merge into…', 'Split notes off…'].forEach((t) => assert.ok(!menu.titles().includes(t), `a folder still offers ${t}`));
    await menu.click('Pin');
    assert.deepStrictEqual(w.plugin.settings.pinOrder, ['Logic']);
    // A pin counts in its own folder: first there, and nowhere else.
    const pinned = w.file('Logic/Validity.md');
    await dr.togglePin(w.plugin, pinned);
    assert.strictEqual(dr.pinnedFirst(w.plugin, w.file('Logic'), dr.listedNotes(w.plugin, w.file('Logic')))[0], pinned);
    assert.ok(!dr.pinnedFirst(w.plugin, w.app.vault.getRoot(), dr.listedNotes(w.plugin, w.app.vault.getRoot())).includes(pinned), 'a pin shows outside its folder');
    await dr.togglePin(w.plugin, pinned);
    menu.items.find((i) => i.title === 'Sort by').submenu.click('Last edited');
    await settle();
    assert.strictEqual(dr.sortOf(w.plugin, w.file('Logic')), 'modified');
    const del = dr.deleteEntry(w.plugin, w.file('Inbox'));
    front().contentEl.querySelector('.dr-sheet-actions > .dr-button:last-child').click();
    await del;
    assert.ok(!w.file('Inbox'));
    const note = dr.noteMenu(w.plugin, w.file('Logic/Validity.md'));
    assert.deepStrictEqual(note.titles().slice(0, 3), ['Open', 'Open in a new tab', 'Pin']);
    assert.ok(note.titles().includes('Add a property') && !note.titles().includes('Properties'), 'a note\'s menu holds more than Add a property under Properties');
  });

  await check('a new folder: its name asked, from a folder\'s menu or the command (at the vault\'s top with nothing open), made, and shown where it stands in the sidebar, its row in focus; one holding only other files left out', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    assert.ok(!paths(s.host, '.dr-row').includes('Empty'), 'a folder holding no notes, only other files, is listed');
    const name = async (words) => {
      await settle();
      const input = front().contentEl.querySelector('input');
      input.value = words;
      front().contentEl.querySelector('.dr-sheet-actions > .dr-button:last-child').click();
      await settle();
      await new Promise((r) => setTimeout(r, 5));
    };
    // From the command, nothing open: in the vault's top.
    w.app.commands.executeCommandById('design-redux:new-folder-here');
    await name('Drafts');
    assert.ok(w.file('Drafts'), 'the command made no folder at the vault\'s top');
    assert.ok(paths(s.host, '.dr-side-list .dr-row').includes('Drafts'), 'a new, empty folder is not in the sidebar');
    assert.strictEqual(w.doc.activeElement.dataset.path, 'Drafts');
    // From a folder's menu: the sidebar goes to that folder, the new one in its list.
    s.host.querySelector('[data-path="Logic"]').dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
    obsidian.Menu.shown.items.find((i) => i.title === 'New').submenu.click('Folder');
    await name('Proofs');
    assert.ok(w.file('Logic/Proofs'));
    assert.deepStrictEqual(paths(s.host, '.dr-side-open'), ['Logic']);
    assert.ok(paths(s.host, '.dr-side-box .dr-row').includes('Logic/Proofs'), 'the new folder is not in its folder\'s list');
    assert.strictEqual(w.doc.activeElement.dataset.path, 'Logic/Proofs');
  });

  await check('a property beside the names: a folder\'s codes before its notes\' names in its page and the index, grey, by themselves; another of its form\'s chosen in its menu, or Nothing', async () => {
    const w = await world(Object.assign({}, VAULT, { 'Codes/One.md': '---\ncode: AR-01\nstatus: done\n---\n', 'Codes/Two.md': '---\ncode: AR-02\nstatus: draft\n---\n', 'Codes/Three.md': '' }));
    const codes = w.file('Codes');
    const pick = async (what) => {
      w.plugin.selection.pick(codes);
      w.app.commands.commands['design-redux:show-beside-names'].checkCallback(false);
      await settle();
      const m = front();
      m.pick(m.getItems().find((i) => m.getItemText(i) === what));
      await settle();
    };
    const p = await page(w, codes);
    await settle();
    const shown = () => Array.from(p.host.querySelectorAll('.dr-rows .dr-row')).map((r) => [(r.querySelector('.dr-row-beside') || {}).textContent, r.querySelector('.dr-row-name').textContent]);
    assert.ok(p.host.querySelector('.dr-rows').classList.contains('dr-beside'));
    assert.deepStrictEqual(shown(), [['AR-01', 'One'], ['AR-02', 'Two'], ['', 'Three']], 'not coded notes first, by their code');
    await pick('status');
    assert.deepStrictEqual(w.plugin.settings.besideNames, { Codes: 'status' });
    assert.deepStrictEqual(shown(), [['done', 'One'], ['draft', 'Two'], ['', 'Three']]);
    await pick('Nothing');
    assert.deepStrictEqual(w.plugin.settings.besideNames, { Codes: '' });
    assert.deepStrictEqual(shown(), [[undefined, 'One'], [undefined, 'Two'], [undefined, 'Three']]);
    // The index: coded notes first, by their code, then the rest by name, dates newest first; a folder's codes before them.
    w.plugin.settings.besideNames = {};
    p.go(null);
    await settle();
    const section = Array.from(p.body.querySelectorAll('.dr-index > section')).find((sec) => sec.querySelector('h2').textContent === 'Codes/');
    assert.deepStrictEqual(Array.from(section.querySelectorAll('.dr-row')).map((r) => [r.querySelector('.dr-row-beside').textContent, r.querySelector('.dr-row-name').textContent]), [['AR-01', 'One'], ['AR-02', 'Two'], ['', 'Three']]);
    // Every column keeps the code's room once any folder has codes: one with none, its room empty.
    assert.ok(Array.from(p.body.querySelectorAll('.dr-index > section .dr-rows')).every((list) => list.classList.contains('dr-beside')), 'a column without the code\'s room');
    assert.deepStrictEqual(Array.from(p.body.querySelectorAll('.dr-index > section:first-child .dr-row-beside')).map((b) => b.textContent).filter(Boolean), []);
    const j = await world({ 'J/2026-11-25.md': '', 'J/2026-11-30.md': '', 'J/Plan.md': '', 'J/Coded.md': '---\ncode: JN-02\n---\n', 'J/First.md': '---\ncode: JN-01\n---\n' });
    assert.deepStrictEqual(dr.listedNotes(j.plugin, j.file('J')).map((f) => f.basename), ['First', 'Coded', '2026-11-30', '2026-11-25', 'Plan']);
  });

  await check('dropping a note on a folder moves it there, with an Undo', async () => {
    const w = await world(VAULT);
    const s = sidebar(w);
    const p = await page(w, w.file('Inbox'));
    const data = { store: {}, types: [], setData(t, v) { this.store[t] = v; this.types.push(t); }, getData(t) { return this.store[t] || ''; } };
    const fire = (el, type) => { const e = new window.Event(type, { bubbles: true, cancelable: true }); e.dataTransfer = data; el.dispatchEvent(e); return e; };
    fire(p.host.querySelector('[data-path="Inbox/Scrap.md"]'), 'dragstart');
    s.sideAt = '/';
    s.draw();
    const target = s.host.querySelector('[data-path="Reading"]');
    assert.ok(fire(target, 'dragover').defaultPrevented && target.hasAttribute('data-drop'));
    fire(target, 'drop');
    await settle();
    assert.ok(w.file('Reading/Scrap.md') && !w.file('Inbox/Scrap.md'));
    await w.plugin.lastUndo.run();
    assert.ok(w.file('Inbox/Scrap.md'));
  });

  await check('the vault in the page is the index: its own notes, then each folder, its name (pressed, its page) over its notes; no path, no buttons', async () => {
    const w = await world(Object.assign({}, VAULT, { 'Alpha.md': '' }));
    const p = await page(w, null);
    assert.strictEqual(p.at, '/');
    assert.ok(!p.host.querySelector('.dr-head, .dr-crumb, .dr-state'), 'a head, a path or a say-so on the index');
    const sections = Array.from(p.body.querySelectorAll('.dr-index > section'));
    assert.deepStrictEqual(sections.map((sec) => sec.querySelector('h2').textContent), ['Seminar', 'Inbox/', 'Logic/', 'Reading/']);
    assert.deepStrictEqual(sections.map((sec) => paths(sec, '.dr-row')), [['Alpha.md', 'Loose.md'], ['Inbox/Scrap.md'], ['Logic/Truth tables.md', 'Logic/Validity.md', 'Logic/Week 2.md', 'Logic/Week 10.md'], ['Reading/Hume.md']]);
    assert.deepStrictEqual(controls(p.host), []);
    sections[2].querySelector('h2 [role="button"]').click();
    assert.strictEqual(p.at, 'Logic');
    assert.ok(!sections[0].querySelector('h2 [role="button"]'), 'the vault\'s own name goes nowhere: it is here');
    const empty = await page(await world({}), null);
    assert.ok(empty.body.querySelector('.dr-state'), 'an empty vault says nothing is in it');
  });

  await check('commands: the old ids, the levels\' one gone, and turning the library off takes its views away', async () => {
    const w = await world(VAULT);
    const ids = Object.keys(w.app.commands.commands).map((c) => c.split(':')[1]);
    ['open-library', 'browse-vault', 'search-library', 'reset-layout', 'go-back', 'go-forward', 'new-note-here', 'new-folder-here', 'previous-in-album', 'next-in-album'].forEach((id) => assert.ok(ids.includes(id), `${id} is not a command`));
    await w.app.workspace.getLeaf().openFile(w.file('Logic/Validity.md'));
    w.app.commands.executeCommandById('design-redux:next-in-album');
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'Logic/Week 2.md');
    assert.ok(!ids.includes('cycle-cover-size'), 'the levels command is still a command');
    w.plugin.settings.library = false;
    await w.plugin.saveSettings();
    assert.strictEqual(w.app.workspace.getLeavesOfType('design-redux-library').length, 0);
  });

  await check('two fingers sideways over a page go back (fingers to the right) and forward (to the left) through the pages seen in that pane, once a swipe; a nudge nothing', async () => {
    const w = await world(VAULT);
    const leaf = w.app.workspace.getLeaf();
    await leaf.openFile(w.file('Logic/Validity.md'));
    const went = [];
    leaf.history = { back: () => went.push('back'), forward: () => went.push('forward') };
    const doc = leaf.view.containerEl.ownerDocument;
    let t = 1000;
    const swipe = (dx, n = 8) => { const at = leaf.view.contentEl; for (let i = 0; i < n; i++) { const e = new doc.defaultView.WheelEvent('wheel', { deltaX: dx, deltaY: 0, bubbles: true }); Object.defineProperty(e, 'timeStamp', { value: (t += 16) }); at.dispatchEvent(e); } t += 1000; };
    swipe(-30, 20);
    assert.deepStrictEqual(went, ['back'], 'one swipe went more or less than one step back');
    swipe(30);
    assert.deepStrictEqual(went, ['back', 'forward']);
    swipe(5, 4);
    assert.deepStrictEqual(went, ['back', 'forward'], 'a nudge stepped');
  });

  check.done();
})();
