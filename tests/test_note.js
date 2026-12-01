/*
 * The note: its head, pages in one note (the text, the editor's folds, the
 * tabs, the page remembered), the panel (properties edited in place with an
 * Undo, where a note is named and mentioned), footnotes kept in order,
 * superscript and subscript, lettered and roman lists, the image router.
 */
const assert = require('assert');
const { EditorState } = require('@codemirror/state');
const { load, world, suite, settle, obsidian, front, overlays } = require('./harness.js');
const { editor } = require('./editor.js');

const dr = load();
const check = suite('note');
const feature = (w, name) => w.plugin.features.find((f) => f.constructor.name === name);
const answer = async (w, value) => { await settle(); const m = front(); m.contentEl.querySelector('input').value = value; m.contentEl.querySelector('.dr-sheet-actions > .dr-button:last-child').click(); await settle(); };
const PAGED = '---\nstatus: draft\n---\n%%page: Notes%%\n# Notes\nfirst\n\n```\n%%page: not one%%\n```\n%%page: Proofs%%\nsecond\n%%page: Notes%%\nthird\n';
const open = async (w, path, ed) => { const leaf = w.app.workspace.getLeaf(); await leaf.openFile(w.file(path)); if (ed) leaf.view.editor = ed; await settle(); return leaf.view; };

(async () => {
  await check('pages, from the text: a marker a page, none inside a fence, a name used twice numbered, the first takes what comes before', () => {
    const pages = dr.parsePages(PAGED);
    assert.deepStrictEqual(pages.map((p) => [p.name, p.line, p.from, p.to]), [['Notes', 3, 3, 10], ['Proofs', 10, 11, 12], ['Notes 2', 12, 13, 15]]);
    assert.deepStrictEqual(dr.parsePages('# plain\ntext'), []);
    const added = dr.addPage('---\na: 1\n---\n# Logic\nbody\n', 'Sources');
    assert.strictEqual(added.text, '---\na: 1\n---\n%%page: Logic%%\n# Logic\nbody\n\n%%page: Sources%%\n');
    assert.strictEqual(dr.addPage(PAGED, 'Notes').name, 'Notes 3');
    assert.strictEqual(dr.renamePage(PAGED, 'Proofs', 'Lemmas').split('\n')[10], '%%page: Lemmas%%');
    assert.deepStrictEqual(dr.parsePages(dr.removePage(PAGED, 'Proofs')).map((p) => p.name), ['Notes', 'Notes 2']);
    assert.strictEqual(dr.cleanPageName('a %% b\nc'), 'a b c');
  });

  await check('pages, in the editor: every line outside the open page is folded, the text untouched', () => {
    assert.deepStrictEqual(dr.hiddenLines(PAGED, 'Proofs'), [[3, 11], [12, 15]]);
    assert.deepStrictEqual(dr.hiddenLines(PAGED, 'Notes'), [[3, 4], [10, 15]]);
    assert.deepStrictEqual(dr.hiddenLines('no pages', 'x'), []);
    let state = EditorState.create({ doc: PAGED, extensions: [dr.pagesField] });
    assert.strictEqual(state.field(dr.pagesField).deco.size, 0);
    state = state.update({ effects: dr.showPage.of('Proofs') }).state;
    const folds = [];
    state.field(dr.pagesField).deco.between(0, state.doc.length, (from, to) => void folds.push([state.doc.lineAt(from).number - 1, state.doc.lineAt(Math.max(from, to - 1)).number - 1]));
    assert.deepStrictEqual(folds, [[3, 10], [12, 13]]);
    assert.strictEqual(state.doc.toString(), PAGED);
    state = state.update({ changes: { from: state.doc.length, insert: '%%page: New%%\nx\n' } }).state;
    assert.strictEqual(state.field(dr.pagesField).deco.size, 2, 'a page typed in was not folded');
  });

  await check('pages, in the note: tabs in its head, the page opened remembered, stepped through, added and renamed', async () => {
    const w = await world({ 'Logic/Paged.md': PAGED, 'Logic/Plain.md': 'x' });
    const view = await open(w, 'Logic/Paged.md');
    const pages = feature(w, 'NotePages');
    const tabsIn = (sel) => Array.from(view.contentEl.querySelectorAll(`${sel} .dr-note-pages .dr-segment`)).map((t) => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`);
    const tabs = () => tabsIn('.cm-sizer');
    assert.deepStrictEqual(tabs(), ['Notes*', 'Proofs', 'Notes 2']);
    assert.deepStrictEqual(tabsIn('.mod-header'), tabs(), 'reading view has other tabs');
    view.contentEl.querySelectorAll('.cm-sizer .dr-note-pages .dr-segment')[1].click();
    await settle();
    assert.deepStrictEqual(tabs(), ['Notes', 'Proofs*', 'Notes 2']);
    assert.strictEqual(w.plugin._data.pagesOpen['Logic/Paged.md'], 'Proofs');
    assert.strictEqual(view.contentEl.dataset.drPage, 'Proofs');
    w.app.commands.executeCommandById('design-redux:next-page');
    await settle();
    assert.strictEqual(w.plugin.settings.pagesOpen['Logic/Paged.md'], 'Notes 2');
    assert.deepStrictEqual(tabs(), ['Notes', 'Proofs', 'Notes 2*']);
    pages.addPageTo(w.file('Logic/Paged.md'));
    await answer(w, 'Sources');
    assert.ok(w.text('Logic/Paged.md').endsWith('%%page: Sources%%\n'));
    assert.deepStrictEqual(tabs(), ['Notes', 'Proofs', 'Notes 2', 'Sources*']);
    let shows = 0;
    const show = pages.show;
    pages.show = (...a) => (shows++, show.apply(pages, a));
    const typed = w.text('Logic/Paged.md');
    await w.app.vault.modify(w.file('Logic/Paged.md'), `${typed}More words.\n`);
    await w.app.vault.modify(w.file('Logic/Plain.md'), 'y');
    await settle();
    assert.strictEqual(shows, 0, 'a save that left the pages as they were drew them again');
    await w.app.vault.modify(w.file('Logic/Paged.md'), `${typed}More words.\n%%page: Last%%\n`);
    await settle();
    assert.deepStrictEqual(tabs(), ['Notes', 'Proofs', 'Notes 2', 'Sources*', 'Last'], 'a page typed in was not drawn');
    pages.show = show;
    await w.app.vault.modify(w.file('Logic/Plain.md'), 'x');
    await w.app.vault.rename(w.file('Logic/Paged.md'), 'Logic/Renamed.md');
    assert.strictEqual(w.plugin.settings.pagesOpen['Logic/Renamed.md'], 'Sources', 'the open page did not follow the rename');
    const hidden = { classList: { toggle(c, on) { this[c] = on; } } };
    pages.onRendered(hidden, { sourcePath: 'Logic/Renamed.md', getSectionInfo: () => ({ text: w.text('Logic/Renamed.md'), lineStart: 5, lineEnd: 5 }) });
    assert.strictEqual(hidden.classList['dr-page-hidden'], true, 'reading view shows a block of another page');
    const plain = await open(w, 'Logic/Plain.md');
    assert.ok(!plain.contentEl.querySelector('.dr-note-pages .dr-segment'), 'a note without pages has tabs');
    assert.strictEqual(w.text('Logic/Plain.md'), 'x', 'a note without pages was written to');
  });

  await check('the note\'s head: in the note\'s own column, folder over the title, the ledger and pages under it, a value edited where it stands; gone when the feature is off', async () => {
    const w = await world({ 'Logic/A.md': '---\nstatus: draft\ndomain: [logic, proof]\n---\n', 'Loose.md': '' });
    const view = await open(w, 'Logic/A.md');
    await w.plugin.saveSettings();
    const names = { 'dr-note-place': 'folder', 'inline-title': 'title', 'dr-note-head': 'head', 'metadata-container': 'properties', 'cm-contentContainer': 'text', 'dr-note-foot': 'foot' };
    const order = (sel) => Array.from(view.contentEl.querySelector(sel).children).map((c) => names[Array.from(c.classList).find((k) => names[k])] || '?');
    // Editing and reading alike, so it all scrolls with the text: folder, title, the head, then the text.
    assert.deepStrictEqual(order('.cm-sizer'), ['folder', 'title', 'head', 'text', 'foot']);
    assert.deepStrictEqual(order('.mod-header'), ['folder', 'title', 'head']);
    assert.ok(!Array.from(view.contentEl.children).some((c) => c.classList.contains('dr-note-head')), 'a head left at the top of the pane');
    // Obsidian's own properties under the title come before the head, so the pages stay right over the text.
    const sizer = view.contentEl.querySelector('.cm-sizer');
    const props = sizer.ownerDocument.createElement('div');
    props.className = 'metadata-container';
    sizer.insertBefore(props, sizer.querySelector('.inline-title').nextSibling);
    feature(w, 'NotePage').draw(view);
    assert.deepStrictEqual(order('.cm-sizer'), ['folder', 'title', 'properties', 'head', 'text', 'foot']);
    const head = view.contentEl.querySelector('.dr-note-head');
    // The note's header under its title: its properties a section, its pages a navigation, each named; the folder over the title a navigation.
    assert.deepStrictEqual([head.tagName, head.querySelector('.dr-note-props').tagName, head.querySelector('.dr-note-pages').tagName, view.contentEl.querySelector('.dr-note-place').tagName], ['HEADER', 'SECTION', 'NAV', 'NAV']);
    assert.strictEqual(w.doc.getElementById(head.querySelector('.dr-note-props').getAttribute('aria-labelledby')).textContent, 'Properties');
    assert.strictEqual(view.contentEl.querySelector('.dr-note-folder').textContent, 'Logic');
    // The properties as the ledger: a ruled row each, name and value, no box, no heading, no button.
    const ledger = () => Array.from(head.querySelectorAll('.dr-note-props .dr-ledger > .dr-prop')).map((c) => [c.dataset.key, c.querySelector('.dr-prop-value').textContent]);
    assert.deepStrictEqual(ledger(), [['status', 'draft'], ['domain', 'logic, proof']]);
    assert.ok(!head.querySelector('.dr-chip, .dr-section, .dr-button, .dr-icon-button, svg'), 'a chip, a heading, a button or a glyph in the ledger');
    // A value is edited where it stands: Enter writes it, a list stays a list.
    head.querySelector('.dr-prop[data-key="domain"]').click();
    const input = head.querySelector('.dr-prop[data-key="domain"] input');
    input.value = 'logic, proof, sets';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    assert.deepStrictEqual(w.plugin.notes.get(w.file('Logic/A.md'), 'domain'), ['logic', 'proof', 'sets']);
    assert.deepStrictEqual(ledger()[1], ['domain', 'logic, proof, sets']);
    // A value being typed survives what would draw the head again: a change in another note, a layout change.
    head.querySelector('.dr-prop[data-key="status"]').click();
    const typing = head.querySelector('.dr-prop[data-key="status"] input');
    typing.focus();
    typing.value = 'half typed';
    w.app.workspace.trigger('design-redux:props', w.file('Logic/A.md'));
    w.app.workspace.trigger('layout-change');
    await settle();
    assert.ok(typing.isConnected && typing.value === 'half typed', 'a value being typed was drawn over');
    typing.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    w.plugin.settings.notePage = false;
    await w.plugin.saveSettings();
    assert.ok(!view.contentEl.querySelector('.dr-note-head'), 'the head was left behind');
    w.plugin.settings.notePage = true;
    await w.plugin.saveSettings();
    view.contentEl.querySelector('.dr-note-folder').click();
    await settle();
    assert.strictEqual(w.plugin.selection.folder.path, 'Logic');
  });

  await check('the note\'s path, every folder down to it, before the title; at its foot its linked mentions, each its name and the line that links, pressed it opens; the unlinked folded, found once unfolded', async () => {
    const w = await world({ 'Logic/Sets/A.md': 'x', 'Reading/B.md': '# Notes\n- See [[A|the set]] for **more**.', 'C.md': '[[A]] too', 'Logic/D.md': 'Nothing here.', 'E.md': 'A second mention of A, unlinked.\n', 'F.md': 'Alpha and Aleph, no mention.' });
    const view = await open(w, 'Logic/Sets/A.md');
    await settle();
    const place = view.contentEl.querySelector('.cm-sizer > .dr-note-place');
    assert.deepStrictEqual(Array.from(place.children).filter((c) => !c.classList.contains('dr-unseen')).map((c) => c.textContent), ['Logic', '/', 'Sets', '/']);
    // Under the text, in each place the note is laid out: a region, its label, then each note that links here, its line under it.
    const foot = view.contentEl.querySelector('.cm-sizer > .dr-note-foot');
    assert.ok(foot && foot.previousElementSibling.classList.contains('cm-contentContainer'), 'the foot is not after the text');
    assert.ok(view.contentEl.querySelector('.mod-footer > .dr-note-foot'), 'no foot in reading view');
    assert.strictEqual(w.doc.getElementById(foot.getAttribute('aria-labelledby')).textContent, 'Mentions of A');
    assert.strictEqual(foot.querySelector('.dr-section').textContent, 'Linked mentions');
    const lines = (host) => Array.from(host.querySelectorAll('.dr-row')).map((r) => [r.dataset.path, r.querySelector('.dr-row-name').textContent, (r.querySelector('.dr-row-line') || {}).textContent, (r.querySelector('.dr-row-line-mark') || {}).textContent]);
    assert.deepStrictEqual(lines(foot), [['Reading/B.md', 'B', 'See the set for more.', 'the set'], ['C.md', 'C', 'A too', 'A']]);
    // Unlinked mentions: folded; unfolded, the notes that name it without a link (a whole word, not part of one).
    const toggle = foot.querySelector('.dr-mentions-toggle');
    assert.deepStrictEqual([toggle.textContent, toggle.getAttribute('aria-expanded')], ['Unlinked mentions', 'false']);
    toggle.click();
    await settle();
    const again = view.contentEl.querySelector('.cm-sizer > .dr-note-foot');
    assert.strictEqual(again.querySelector('.dr-mentions-toggle').getAttribute('aria-expanded'), 'true');
    assert.deepStrictEqual(lines(again.querySelector('.dr-mentions:last-of-type')), [['E.md', 'E', 'A second mention of A, unlinked.', 'A']], 'not E alone (D names none, F only words that start with A, B and C link)');
    again.querySelector('.dr-row[data-path="Reading/B.md"]').click();
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'Reading/B.md');
    // A note nothing links to: no label, no list; the unlinked still to unfold.
    const d = await open(w, 'Logic/D.md');
    await settle();
    const none = d.contentEl.querySelector('.cm-sizer > .dr-note-foot');
    assert.ok(!none.querySelector('.dr-section, .dr-rows') && none.querySelector('.dr-mentions-toggle'));
    assert.deepStrictEqual([dr.lineWords('1. **Bold** [[X/Y]] and [t](u)'), dr.mentionIn('---\na: A\n---\n[[A]] only\nsee A here', ['A'])], ['Bold Y and t', { words: 'see A here', name: 'A' }]);
    w.plugin.settings.notePage = false;
    await w.plugin.saveSettings();
    assert.ok(!w.doc.querySelector('.dr-note-foot'), 'the foot was left behind');
  });

  await check('the ledger: values keep their kind, one Undo a change; a property added by its command (a name, or name: value), copied and pasted as text is, and removed by its menu; the panel gone, its view and commands kept quiet', async () => {
    const w = await world({ 'Logic/A.md': '---\nstatus: draft\nweek: 3\ntags: [a, b]\n---\n' });
    const file = w.file('Logic/A.md');
    const host = w.doc.body.appendChild(w.doc.createElement('div'));
    const draw = () => { host.textContent = ''; dr.drawLedger(w.plugin, host, file, draw); };
    draw();
    const keys = () => Array.from(host.querySelectorAll('.dr-prop')).map((p) => `${p.dataset.key}=${p.querySelector('.dr-prop-value').textContent}`);
    assert.deepStrictEqual(keys(), ['status=draft', 'week=3', 'tags=a, b']);
    const edit = async (key, value) => {
      host.querySelector(`.dr-prop[data-key="${key}"]`).click();
      const input = host.querySelector('.dr-prop input');
      input.value = value;
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle();
    };
    await edit('week', '4');
    await edit('tags', 'a, c , d');
    assert.deepStrictEqual(w.plugin.notes.props(file), { status: 'draft', week: 4, tags: ['a', 'c', 'd'] });
    await w.plugin.lastUndo.run();
    assert.deepStrictEqual(w.plugin.notes.get(file, 'tags'), ['a', 'b']);
    assert.deepStrictEqual([dr.parseValue('yes', true), dr.parseValue('x', 3), dr.parseValue('', ['a'])], [true, 'x', []]);
    assert.ok(w.app.commands.commands['design-redux:add-property'], 'no command adds a property');
    dr.addProperty(w.plugin, file);
    await answer(w, 'course');
    assert.ok('course' in w.plugin.notes.props(file));
    dr.addProperty(w.plugin, file);
    await answer(w, 'year: 1879');
    assert.strictEqual(w.plugin.notes.get(file, 'year'), 1879);
    // Copied and pasted as text is: "name: value" lines, no menu and no glyph.
    let board = '';
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { board = String(t); }, readText: async () => board } });
    const cmd = (node, k) => node.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, metaKey: true, bubbles: true, cancelable: true }));
    const row = (k) => host.querySelector(`.dr-prop[data-key="${k}"]`);
    cmd(row('status').querySelector('.dr-prop-press'), 'c');
    await settle();
    assert.strictEqual(board, 'status: draft\n');
    // Rows selected as text: those the selection touches.
    const sel = w.doc.getSelection();
    const range = w.doc.createRange();
    range.setStart(row('status').querySelector('.dr-prop-name').firstChild, 0);
    range.setEnd(row('week').querySelector('.dr-prop-value').firstChild, 1);
    sel.removeAllRanges();
    sel.addRange(range);
    const data = {};
    const copy = new window.Event('copy', { bubbles: true, cancelable: true });
    copy.clipboardData = { setData: (type, t) => (data[type] = t) };
    row('status').dispatchEvent(copy);
    sel.removeAllRanges();
    assert.deepStrictEqual(dr.readProps(data['text/plain']), { status: 'draft', week: 4 });
    // ⌘V on a row: what is pasted is set, one Undo.
    board = 'status: done\nauthor: Frege\n';
    cmd(row('week').querySelector('.dr-prop-press'), 'v');
    await settle();
    assert.deepStrictEqual([w.plugin.notes.get(file, 'status'), w.plugin.notes.get(file, 'author')], ['done', 'Frege']);
    await w.plugin.lastUndo.run();
    assert.ok(!('author' in w.plugin.notes.props(file)), 'the paste was not one Undo');
    // Several lines pasted into the Add field are added at once; one line stays the field's text.
    const paste = (input, text) => {
      const e = new window.Event('paste', { bubbles: true, cancelable: true });
      e.clipboardData = { getData: () => text };
      input.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const adding = dr.addProperty(w.plugin, file);
    await settle();
    const field = front().contentEl.querySelector('input');
    assert.strictEqual(paste(field, 'author: Frege'), false, 'one line pasted was not left as text');
    assert.strictEqual(paste(field, 'author: Frege\nborn: 1848\n'), true);
    await adding;
    assert.deepStrictEqual([w.plugin.notes.get(file, 'author'), w.plugin.notes.get(file, 'born')], ['Frege', 1848]);
    await dr.propertyMenu(w.plugin, file, 'course').click('Remove');
    assert.ok(!('course' in w.plugin.notes.props(file)));
    // The panel is gone: its view type still opens (a saved layout names it) and closes itself; its commands are gone.
    assert.ok(w.app.viewRegistry['design-redux-properties'], 'the panel\'s view type is no longer registered');
    ['open-properties', 'open-inspector'].forEach((id) => assert.ok(!w.app.commands.commands[`design-redux:${id}`], `${id} is still a command`));
    host.remove();
  });

  await check('footnotes, from the text: found outside fences, put in order by where they appear, named ones kept', () => {
    const text = 'One[^2] two[^smith] three[^1].\n\n```\n[^9]\n```\n\n[^1]: first\n[^2]: second\n    more\n[^smith]: Smith 1776\n';
    const found = dr.findFootnotes(text);
    assert.deepStrictEqual(found.refs.map((r) => r.id), ['2', 'smith', '1']);
    assert.deepStrictEqual(found.defs.map((d) => [d.id, d.text]), [['1', 'first'], ['2', 'second more'], ['smith', 'Smith 1776']]);
    assert.strictEqual(dr.tidyFootnotes(text), 'One[^1] two[^smith] three[^2].\n\n```\n[^9]\n```\n\n[^1]: second more\n[^2]: first\n[^smith]: Smith 1776\n');
    assert.strictEqual(dr.tidyFootnotes('no notes'), 'no notes');
    const added = dr.addFootnote('A[^1] B C[^2].\n\n[^1]: one\n[^2]: two\n', 7, 'between');
    assert.deepStrictEqual([added.id, added.text], ['2', 'A[^1] B[^2] C[^3].\n\n[^1]: one\n[^2]: between\n[^3]: two\n']);
  });

  await check('footnotes, in the note: one added at the cursor, gone to from the palette as it reads, put in order', async () => {
    const w = await world({ 'A.md': 'Claim. More[^1].\n\n[^1]: old\n' });
    const ed = editor('Claim. More[^1].\n\n[^1]: old\n', { line: 0, ch: 6 });
    const note = await open(w, 'A.md', ed);
    w.app.commands.executeCommandById('design-redux:add-footnote');
    await answer(w, 'Hume, [[Sources/Enquiry|An Enquiry]] 1748');
    assert.strictEqual(ed.text, 'Claim.[^1] More[^2].\n\n[^1]: Hume, [[Sources/Enquiry|An Enquiry]] 1748\n[^2]: old\n');
    assert.deepStrictEqual(ed.getCursor(), { line: 0, ch: 10 });
    assert.deepStrictEqual(ed.changes.pop().map((c) => c.text), ['[^1] More[^2', 'Hume, [[Sources/Enquiry|An Enquiry]] 1748\n[^2]: '], 'more of the note rewritten than changed');
    assert.ok(!w.app.workspace.getLeavesOfType('design-redux-footnotes').length && w.app.workspace.getActiveViewOfType(obsidian.MarkdownView) === note, 'a list opened beside the note, or the note left');
    // Go to footnote: each as it reads, a link as its name; one used nowhere says so, and is gone to where it stands.
    ed.setValue(`${ed.text}[^3]: spare\n`);
    w.app.commands.executeCommandById('design-redux:show-footnotes');
    await settle();
    const m = front();
    assert.deepStrictEqual(m.getItems().map((i) => m.getItemText(i)), ['1  Hume, An Enquiry 1748', '2  old', '3  spare  (used nowhere)']);
    m.pick(m.getItems()[1]);
    await settle();
    assert.deepStrictEqual(ed.getCursor(), { line: 0, ch: 15 });
    w.app.commands.executeCommandById('design-redux:show-footnotes');
    await settle();
    const again = front();
    again.pick(again.getItems()[2]);
    await settle();
    assert.deepStrictEqual(ed.getCursor(), { line: 4, ch: 0 });
    ed.setValue('B[^2] A[^1]\n\n[^1]: a\n[^2]: b\n');
    w.app.commands.executeCommandById('design-redux:tidy-footnotes');
    assert.strictEqual(ed.text, 'B[^1] A[^2]\n\n[^1]: b\n[^2]: a\n');
  });

  await check('cite a source: a note picked (those cited here first, then those with an author, as each will read), where in it asked; in full the first time, short after; cited again, its number again; the notes citing a source found from it', async () => {
    const w = await world({
      'A.md': 'Claim. More[^1].\n\n[^1]: old\n',
      'Sources/Enquiry.md': '---\nauthor: "[[David Hume]]"\ntitle: "An Enquiry: Concerning Human Understanding"\ndate: 1748-01-01\n---\n',
      'Sources/Federalist.md': '---\nauthors: [Alexander Hamilton, James Madison, John Jay]\nyear: 1788\n---\n',
      'Sources/Loose.md': '',
      'B.md': 'Also[^1].\n\n[^1]: Compare [[Sources/Enquiry]].\n',
      'C.md': 'Mentions [[Sources/Enquiry]] in the text only.\n',
    });
    const ed = editor('Claim. More[^1].\n\n[^1]: old\n', { line: 0, ch: 6 });
    await open(w, 'A.md', ed);
    const pickSource = async (name) => { await settle(); const m = front(); const items = m.getItems(); assert.ok(!items.some((s) => s.file.path === 'A.md'), 'the note itself offered'); m.pick(items.find((s) => s.file.basename === name)); await settle(); return items.map((s) => m.getItemText(s)); };
    const cite = async (name, where) => { w.app.commands.executeCommandById('design-redux:cite-source'); const offered = await pickSource(name); await answer(w, where); return offered; };
    assert.deepStrictEqual((await cite('Federalist', 'no. 10')).slice(0, 2), ['David Hume, An Enquiry: Concerning Human Understanding, 1748', 'Alexander Hamilton et al., Federalist, 1788']);
    assert.strictEqual(ed.text, 'Claim.[^1] More[^2].\n\n[^1]: Alexander Hamilton et al., [[Sources/Federalist]], 1788, no. 10\n[^2]: old\n');
    // A source cited here is offered first; cited again further on, at another place, short: surnames, the title without its subtitle, where.
    ed.setCursor({ line: 0, ch: ed.text.indexOf('.', 10) });
    const offered = await cite('Federalist', 'no. 51');
    assert.strictEqual(offered[0], 'Alexander Hamilton et al., Federalist, 1788');
    assert.strictEqual(ed.text, 'Claim.[^1] More[^2][^3].\n\n[^1]: Alexander Hamilton et al., [[Sources/Federalist]], 1788, no. 10\n[^2]: old\n[^3]: Hamilton et al., [[Sources/Federalist]], no. 51\n');
    ed.setCursor({ line: 0, ch: 0 });
    await cite('Enquiry', '§10');
    ed.setCursor({ line: 0, ch: ed.text.indexOf('.') });
    await cite('Enquiry', '§12');
    assert.deepStrictEqual(ed.text.split('\n').filter((l) => /Hume/.test(l)), ['[^1]: David Hume, [[Sources/Enquiry|An Enquiry: Concerning Human Understanding]], 1748, §10', '[^2]: Hume, [[Sources/Enquiry|An Enquiry]], §12']);
    // The same place again: the same footnote, still in order.
    ed.setCursor({ line: 0, ch: ed.text.length > 0 ? ed.text.indexOf('More') : 0 });
    await cite('Enquiry', '§12');
    assert.strictEqual((ed.text.match(/\[\^2\]/g) || []).length, 3, ed.text);
    // Nothing for where: the citation alone; a source with no properties, by its name.
    await cite('Loose', '');
    assert.ok(/\[\^\d+\]: \[\[Sources\/Loose\]\]\n/.test(ed.text), ed.text);
    // From the source: the notes whose footnotes link to it, and only those; one taken opens.
    await w.app.vault.modify(w.file('A.md'), ed.text);
    await w.app.workspace.getLeaf().openFile(w.file('Sources/Enquiry.md'));
    w.app.commands.executeCommandById('design-redux:notes-citing-this');
    await settle();
    const m = front();
    assert.deepStrictEqual(m.getItems().map((i) => m.getItemText(i)).sort(), ['A', 'B']);
    m.pick(m.getItems().find((i) => i.note.path === 'A.md'));
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'A.md');
  });

  await check('a value typed in the ledger: its folder\'s values offered first, then the vault\'s, most used first, once a key is pressed; one taken is written, in a list added', async () => {
    const w = await world({ 'Logic/A.md': '---\nstatus: draft\ntags: [a]\n---\n', 'Logic/B.md': '---\nstatus: done\ntags: [logic, sets]\n---\n', 'Logic/C.md': '---\nstatus: done\ntags: [logic]\n---\n', 'D.md': '---\nstatus: dormant\n---\n', 'E.md': '---\nstatus: ordered\n---\n' });
    const file = w.file('Logic/A.md');
    const host = w.doc.body.appendChild(w.doc.createElement('div'));
    const draw = () => { host.textContent = ''; dr.drawLedger(w.plugin, host, file, draw); };
    draw();
    const type = (key, value) => {
      const input = host.querySelector('.dr-prop input') || (host.querySelector(`.dr-prop[data-key="${key}"]`).click(), host.querySelector('.dr-prop input'));
      input.value = value;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      return obsidian.AbstractInputSuggest.last;
    };
    host.querySelector('.dr-prop[data-key="status"]').click();
    assert.deepStrictEqual(obsidian.AbstractInputSuggest.last.shown, [], 'offered before a key was pressed');
    const offered = (key, value) => type(key, value).shown.map((s) => s.text);
    assert.deepStrictEqual(offered('status', ''), ['done', 'draft', 'dormant', 'ordered'], 'not the folder\'s first, most used first');
    assert.deepStrictEqual(offered('status', 'O'), ['ordered', 'done', 'dormant'], 'not those it starts first, then those it is in');
    assert.deepStrictEqual(offered('status', 'ra'), ['draft']);
    assert.deepStrictEqual(offered('status', 'done'), [], 'the value typed offered again');
    const suggest = type('status', 'do');
    suggest.pick(suggest.shown[1]);
    await settle();
    assert.strictEqual(w.plugin.notes.get(file, 'status'), 'dormant', 'a value taken not written');
    assert.ok(!host.querySelector('.dr-prop input'), 'still editing once written');
    // A list: the part after the last comma is matched and replaced, those it has left out; it stays open for the next.
    host.querySelector('.dr-prop[data-key="tags"]').click();
    assert.deepStrictEqual(offered('tags', 'a, '), ['logic', 'sets']);
    const tags = type('tags', 'a, l');
    tags.pick(tags.shown[0]);
    const input = host.querySelector('.dr-prop input');
    assert.strictEqual(input.value, 'a, logic, ');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    assert.deepStrictEqual(w.plugin.notes.get(file, 'tags'), ['a', 'logic']);
  });

  await check('scripts: the short spelling found (not ~~struck~~), put on and taken off, raised in reading view', async () => {
    assert.deepStrictEqual(dr.findScripts('x^2^ and H~2~O, ~~no~~ and a ^ b').map((s) => [s.kind, s.text]), [['sup', '2'], ['sub', '2']]);
    assert.deepStrictEqual([dr.toggleScript('2', 'sup'), dr.toggleScript('^2^', 'sup'), dr.toggleScript('<sub>2</sub>', 'sub'), dr.toggleScript('2', 'sub', 'tags')], ['^2^', '2', '2', '<sub>2</sub>']);
    const w = await world({ 'A.md': 'x2' });
    const ed = editor('x2');
    await open(w, 'A.md', ed);
    ed.select({ line: 0, ch: 1 }, { line: 0, ch: 2 });
    w.app.commands.executeCommandById('design-redux:superscript');
    assert.strictEqual(ed.text, 'x^2^');
    const p = w.doc.createElement('p');
    p.appendChild(w.doc.createTextNode('E = mc^2^, H~2~O, the 1st, '));
    p.appendChild(w.doc.createElement('code')).textContent = 'a^b^';
    feature(w, 'NoteHtml').render(p);
    assert.deepStrictEqual(Array.from(p.querySelectorAll('sup, sub')).map((e) => `${e.tagName}:${e.textContent}`), ['SUP:2', 'SUB:2']);
    assert.strictEqual(p.textContent, 'E = mc2, H2O, the 1st, a^b^');
  });

  await check('lists written as text: letters and numerals counted, a word with a full stop or a number with a point no marker; typing in them is Obsidian\'s; the command makes lines one of Obsidian\'s lists', async () => {
    assert.deepStrictEqual([dr.toRoman(14), dr.fromRoman('xiv'), dr.fromRoman('iiii'), dr.toLetters(27), dr.fromLetters('aa')], ['xiv', 14, 0, 'aa', 27]);
    assert.deepStrictEqual([dr.nextMarker('h'), dr.nextMarker('i', 'h'), dr.nextMarker('i'), dr.nextMarker('ii', 'i'), dr.nextMarker('C'), dr.nextMarker('1.1'), dr.nextMarker('2.3.9')], ['i', 'j', 'ii', 'iii', 'D', '1.2', '2.3.10']);
    assert.deepStrictEqual([['a'], ['iv'], ['Mr'], ['ab', 'aa'], ['1.1', null, '.'], ['3.5', null, ''], ['1.1', '1', ''], ['1.1', null, '', '1']].map((a) => dr.isMarker(...a)), [true, true, false, true, true, false, true, true]);
    assert.deepStrictEqual([['1', '1.1'], ['1.1', '1.2'], ['1.1.2', '1.2'], ['1.1', '1.3'], ['1', '2.1'], ['a', '1.1']].map(([b, m]) => dr.followsInOutline(b, m)), [true, true, true, false, false, false]);
    const w = await world({ 'A.md': '' });
    const lists = feature(w, 'MarkedLists');
    // Enter, Tab, Shift-Tab and Backspace are Obsidian's: the plugin has no keys of its own, and counts nothing on behind the person's back.
    assert.ok(!['carryOn', 'indent', 'outdent', 'unmark'].some((k) => typeof lists.editing[k] === 'function' || typeof lists[k] === 'function'), 'the plugin still takes keys in a list written as text');
    assert.ok(!('countOn' in dr), 'the plugin still counts lists on as lines come and go');
    const sel = editor('one\ntwo');
    sel.select({ line: 0, ch: 0 }, { line: 1, ch: 3 });
    await open(w, 'A.md', sel);
    w.app.commands.executeCommandById('design-redux:make-lettered-list');
    await settle();
    assert.strictEqual(sel.text, '1. one\n2. two', 'the lines are not one of Obsidian\'s lists');
    assert.strictEqual(w.plugin.notes.get(w.file('A.md'), 'numbering'), 'a i');
  });

  await check('an item of a list written as text moved up or down, with what is under it (its items, its words, blank lines in it); the markers stay where they were and the list counts on', async () => {
    const w = await world({ 'A.md': '' });
    const edit = feature(w, 'MarkedLists').editing;
    const moving = editor('1. Top\n\t1.1. a\n\t\t1.1.1. deep\n\n\t1.2. b', { line: 4, ch: 7 });
    assert.ok(edit.move(moving, -1));
    assert.strictEqual(moving.text, '1. Top\n\t1.1. b\n\n\t1.2. a\n\t\t1.2.1. deep', 'the item did not move with what is under it, or the numbers did not follow');
    assert.strictEqual(moving.changes.length, 1, 'a move is not one Undo');
    assert.ok(edit.move(moving, 1));
    assert.strictEqual(moving.text, '1. Top\n\t1.1. a\n\t\t1.1.1. deep\n\n\t1.2. b');
    const worded = editor('3. Top\n\t3.1. one\n\tthree\n\t3.2. four', { line: 3, ch: 8 });
    assert.ok(edit.move(worded, -1));
    assert.strictEqual(worded.text, '3. Top\n\t3.1. four\n\t3.2. one\n\tthree', 'an item\'s words did not go with it');
    assert.ok(!edit.move(editor('1.1. only', { line: 0, ch: 2 }), -1), 'the first item moved up');
    assert.ok(!edit.move(editor('plain words', { line: 0, ch: 2 }), 1), 'words that are no item moved');
  });

  await check('lists in reading view where the note is not known (an embed): the items made a list in place, links moved not copied, prose left be', async () => {
    const w = await world({ 'A.md': '' });
    const lists = feature(w, 'MarkedLists');
    const d = w.doc;
    // A list as [marker, words, [its sub-list]].
    const shape = (list) => Array.from(list.children).map((row) => {
      assert.strictEqual(`${list.tagName}>${row.tagName}`, 'OL>LI', 'not an ol of li, as Obsidian renders its numbered lists');
      const sub = row.querySelector(':scope > .dr-marked-list');
      const out = [row.dataset.marker, Array.from(row.childNodes).filter((n) => n !== sub).map((n) => n.textContent).join('')];
      return sub ? out.concat([shape(sub)]) : out;
    });
    const section = (...nodes) => { const el = d.createElement('div'); el.append(...nodes); return el; };

    const p = d.createElement('p');
    p.textContent = 'i. one\nii. two';
    lists.render(section(p));
    assert.deepStrictEqual(shape(p.querySelector('.dr-marked-list')), [['i.', 'one'], ['ii.', 'two']]);
    assert.strictEqual(p.firstChild.className, 'dr-marked-list', 'nothing is left before a list that was the whole paragraph');

    const link = d.createElement('a');
    link.textContent = 'Note';
    const lead = d.createElement('p');
    lead.append('Choose:', d.createElement('br'), 'A) see ', link, d.createElement('br'), 'B) two');
    lists.render(section(lead));
    assert.strictEqual(lead.firstChild.data, 'Choose:');
    assert.strictEqual(lead.childNodes[1].className, 'dr-marked-list', 'no break is left between the lead and the list');
    assert.deepStrictEqual(shape(lead.childNodes[1]), [['A)', 'see Note'], ['B)', 'two']]);
    assert.ok(lead.contains(link), 'the link is the same node, moved');


    const li = d.createElement('li');
    const indicator = d.createElement('div');
    const own = d.createElement('ul');
    li.append(indicator, 'Topic\na. sub\nb. more', own);
    lists.render(section(li));
    assert.deepStrictEqual(Array.from(li.childNodes).map((n) => n.className || n.nodeName), ['DIV', '#text', 'dr-marked-list dr-marked-sublist', 'UL'], 'a list in an item of Obsidian\'s is not a list in a list');
    assert.strictEqual(li.childNodes[1].data, 'Topic');
    assert.ok(li.firstChild === indicator && li.lastChild === own, "Obsidian's own nodes in the item stay where they were");

    const prose = d.createElement('p');
    prose.textContent = 'Mr. Smith\nDr. Who';
    const one = d.createElement('p');
    one.textContent = 'Intro\na. only one';
    lists.render(section(prose, one));
    assert.deepStrictEqual([prose.textContent, prose.childNodes.length, one.textContent, one.childNodes.length], ['Mr. Smith\nDr. Who', 1, 'Intro\na. only one', 1], 'words with full stops, or a lone item, are no list');
  });

  await check('lists in the editor: an item line is drawn as a line of Obsidian\'s numbered lists at its level, hung by its indent, the inset and its marker, held in a span as wide; its indent, the lines under it, prose and Obsidian\'s own lists are left to Obsidian', () => {
    const hang = (levels, mark) => `calc(${levels} * var(--list-indent, 40px) + 0px + var(--dr-inset) + ${mark}px)`;
    const style = (levels, mark) => `--dr-mark: ${mark}px; padding-inline-start: ${hang(levels, mark)}; text-indent: calc(-1 * ${hang(levels, mark)}); padding-block: var(--list-spacing)`;
    const draw = (doc) => {
      const set = dr.itemLines(EditorState.create({ doc }), 0, doc.length, (t) => t.length * 10, 4);
      const got = [];
      for (let it = set.iter(); it.value; it.next()) got.push(it.value.spec.widget ? [it.from, it.to, 'widget'] : [it.from, it.to, it.value.spec.class, (it.value.spec.attributes || {}).style]);
      return got;
    };
    const prefix = 'dr-list-prefix cm-formatting-list cm-formatting-list-ol';
    assert.deepStrictEqual(draw('a. one\n\ti) sub\n\twords\nMr. Smith\nplain'), [
      [0, 0, 'dr-marked-item HyperMD-list-line HyperMD-list-line-1', style(0, 30)],
      [0, 3, prefix, undefined],
      // A level in, as Obsidian's own "1." under "1." stands: one --list-indent, whatever the marker above it.
      [7, 7, 'dr-marked-item HyperMD-list-line HyperMD-list-line-2', style(1, 30)],
      [8, 11, prefix, undefined],
    ]);
    assert.deepStrictEqual(draw('1. one\n\t1. two\n\twords'), [], 'a list of Obsidian\'s own was laid out by the plugin');
  });

  await check('a line\'s inline Markdown read as live preview reads it: each element\'s place, its marks and what it holds, nested; a mark that opens on a space, an escaped one or a lone one is text', () => {
    const shape = (text) => dr.inlineParts(text).map(function walk(p) { return [p.kind, text.slice(p.from, p.to)].concat(p.parts.length ? [p.parts.map(walk)] : []); });
    assert.deepStrictEqual(shape('**Summary** and *more* ==hi== ~~no~~ `c`'), [['strong', '**Summary**'], ['em', '*more*'], ['highlight', '==hi=='], ['strike', '~~no~~'], ['code', '`c`']]);
    assert.deepStrictEqual(shape('**a *b* [[N]]** __u__ _v_ ***w***'), [['strong', '**a *b* [[N]]**', [['em', '*b*'], ['wikilink', '[[N]]']]], ['strong', '__u__'], ['em', '_v_'], ['strongem', '***w***']]);
    const link = dr.inlineParts('[[PM#Part|Prime]] [md](https://e.com) ![[N]] [^1] #tag $x$');
    assert.deepStrictEqual(link.map((p) => p.kind), ['wikilink', 'link', 'embed', 'footref', 'tag', 'math']);
    assert.deepStrictEqual([link[0].target, link[0].alias, link[1].label, link[1].url, link[4].name], [[2, 9], [10, 15], [19, 21], [23, 36], 'tag']);
    assert.deepStrictEqual(shape('a * b * c \\*d\\* snake_case_word 2 * 3 #1 x#y'), [], 'text was read as marks');
  });

  await check('an outline written as text (1.1., 1.2.1.) drawn as a list, nested by its numbers where there is no source; "1.1" without its stop only where it follows the item above; prose left be', async () => {
    const w = await world({ 'A.md': '' });
    const lists = feature(w, 'MarkedLists');
    const d = w.doc;
    const shape = (list) => Array.from(list.children).map((row) => [row.dataset.marker, Array.from(row.childNodes).filter((n) => !n.classList || !n.classList.contains('dr-marked-list')).map((n) => n.textContent).join('')]);
    const section = (...nodes) => { const el = d.createElement('div'); el.append(...nodes); return el; };
    const p = d.createElement('p');
    p.textContent = '1.1. one\n1.2. two\n1.2.1. deep';
    lists.render(section(p));
    // With no source (an embed), an outline number says how deep it is: 1.2.1. sits under 1.2.
    assert.deepStrictEqual(shape(p.querySelector('.dr-marked-list')), [['1.1.', 'one'], ['1.2.', 'two']]);
    assert.deepStrictEqual(shape(p.querySelector('.dr-marked-list .dr-marked-list')), [['1.2.1.', 'deep']]);
    const li = d.createElement('li');
    li.append('Intro\n1.1 Background\n1.2 Scope');
    lists.render(section(li));
    assert.deepStrictEqual(shape(li.querySelector('.dr-marked-list')), [['1.1', 'Background'], ['1.2', 'Scope']]);
    const prose = d.createElement('p');
    prose.textContent = '3.5 million\n4.2 billion';
    lists.render(section(prose));
    assert.strictEqual(prose.childNodes.length, 1, 'numbers with points are no list');

    const doc = '1.1. one\n3.5 million';
    const set = dr.itemLines(EditorState.create({ doc }), 0, doc.length, (t) => t.length * 10, 4);
    const got = [];
    for (let it = set.iter(); it.value; it.next()) got.push([it.from, it.to, it.value.spec.class]);
    assert.deepStrictEqual(got, [[0, 0, 'dr-marked-item HyperMD-list-line HyperMD-list-line-1'], [0, 5, 'dr-list-prefix cm-formatting-list cm-formatting-list-ol']]);

    // In such a list only the items are drawn, each at its level; a blank line, a line of words and the indent stay Obsidian's.
    const outline = '2. Division\n\ti. Summary\n\tWords\n\n\t2.1. Enumerated\n\t\ti. Summary\n\t\t\n\t\tii. Internal\n\nAfter\n\t\t\t';
    const lines = outline.split('\n');
    const at = (n) => lines.slice(0, n).reduce((sum, l) => sum + l.length + 1, 0);
    const drawn = [];
    for (let it = dr.itemLines(EditorState.create({ doc: outline }), 0, outline.length, (t) => t.length * 10, 4).iter(); it.value; it.next()) drawn.push([it.from, it.value.spec.widget ? 'widget' : it.value.spec.class]);
    const item = (n, level) => [[at(n), `dr-marked-item HyperMD-list-line HyperMD-list-line-${level}`], [at(n) + level - 1, 'dr-list-prefix cm-formatting-list cm-formatting-list-ol']];
    assert.deepStrictEqual(drawn, [...item(1, 2), ...item(4, 2), ...item(5, 3), ...item(7, 3)]);
  });

  await check('reading view: a list written as text made the list of Obsidian\'s own it would be with numbers, each item\'s label kept inside it; its whole extent found though Markdown splits it into blocks', () => {
    const L = '⁣';
    const note = ['Government', '1. [[Parliament]]', '\ti. **Summary**', '\t*Words*', '', '\t1.1. [[Cabinet]]', '\t\ti. ### Head', '', 'a. First', '\ti. sub', '', '\tii. sub2', 'b) Second', '', 'After.', '```', 'a. in code', 'b. in code', '```'];
    const { lines, made } = dr.asOwnLists(note);
    assert.deepStrictEqual([...made], [2, 5, 6, 8, 9, 11, 12]);
    assert.deepStrictEqual([lines[0], lines[2], lines[5], lines[6], lines[12]], ['Government', `\t1. ${L}i.${L} **Summary**`, `\t1. ${L}1.1.${L} [[Cabinet]]`, `\t\t1. ### ${L}i.${L} Head`, `1) ${L}b)${L} Second`]);
    // One list from "1. [[Parliament]]" to "b) Second", as Markdown reads items at the margin after blank lines, though it reads
    // the lines as written as a list, a paragraph, code and a paragraph; the words after and the fenced code are no list.
    assert.deepStrictEqual(dr.listExtents(lines, made), [{ from: 1, to: 12 }]);
    assert.deepStrictEqual(dr.listExtents(['1. one', 'more of it', '', 'Words.'], new Set([0])), [{ from: 0, to: 1 }], 'a paragraph after a blank line is in the list');
  });

  await check('a note\'s numbering: its lists are Obsidian\'s own, its `numbering` says how they read; each label worked out from the numbers Obsidian keeps', async () => {
    const outline = dr.parseNumbering(1.1);
    assert.deepStrictEqual([dr.parseNumbering('1 a i'), dr.parseNumbering(['a', 'i']), outline, dr.parseNumbering('1'), dr.parseNumbering('alpha'), dr.parseNumbering(undefined)],
      [{ outline: false, styles: ['1', 'a', 'i'] }, { outline: false, styles: ['a', 'i'] }, { outline: true, styles: [] }, null, null, null]);
    const mixed = dr.parseNumbering('1 a i');
    assert.deepStrictEqual([[1], [2, 3], [2, 3, 4], [1, 1, 1, 2]].map((p) => dr.labelOf(mixed, p)), ['1.', 'c.', 'iv.', '2.']);
    assert.deepStrictEqual([dr.labelOf(outline, [1, 2, 1]), dr.labelOf(dr.parseNumbering('A I'), [3, 4], ')')], ['1.2.1.', 'IV)']);
    // The numbers an item is under, read up the lines: past words that are more of an item, never past a bullet or words at the margin.
    const lines = ['1. Intro', '\tmore of intro', '\t1. Background', '\t2. Scope', '\t\t1. Detail', '- a bullet', '\t1. under it', 'words', '\t1. under words'];
    assert.deepStrictEqual([0, 2, 3, 4, 6, 8, 1].map((n) => dr.pathAt((i) => lines[i], n)), [[1], [1, 1], [1, 2], [1, 2, 1], [1], [1], null]);
    assert.deepStrictEqual(dr.toRealList(['one', '\tsub', '\t\tdeep', '\tmore', 'two', '- three']), ['1. one', '\t1. sub', '\t\t1. deep', '\t2. more', '2. two', '3. three']);
    assert.deepStrictEqual(dr.toRealList(['1. Intro', '1.1. Background', '1.2.1. Detail', 'a. Other'], '  '), ['1. Intro', '  1. Background', '    1. Detail', '2. Other'], 'an outline written flat is nested by its numbers');

    // An outline written as text made Obsidian's lists in place: only its numbers change, so the lines under them are under a list item again.
    const written = ['---', 'tags: [a]', '---', '2. [[Responsible government]]', '\ti. **Summary**', '\tWords.', '', '\t2.1. [[Parliamentary accountability]]', '\t\ti. **Summary**', '', '\t\tii. **Function**', '\t\t1. [[Parliamentary oversight]]', '\t2.2 Confidence', '3.5 million', '```', '1.1. in code', '```'];
    assert.deepStrictEqual(dr.outlineToReal(written), ['---', 'tags: [a]', '---', '2. [[Responsible government]]', '\ti. **Summary**', '\tWords.', '', '\t1. [[Parliamentary accountability]]', '\t\ti. **Summary**', '', '\t\tii. **Function**', '\t\t1. [[Parliamentary oversight]]', '\t2. Confidence', '3.5 million', '```', '1.1. in code', '```']);
    assert.deepStrictEqual(dr.outlineToReal(['1. Intro', '1.1. Background', '1.2.1. Detail']), ['1. Intro', '\t1. Background', '\t\t1. Detail'], 'an outline written flat is not nested by its numbers');

    // In live preview: the label in the number's place, the number as typed where the cursor is; a label no wider than the number left be.
    const doc = '1. Intro\n\t1. Background\n\t2. Scope';
    const draw = (cursor) => {
      const set = dr.numberedLines(EditorState.create({ doc, selection: { anchor: cursor } }), 0, doc.length, outline, (t) => t.length * 10, 4);
      const got = [];
      for (let it = set.iter(); it.value; it.next()) got.push(it.value.spec.widget ? [it.from, it.to, it.value.spec.widget.text] : [it.from, 'line', /\+ (\d+)px\)$/.exec(it.value.spec.attributes.style.split(';')[0])[1]]);
      return got;
    };
    // The whole marker, its space too, gives way to the label, so no part of Obsidian's marker is left beside it.
    assert.deepStrictEqual(draw(0), [[9, 'line', '50'], [10, 13, '1.1. '], [24, 'line', '50'], [25, 28, '1.2. ']]);
    assert.deepStrictEqual(draw(11), [[9, 'line', '30'], [24, 'line', '50'], [25, 28, '1.2. ']], 'the number is not shown as typed where the cursor is');

    // In reading view: each item of Obsidian's lists labelled, the lists left at Obsidian's indent.
    const w = await world({ 'A.md': '---\nnumbering: 1.1\n---\n1. Intro\n\t1. Background\n', 'B.md': '1. plain\n' });
    const lists = feature(w, 'MarkedLists');
    const d = w.doc;
    const section = d.createElement('div');
    const top = section.appendChild(d.createElement('ol'));
    const intro = top.appendChild(d.createElement('li'));
    intro.append('Intro');
    const sub = intro.appendChild(d.createElement('ol'));
    sub.setAttribute('start', '3');
    ['Background', 'Scope'].forEach((t) => sub.appendChild(d.createElement('li')).append(t));
    const bullets = intro.appendChild(d.createElement('ul'));
    bullets.appendChild(d.createElement('li')).append('a bullet');
    const plain = section.cloneNode(true);
    lists.render(section, { sourcePath: 'A.md' });
    assert.deepStrictEqual(Array.from(section.querySelectorAll('li')).map((li) => li.dataset.drNumber || '-'), ['1.', '1.3.', '1.4.', '-']);
    assert.ok(!section.querySelector('ol[style]'), 'a numbered list steps in by Obsidian\'s indent, not its widest label');
    lists.render(plain, { sourcePath: 'B.md' });
    assert.ok(!plain.querySelector('[data-dr-number]'), 'a note with no numbering is labelled');

    // The commands: the selected lines made one of Obsidian's lists, the note's numbering set; a change of it draws the editors again.
    let redrawn = 0;
    w.app.workspace.updateOptions = () => redrawn++;
    const sel = editor('one\n\tsub\ntwo');
    sel.select({ line: 0, ch: 0 }, { line: 2, ch: 3 });
    await open(w, 'B.md', sel);
    w.app.commands.executeCommandById('design-redux:make-outline-list');
    await settle(8);
    assert.strictEqual(sel.text, '1. one\n\t1. sub\n2. two');
    assert.strictEqual(String(w.plugin.notes.get(w.file('B.md'), 'numbering')), '1.1');
    w.app.metadataCache.trigger('changed', w.file('B.md'));
    assert.ok(redrawn > 0, 'the editors are not drawn again when the numbering changes');
    // With nothing selected, the outline command makes the whole note's outline numbers Obsidian's lists, in one change.
    const whole = editor('1. Intro\n\tWords.\n\n\t1.1. Background\n\t\tMore.', { line: 0, ch: 0 });
    await open(w, 'B.md', whole);
    w.app.commands.executeCommandById('design-redux:make-outline-list');
    await settle(8);
    assert.strictEqual(whole.text, '1. Intro\n\tWords.\n\n\t1. Background\n\t\tMore.');
    assert.strictEqual(whole.changes.length, 1);
  });

  await check('a property added where the properties stand: a row at the ledger\'s foot, Enter from the name to the value and Enter writes it; a name the note has is said in red; Escape takes it away; with none, the row is the ledger', async () => {
    const w = await world({ 'Logic/A.md': '---\nstatus: draft\n---\n', 'Logic/B.md': '---\ncourse: Logic\n---\n', 'Logic/C.md': 'x' });
    const sheets = overlays().length;
    const run = () => w.app.commands.commands['design-redux:add-property'].checkCallback(false);
    const key = (input, k) => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const typed = (input, text) => { input.value = text; input.dispatchEvent(new window.Event('input', { bubbles: true })); };
    const view = await open(w, 'Logic/A.md');
    const fresh = () => view.contentEl.querySelector('.markdown-source-view .dr-note-props .dr-ledger > .dr-prop-new');
    run();
    const row = fresh();
    assert.ok(row && row.previousElementSibling.dataset.key === 'status', 'the new row is not at the ledger\'s foot');
    assert.strictEqual(overlays().length, sheets, 'a sheet opened');
    const [name, value] = row.querySelectorAll('input');
    assert.deepStrictEqual([w.doc.activeElement, name.placeholder, value.placeholder], [name, 'name', 'value']);
    typed(name, 'status');
    key(name, 'Enter');
    assert.strictEqual(w.doc.activeElement, value, 'Enter in the name did not go to the value');
    key(value, 'Enter');
    await settle();
    assert.deepStrictEqual([name.getAttribute('aria-invalid'), row.querySelector('.dr-prop-why').textContent, w.plugin.notes.get(w.file('Logic/A.md'), 'status')], ['true', 'This note already has it.', 'draft']);
    typed(name, 'course');
    assert.ok(!row.hasAttribute('aria-invalid'), 'the red stayed once the name changed');
    typed(value, 'Logic');
    key(value, 'Enter');
    await settle();
    assert.deepStrictEqual([w.plugin.notes.get(w.file('Logic/A.md'), 'course'), !!fresh()], ['Logic', false]);
    await w.plugin.lastUndo.run();
    assert.ok(!('course' in w.plugin.notes.props(w.file('Logic/A.md'))), 'adding was not one Undo');
    run();
    key(fresh().querySelector('input'), 'Escape');
    assert.ok(!fresh(), 'Escape left the row');
    // Within the note: its text's menu and its tab's offer it; the library's own note menu, which says file-menu too, is not given it twice.
    const textMenu = new obsidian.Menu();
    w.app.workspace.trigger('editor-menu', textMenu, view.editor, view);
    textMenu.click('Add a property');
    assert.ok(fresh(), 'the text\'s menu did not open the row');
    key(fresh().querySelector('input'), 'Escape');
    const tabMenu = new obsidian.Menu();
    w.app.workspace.trigger('file-menu', tabMenu, w.file('Logic/A.md'), 'tab-header');
    assert.deepStrictEqual(tabMenu.titles(), ['Add a property']);
    const libraryMenu = new obsidian.Menu();
    w.app.workspace.trigger('file-menu', libraryMenu, w.file('Logic/A.md'), 'design-redux-library');
    w.app.workspace.trigger('file-menu', libraryMenu, w.file('Logic/A.md'), 'file-explorer-context-menu');
    assert.deepStrictEqual(libraryMenu.titles(), [], 'offered outside the note');
    // A note with no properties: the row is the ledger, and "name: value" in the name writes at once.
    const plain = await open(w, 'Logic/C.md');
    run();
    const first = plain.contentEl.querySelector('.markdown-source-view .dr-note-props .dr-ledger > .dr-prop-new');
    assert.ok(first, 'no row for a note without properties');
    typed(first.querySelector('input'), 'week: 3');
    key(first.querySelector('input'), 'Enter');
    await settle();
    assert.strictEqual(w.plugin.notes.get(w.file('Logic/C.md'), 'week'), 3);
  });

  await check('a link in a property\'s value opens what it links to, and Alt+Enter on the value its first; the rest of the row still edits the value', async () => {
    const w = await world({ 'Logic/A.md': '---\nrelated: "[[B]]"\nsee: ["[[Logic/C#Part|the part]]", plain]\n---\n', 'Logic/B.md': '', 'Logic/C.md': '' });
    const view = await open(w, 'Logic/A.md');
    const row = (k) => view.contentEl.querySelector(`.markdown-source-view .dr-prop[data-key="${k}"]`);
    const links = (k) => Array.from(row(k).querySelectorAll('.dr-prop-value .dr-link')).map((l) => [l.textContent, l.getAttribute('role'), l.getAttribute('tabindex')]);
    // Inside the value's button, so no Tab stop or role of its own: a control in a control is none to the keys.
    assert.deepStrictEqual([links('related'), links('see'), row('see').querySelector('.dr-prop-value').textContent], [[['B', null, null]], [['the part', null, null]], 'the part, plain']);
    const opened = [];
    const was = w.app.workspace.openLinkText;
    w.app.workspace.openLinkText = async (to, from, tab) => opened.push([to, from, tab]);
    row('related').querySelector('.dr-link').click();
    row('see').querySelector('.dr-prop-press').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', altKey: true, metaKey: true, bubbles: true, cancelable: true }));
    assert.ok(!row('see').querySelector('input'), 'Alt+Enter opened the value for editing');
    w.app.workspace.openLinkText = was;
    assert.deepStrictEqual(opened, [['B', 'Logic/A.md', false], ['Logic/C#Part', 'Logic/A.md', true]]);
    assert.ok(!row('related').querySelector('input'), 'a link pressed opened the value for editing');
    row('related').click();
    assert.strictEqual(row('related').querySelector('input').value, '[[B]]', 'the row no longer edits its value');
  });

  await check('a folder\'s form, learned from its notes: what half of them have (two at the least), in its usual order and spelling; a note shows those it lacks as empty rows to fill, a value wrong for its type red with why', async () => {
    const w = await world({
      'Books/A.md': '---\nauthor: Frege\nyear: 1879\nstatus: read\n---\n',
      'Books/B.md': '---\nAuthor: Hume\nyear: 1748\ncssclasses: [wide]\n---\n',
      'Books/C.md': '---\nauthor: Kant\nyear: soon\nmood: grim\n---\n',
      'Books/D.md': '',
      'Lone/E.md': '---\nauthor: Me\n---\n',
    });
    assert.deepStrictEqual(w.plugin.index.form(w.file('Books')), [{ key: 'author', values: ['Frege', 'Hume', 'Kant'] }, { key: 'year', values: ['1748', '1879', 'soon'] }]);
    assert.deepStrictEqual(w.plugin.index.form(w.file('Lone')), [], 'one note is no form');
    const types = { year: 'number' };
    w.app.metadataTypeManager = { getAssignedWidget: (k) => types[k], setType: (k, t) => { types[k] = t; } };
    const file = w.file('Books/D.md');
    const host = w.doc.body.appendChild(w.doc.createElement('div'));
    const draw = () => { host.textContent = ''; dr.drawLedger(w.plugin, host, file, draw); };
    draw();
    const rows = () => Array.from(host.querySelectorAll('.dr-prop')).map((r) => [r.dataset.key, r.querySelector('.dr-prop-value').textContent, r.dataset.form || '']);
    assert.deepStrictEqual(rows(), [['author', '—', 'true'], ['year', '—', 'true']]);
    // An empty row filled where it stands is written to the note, and becomes the note's own.
    host.querySelector('.dr-prop[data-key="author"]').click();
    const input = host.querySelector('.dr-prop input');
    input.value = 'Mill';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    assert.strictEqual(w.plugin.notes.get(file, 'author'), 'Mill');
    assert.deepStrictEqual(rows(), [['author', 'Mill', ''], ['year', '—', 'true']]);
    // A note with its own, the form's it lacks after them; a value its type can't read red, the reason with it.
    const c = w.file('Books/C.md');
    host.textContent = '';
    dr.drawLedger(w.plugin, host, c, () => {});
    assert.deepStrictEqual(Array.from(host.querySelectorAll('.dr-prop')).map((r) => r.dataset.key), ['author', 'year', 'mood']);
    assert.strictEqual(host.querySelector('.dr-prop[data-key="year"] .dr-prop-why').textContent, 'not a number');
    assert.ok(!host.querySelector('.dr-prop[data-key="author"] .dr-prop-why'));
    // A row's menu: what applies to the note's own property, and to one of the form's it lacks.
    const titles = (f, k) => dr.propertyMenu(w.plugin, f, k).titles();
    assert.deepStrictEqual(titles(c, 'year').slice().sort(), ['Add a property', 'Give this value to the folder…', 'Notes here without it', 'Notes with this value', 'Remove', 'Remove everywhere…', 'Rename everywhere…', 'Rename this value everywhere…', 'Rename…', 'Type'].sort());
    assert.deepStrictEqual(titles(file, 'year').slice().sort(), ['Add a property', 'Notes here without it', 'Remove everywhere…', 'Rename everywhere…', 'Type'].sort());
    const type = dr.propertyMenu(w.plugin, c, 'year').items.find((i) => i.title === 'Type');
    assert.deepStrictEqual(type.submenu.titles(), ['Text', 'List', 'Number', 'Checkbox', 'Date', 'Date & time']);
    assert.deepStrictEqual(type.submenu.items.filter((i) => i.checked).map((i) => i.title), ['Number']);
    // Notes with this value: the library's page, filtered.
    await dr.propertyMenu(w.plugin, c, 'author').click('Notes with this value');
    await settle();
    const screen = w.app.workspace.getLeavesOfType('design-redux-browse')[0].view.screen;
    assert.deepStrictEqual([screen.filter.prop, screen.filterName], ['author=Kant', 'author: Kant']);
    host.remove();
  });

  await check('the ledger edits a value in the browser\'s own field for its kind: a date, a date and time, a number; one written another way stays text, never emptied; a yes or no turns where it stands', async () => {
    const w = await world({ 'A.md': '---\ndue: "2026-01-05"\nat: "2026-01-05T09:30"\nsize: 3\nloose: next week\ndone: false\n---\n' });
    const file = w.file('A.md');
    const host = w.doc.body.appendChild(w.doc.createElement('div'));
    const draw = () => { host.textContent = ''; dr.drawLedger(w.plugin, host, file, draw); };
    draw();
    const open = (key) => { host.querySelector(`.dr-prop[data-key="${key}"]`).click(); return host.querySelector('.dr-prop input'); };
    const enter = async (input, value) => { input.value = value; input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle(); };
    let input = open('due');
    assert.deepStrictEqual([input.type, input.value], ['date', '2026-01-05']);
    await enter(input, '2026-02-01');
    input = open('at');
    assert.deepStrictEqual([input.type, input.value], ['datetime-local', '2026-01-05T09:30']);
    await enter(input, '2026-01-05T10:00');
    input = open('size');
    assert.strictEqual(input.type, 'number');
    await enter(input, '4.5');
    input = open('loose');
    assert.strictEqual(input.type, 'text', 'a value that is no date took a date field');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    host.querySelector('.dr-prop[data-key="done"]').click();
    await settle();
    assert.ok(!host.querySelector('.dr-prop input'), 'a yes or no opened a field');
    assert.deepStrictEqual(w.plugin.notes.props(file), { due: '2026-02-01', at: '2026-01-05T10:00', size: 4.5, loose: 'next week', done: true });
    // A date written another way is never handed to a date field (which would empty it).
    const probe = w.doc.createElement('input');
    assert.deepStrictEqual([dr.nativeField(probe, 'date', 'Jan 5'), probe.type], [false, 'text']);
    // Obsidian's own type for a property decides, where it keeps one: typed as a number, "7" is written as 7.
    w.app.metadataTypeManager = { getAssignedWidget: (key) => (key === 'count' ? 'number' : null) };
    assert.deepStrictEqual([dr.valueKind(w.plugin, 'count', ''), dr.valueKind(w.plugin, 'other', 'x'), dr.parseValue('7', '', 'number')], ['number', 'text', 7]);
    // A value added, or filled in where the note had none, is written as its type has it; one with no type, as YAML reads it.
    w.app.metadataTypeManager = { getAssignedWidget: (key) => (key === 'count' ? 'number' : null), properties: { tags: { widget: 'tags' }, topics: { widget: 'multitext' }, zip: { widget: 'text' }, done: { widget: 'checkbox' } } };
    const typed = (key, text) => dr.typedValue(w.app, key, text);
    assert.deepStrictEqual(
      [typed('count', '7'), typed('count', 'seven'), typed('tags', 'one, #two'), typed('topics', 'a, b'), typed('topics', ''), typed('zip', '1999'), typed('done', 'yes'), typed('new', '1999'), typed('new', '01234'), typed('new', 'true'), typed('new', 'words'), typed('new', '')],
      [7, 'seven', ['one', 'two'], ['a', 'b'], [], '1999', true, 1999, '01234', true, 'words', '']
    );
    delete w.app.metadataTypeManager;
  });

  await check('a note out of the vault: copied as formatted text and as its Markdown, its properties left out', async () => {
    const w = await world({ 'A.md': '---\nstatus: draft\n---\n# Title\n\nA line with [[B]].\n' });
    const file = w.file('A.md');
    const out = feature(w, 'NoteOut');
    assert.strictEqual(dr.noteBody('---\na: 1\n---\nbody'), 'body');
    const written = [];
    global.XMLSerializer = window.XMLSerializer;
    global.ClipboardItem = class { constructor(items) { this.items = items; } };
    Object.defineProperty(window.navigator, 'clipboard', { value: { write: async (items) => written.push(...items), writeText: async () => {} }, configurable: true });
    assert.strictEqual(await out.copyFormatted(file), true);
    const html = await written[0].items['text/html'].text();
    const plain = await written[0].items['text/plain'].text();
    assert.ok(html.includes('# Title') && !html.includes('status'), `the formatted copy was ${html}`);
    assert.strictEqual(plain, '# Title\n\nA line with [[B]].\n');
  });

  await check('the HTML a note holds: a disclosure round the selection and taken off, a heading group and taken apart, a progress bar inserted and stepped; in reading view a bar is a slider whose keys write its value into the text', async () => {
    // A disclosure: the first line the summary (a heading's marks left off), the rest Markdown still; the same command opens it again.
    const folded = dr.toggleDetails('## Proof\nBy induction.\n\nDone.');
    assert.strictEqual(folded, '<details>\n<summary>Proof</summary>\n\nBy induction.\n\nDone.\n\n</details>');
    assert.strictEqual(dr.toggleDetails(folded), 'Proof\nBy induction.\n\nDone.');
    assert.strictEqual(dr.toggleDetails('a < b'), '<details>\n<summary>a &lt; b</summary>\n\n\n\n</details>');
    // A heading group: the heading and the line under it; only a heading starts one.
    const grouped = dr.toggleHeadingGroup('## Logic\nA first course');
    assert.strictEqual(grouped, '<hgroup>\n<h2>Logic</h2>\n<p>A first course</p>\n</hgroup>');
    assert.strictEqual(dr.toggleHeadingGroup(grouped), '## Logic\nA first course');
    assert.strictEqual(dr.toggleHeadingGroup('plain\nline'), null);
    // A progress bar: found, set within its most, on its steps.
    const text = `a ${dr.progressTag(3, 10)} b <progress max="1" value="0.2"></progress>`;
    const bars = (t) => dr.controlsOf(t, 'progress').map((b) => dr.barOf(t, b));
    const set = (t, i, v) => dr.applyChanges(t, dr.controlChanges(t, 'progress', i, v));
    assert.deepStrictEqual(bars(text), [{ value: 3, max: 10 }, { value: 0.2, max: 1 }]);
    assert.deepStrictEqual(bars(set(text, 0, 14)).map((b) => b.value), [10, 0.2]);
    assert.deepStrictEqual(bars(set(text, 1, 0.3)).map((b) => b.value), [3, 0.3]);
    assert.strictEqual(set('<progress max=4></progress>', 0, 2), '<progress max=4 value="2"></progress>', 'a bar with no value given one');
    assert.strictEqual(dr.clampProgress(-2, 10), 0);

    const w = await world({ 'A.md': '# Plan\n\nDone so far: <progress value="2" max="5"></progress>\n' });
    const html = feature(w, 'NoteHtml');
    const controls = feature(w, 'NoteControls');
    const run = (id, ed) => { w.app.workspace.activeEditor = { editor: ed }; return html.actions().concat(controls.actions()).find((a) => a.id === id).run({ editor: ed }); };
    const ed = editor('## Logic\nA first course\n\nText', { line: 0, ch: 3 });
    run('group-heading', ed);
    assert.strictEqual(ed.getValue(), '<hgroup>\n<h2>Logic</h2>\n<p>A first course</p>\n</hgroup>\n\nText');
    ed.setCursor({ line: 1, ch: 2 });
    run('group-heading', ed);
    assert.strictEqual(ed.getValue(), '## Logic\nA first course\n\nText');
    const bar = editor('', { line: 0, ch: 0 });
    run('insert-progress', bar);
    bar.setCursor({ line: 0, ch: 3 });
    run('progress-up', bar);
    run('progress-up', bar);
    run('progress-down', bar);
    assert.strictEqual(bar.getValue(), '<progress value="1" max="10"></progress>');
    const sel = editor('Title line\nbody', { line: 0, ch: 0 });
    sel.setSelection({ line: 0, ch: 0 }, { line: 1, ch: 4 });
    run('disclose-selection', sel);
    assert.strictEqual(sel.getValue(), '<details>\n<summary>Title line</summary>\n\nbody\n\n</details>');

    // Reading view: the block Obsidian drew from lines 2 to 2, its bar a slider; the keys set it, and the value is written once they rest.
    const section = w.doc.body.appendChild(w.doc.createElement('div'));
    section.className = 'markdown-preview-section';
    const block = section.appendChild(w.doc.createElement('div'));
    const p = block.appendChild(w.doc.createElement('p'));
    const drawn = p.appendChild(w.doc.createElement('progress'));
    drawn.max = 5;
    drawn.value = 2;
    controls.listenIn(block, { sourcePath: 'A.md', getSectionInfo: () => ({ lineStart: 2, lineEnd: 2 }) });
    assert.deepStrictEqual([drawn.getAttribute('role'), drawn.getAttribute('tabindex'), drawn.getAttribute('aria-valuenow'), drawn.getAttribute('aria-valuemax')], ['slider', '0', '2', '5']);
    const key = (k) => drawn.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('ArrowRight');
    key('ArrowRight');
    assert.strictEqual(drawn.getAttribute('aria-valuenow'), '4');
    await new Promise((r) => setTimeout(r, 350));
    assert.strictEqual(await w.app.vault.read(w.file('A.md')), '# Plan\n\nDone so far: <progress value="4" max="5"></progress>\n');
    key('End');
    await new Promise((r) => setTimeout(r, 350));
    assert.ok((await w.app.vault.read(w.file('A.md'))).includes('value="5"'), 'End did not fill the bar');
  });

  await check('HTML that holds Markdown is found as on GitHub: a blank line round the Markdown, the closing tag alone on its line, the ones inside it too; code, the properties and words about a tag passed over', () => {
    const note = [
      '---', 'a: <div>', '---',
      '<details>', '<summary>Proof</summary>', '', 'By **induction**.', '', '<div style="columns: 2">', '', 'Inner', '', '</div>', '', '</details>',
      '', '<div>tight</div>',
      '<div>', 'closed before a blank line', '</div>',
      '', '<aside>', '', '```', '</aside>', '```', 'Use `</aside>` here', '', '</aside>',
      '<section>', '', 'text</section>',
    ];
    const found = dr.htmlBlocks(note);
    assert.deepStrictEqual(found.map((b) => [b.name, b.from, b.to, b.head, b.inner.map((i) => [i.name, i.from, i.to, i.head])]), [
      ['details', 3, 14, 4, [['div', 8, 12, 8]]],
      ['aside', 21, 28, 21, []],
    ]);
    assert.strictEqual(dr.inHtmlBlock(note.join('\n'), 15, 20), false);
    assert.strictEqual(dr.inHtmlBlock(note.join('\n'), 10, 10), true);
  });

  await check('Add HTML… names each part in plain words with the markup it writes, and writes it round the selection or the cursor\'s line, a block on lines of its own; what to type over, or the value to change, left selected', async () => {
    const part = (name) => dr.HTML_PARTS.find((p) => p.name === name);
    assert.deepStrictEqual(dr.writeHtml(part('Coloured text').markup, 'Warning'), { text: '<span style="color: red">Warning</span>', select: [20, 23] });
    assert.deepStrictEqual(dr.writeHtml(part('Coloured text').markup), { text: '<span style="color: red">Text</span>', select: [25, 29] });
    assert.deepStrictEqual(dr.writeHtml(part('A line break inside a line').markup, 'one'), { text: 'one<br>', select: null });
    assert.deepStrictEqual(dr.writeHtml(part('Text in a box').markup, 'Note'), { text: '<div style="border: 1px solid; padding: 1em">\n\nNote\n\n</div>', select: [20, 29] });
    assert.deepStrictEqual(dr.writeHtml(part('A page break when printed or exported to PDF').markup, 'End'), { text: 'End\n\n<div style="break-after: page"></div>\n', select: null });
    assert.deepStrictEqual(dr.writeHtml(part('A web page or video in the note').markup), { text: '<iframe src="https://example.com" style="width: 100%; height: 400px; border: 0"></iframe>\n', select: [13, 32] });
    assert.deepStrictEqual(dr.htmlBlocks(dr.writeHtml(part('Parts in a grid').markup).text.split('\n'))[0].inner.map((b) => b.name), ['div', 'div', 'div']);
    assert.deepStrictEqual(dr.htmlBlocks(dr.writeHtml(part('Two parts side by side').markup).text.split('\n'))[0].inner.map((b) => b.name), ['div', 'div']);
    assert.strictEqual(dr.shownHtml(part('Text that folds under a summary').markup), '<details> <summary>Summary</summary> Text that folds </details>');
    // Every part is named, shown without its marks, and a block that holds Markdown is found as one.
    dr.HTML_PARTS.forEach((p) => {
      assert.ok(p.name && !/[⟦⟧⟨⟩§]/.test(dr.shownHtml(p.markup)), p.name);
      const { text } = dr.writeHtml(p.markup);
      assert.ok(!text.includes('§'), `${p.name} is written with its group named`);
      // Found whole: from its first line to its last, as one element or as elements one after another.
      const lines = text.split('\n');
      const found = dr.htmlBlocks(lines);
      if (/^<(details|div|figure|blockquote|fieldset)/.test(text) && text.includes('\n\n')) assert.ok(found.length && found[0].from === 0 && found[found.length - 1].to === lines.length - 1, `${p.name} is not found as HTML holding Markdown`);
    });
    // A group is named as the note has none yet, the same for each of its parts.
    const choices = part('Choices of which one is picked').markup;
    assert.deepStrictEqual(Array.from(dr.writeHtml(choices, '', 'Pick <input type="radio" name="group">').text.matchAll(/name="([^"]+)"/g)).map((m) => m[1]), ['group-2', 'group-2', 'group-2']);
    assert.ok(dr.shownHtml(choices).includes('name="group"'));

    const w = await world({ 'A.md': 'x' });
    const html = feature(w, 'NoteHtml');
    const add = async (ed, name) => {
      const done = html.actions().find((a) => a.id === 'add-html').run({ editor: ed });
      await settle();
      const m = front();
      assert.deepStrictEqual(m.getItems().map((i) => m.getItemText(i)), dr.HTML_PARTS.map((p) => p.name));
      m.pick(part(name));
      await done;
    };
    const ed = editor('Intro\nA line to fold\nAfter', { line: 1, ch: 3 });
    await add(ed, 'Text in columns');
    assert.strictEqual(ed.getValue(), 'Intro\n\n<div style="columns: 2">\n\nA line to fold\n\n</div>\n\nAfter');
    assert.strictEqual(ed.getSelection(), '2');
    const empty = editor('', { line: 0, ch: 0 });
    await add(empty, 'Text that folds under a summary');
    assert.strictEqual(empty.getValue(), '<details>\n<summary>Summary</summary>\n\nText that folds\n\n</details>');
    assert.strictEqual(empty.getSelection(), 'Text that folds');
    const word = editor('Press Ctrl now', { line: 0, ch: 6 });
    word.setSelection({ line: 0, ch: 6 }, { line: 0, ch: 10 });
    await add(word, 'A key on the keyboard');
    assert.strictEqual(word.getValue(), 'Press <kbd>Ctrl</kbd> now');
    assert.deepStrictEqual(word.getCursor(), { line: 0, ch: 21 });
  });

  check.done();
})();
