/*
 * HTML in a note, past adding it: the element round the cursor found, taken
 * off and changed, its values selected; and the parts built on it.
 */
const assert = require('assert');
const { load, world, suite, settle, front } = require('./harness.js');
const answer = async (value) => { await settle(); const m = front(); m.contentEl.querySelector('input').value = value; m.contentEl.querySelector('.dr-sheet-actions > .dr-button:last-child').click(); await settle(); };
const { editor } = require('./editor.js');

const dr = load();
const check = suite('html');
const feature = (w, name) => w.plugin.features.find((f) => f.constructor.name === name);

(async () => {
  await check('the element round a place in the text is the innermost written there; code and a label are passed over', () => {
    const text = 'A <span style="color: red">red <b>bold</b></span> word `<i>not</i>`';
    const at = (i) => { const el = dr.htmlAt(text, i); return el && el.name; };
    assert.strictEqual(at(text.indexOf('red <')), 'span');
    assert.strictEqual(at(text.indexOf('bold')), 'b');
    assert.strictEqual(at(text.indexOf('not')), null);
    assert.strictEqual(at(0), null);
    const fold = '<details>\n<summary>Proof</summary>\n\nBy cases.\n\n</details>';
    assert.strictEqual(dr.htmlAt(fold, fold.indexOf('Proof')).name, 'details');
    assert.strictEqual(dr.htmlAt('<br> and <img src="x.png">', 1).name, 'br');
  });

  await check('taken off, an element keeps its words: a block its Markdown, a label a line of its own, an annotation dropped', () => {
    const off = (text, word) => dr.takeOff(text, dr.htmlAt(text, text.indexOf(word))).text;
    assert.strictEqual(off('Say <span style="color: red">it **loud**</span> now', 'loud'), 'Say it **loud** now');
    assert.strictEqual(off('Top\n\n<div style="columns: 2">\n\n- one\n- two\n\n</div>\n\nEnd', 'one'), 'Top\n\n- one\n- two\n\nEnd');
    assert.strictEqual(off('<details>\n<summary>Proof</summary>\n\nBy cases.\n\n</details>', 'cases'), 'Proof\n\nBy cases.');
    assert.strictEqual(off('<fieldset>\n<legend>Title</legend>\n\nText\n\n</fieldset>', 'Text'), 'Title\n\nText');
    assert.strictEqual(off('<figure>\n\n![[A.png]]\n\n<figcaption>A view</figcaption>\n\n</figure>', 'A.png'), '![[A.png]]\n\nA view');
    assert.strictEqual(off('<ruby>Words<rt>Said</rt></ruby>', 'Words'), 'Words');
    assert.strictEqual(off('Line<br>next', 'br') , 'Linenext');
  });

  await check('an element\'s values are a style\'s values one by one, then the other attributes\' whole', () => {
    const text = '<div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 1em" title="Grid">';
    const el = { from: 0, openTo: text.length };
    assert.deepStrictEqual(dr.htmlValues(text, el).map(([a, b]) => text.slice(a, b)), ['grid', 'repeat(3, 1fr)', '1em', 'Grid']);
    const bar = '<progress value=3 max="10"></progress>';
    assert.deepStrictEqual(dr.htmlValues(bar, { from: 0, openTo: bar.indexOf('>') + 1 }).map(([a, b]) => bar.slice(a, b)), ['3', '10']);
  });

  await check('in the editor: the HTML round the cursor taken off, changed for another part round the same words, its values selected in turn; offered only in HTML', async () => {
    const w = await world({ 'A.md': 'x' });
    const html = feature(w, 'NoteHtml');
    const act = (id) => html.actions().find((a) => a.id === id);
    const plain = editor('No HTML here', { line: 0, ch: 3 });
    assert.strictEqual(act('take-html-off').when({ editor: plain }), false);

    const box = editor('Top\n\n<div style="border: 1px solid; padding: 1em">\n\nIn a box\n\n</div>\n\nEnd', { line: 4, ch: 2 });
    assert.strictEqual(act('change-html').when({ editor: box }), true);
    act('select-html-value').run({ editor: box });
    assert.strictEqual(box.getSelection(), '1px solid');
    act('select-html-value').run({ editor: box });
    assert.strictEqual(box.getSelection(), '1em');
    act('select-html-value').run({ editor: box });
    assert.strictEqual(box.getSelection(), '1px solid');

    box.setCursor({ line: 4, ch: 2 });
    const done = act('change-html').run({ editor: box });
    await settle();
    const m = front();
    assert.ok(m.getItems().every((p) => dr.isBlockHtml(p.markup)), 'a block is offered blocks');
    m.pick(m.getItems().find((p) => p.name === 'Text on a shaded ground'));
    await done;
    assert.strictEqual(box.getValue(), 'Top\n\n<div style="background: rgb(128 128 128 / 15%); padding: 1em">\n\nIn a box\n\n</div>\n\nEnd');
    assert.strictEqual(box.getSelection(), 'rgb(128 128 128 / 15%)');

    box.setCursor({ line: 4, ch: 2 });
    act('take-html-off').run({ editor: box });
    assert.strictEqual(box.getValue(), 'Top\n\nIn a box\n\nEnd');
    assert.strictEqual(box.getSelection(), 'In a box');
  });

  await check('HTML a person wrote kept as a part: its words where the selection goes, its first label or value to change; offered first by Add HTML…, and forgotten again', async () => {
    assert.strictEqual(dr.partOf('<span style="color: teal; font-weight: 600">Note</span>'), '<span style="color: ⟨teal⟩; font-weight: 600">⟦Note⟧</span>');
    assert.strictEqual(dr.partOf('<fieldset style="padding: 1em">\n<legend>Aims</legend>\n\n- one\n- two\n\n</fieldset>\n'), '<fieldset style="padding: 1em">\n<legend>⟨Aims⟩</legend>\n\n⟦- one\n- two⟧\n\n</fieldset>');
    assert.strictEqual(dr.partOf('<hr> <br>'), '<hr> <br>');
    assert.strictEqual(dr.partOf('no html'), null);
    assert.strictEqual(dr.partOf('<b>⟦x⟧</b>'), '<b>⟦[x]⟧</b>');

    const w = await world({ 'A.md': 'x' });
    const html = feature(w, 'NoteHtml');
    const act = (id) => html.actions().find((a) => a.id === id);
    assert.strictEqual(act('forget-html-part').when({}), false);
    const ed = editor('<span style="color: teal">Note</span>', { line: 0, ch: 0 });
    ed.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 37 });
    const kept = act('keep-html-part').run({ editor: ed });
    await answer('Teal note');
    await kept;
    assert.deepStrictEqual(w.plugin.settings.htmlParts, [{ name: 'Teal note', markup: '<span style="color: ⟨teal⟩">⟦Note⟧</span>' }]);

    const into = editor('A word here', { line: 0, ch: 2 });
    into.setSelection({ line: 0, ch: 2 }, { line: 0, ch: 6 });
    const added = act('add-html').run({ editor: into });
    await settle();
    const m = front();
    assert.strictEqual(m.getItemText(m.getItems()[0]), 'Teal note');
    m.pick(m.getItems()[0]);
    await added;
    assert.strictEqual(into.getValue(), 'A <span style="color: teal">word</span> here');
    assert.strictEqual(into.getSelection(), 'teal');

    const forgot = act('forget-html-part').run({});
    await settle();
    front().pick(w.plugin.settings.htmlParts[0]);
    await forgot;
    assert.deepStrictEqual(w.plugin.settings.htmlParts, []);
  });

  await check('a note exported as a web page: one .html beside it, its properties left out, a plain style with it; a file of that name not made by an export replaced only on a yes', async () => {
    const w = await world({ 'Politics/Note.md': '---\nstatus: draft\n---\n# Aims\nText', 'Politics/Mine.html': '<p>my own</p>' });
    const out = feature(w, 'NoteOut');
    const run = (file) => out.actions().find((a) => a.id === 'export-web-page').run({ file: w.file(file) });
    await run('Politics/Note.md');
    const page = await w.app.vault.read(w.file('Politics/Note.html'));
    assert.match(page, /^<!doctype html>\n<html lang="en">/);
    assert.match(page, /<meta name="generator" content="Design Redux">/);
    assert.match(page, /<title>Note<\/title>/);
    assert.match(page, /<h1 class="title">Note<\/h1>/);
    assert.ok(page.includes('# Aims\nText') && !page.includes('status: draft'), 'the note\'s text, without its properties');
    await w.app.vault.modify(w.file('Politics/Note.md'), 'Changed');
    await run('Politics/Note.md');
    assert.ok((await w.app.vault.read(w.file('Politics/Note.html'))).includes('Changed'), 'its own export replaced without asking');

    await w.app.vault.rename(w.file('Politics/Note.md'), 'Politics/Mine.md');
    const asked = run('Politics/Mine.md');
    await new Promise((r) => setTimeout(r, 200));
    await settle();
    front().close();
    await asked;
    assert.strictEqual(await w.app.vault.read(w.file('Politics/Mine.html')), '<p>my own</p>');
  });

  await check('a control set is written into the note: a box ticked or not, a fold open or not, a radio picked and the rest of its group left, a list\'s choice; nothing where it is so already', () => {
    const set = (text, kind, index, value, from) => dr.applyChanges(text, dr.controlChanges(text, kind, index, value, from));
    assert.strictEqual(set('<input type="checkbox"> <input type="checkbox">', 'checkbox', 1, true), '<input type="checkbox"> <input type="checkbox" checked>');
    assert.strictEqual(set('<input type="checkbox" checked/>', 'checkbox', 0, false), '<input type="checkbox"/>');
    assert.deepStrictEqual(dr.controlChanges('<input type="checkbox" title="is checked now">', 'checkbox', 0, false), []);
    assert.strictEqual(set('<input type="radio" name="a" checked> <input type="radio" name="a"> <input type="radio" name="b" checked>', 'radio', 1, true), '<input type="radio" name="a"> <input type="radio" name="a" checked> <input type="radio" name="b" checked>');
    assert.strictEqual(set('<select><option selected>a</option><option>b</option></select>', 'select', 0, 1), '<select><option>a</option><option selected>b</option></select>');
    assert.strictEqual(set('<details>\n<summary>s</summary>\n\nx\n\n</details>', 'details', 0, true), '<details open>\n<summary>s</summary>\n\nx\n\n</details>');
    assert.strictEqual(set('<details open><summary>a</summary></details>\n<details open><summary>b</summary></details>', 'details', 0, false, 10), '<details open><summary>a</summary></details>\n<details><summary>b</summary></details>');
    assert.deepStrictEqual(dr.controlChanges('`<input type="checkbox">`', 'checkbox', 0, true), []);
  });

  await check('totals drawn from the note: its tasks done of all, the sum of a column of its tables, Markdown\'s and HTML\'s; code passed over', () => {
    const note = '- [x] one\n- [ ] two\n1. [-] three\n```\n- [ ] not\n```\n\n| Item | Price |\n| --- | ---: |\n| Tea | 2.50 |\n| Cake | €3 |\n| Note | n/a |\n\n| price |\n|---|\n| 4 |';
    assert.deepStrictEqual(dr.tasksOf(note), { done: 2, all: 3 });
    assert.strictEqual(dr.columnSum(note, 'Price'), 9.5);
    assert.strictEqual(dr.columnSum(note, 'Nothing'), 0);
    const doc = new (require('jsdom').JSDOM)('<p><progress data-of="tasks"></progress><output data-sum="Price"></output><progress value="1"></progress></p>').window.document;
    dr.fillTotals(doc.body, note);
    const [bar, , own] = doc.querySelectorAll('progress, output');
    assert.deepStrictEqual([bar.value, bar.max, bar.getAttribute('aria-valuetext'), doc.querySelector('output').textContent, own.value], [2, 3, '2 of 3 done', '9.5', 1]);
    assert.strictEqual(dr.controlsOf('<progress data-of="tasks"></progress><progress value="2" max="5"></progress>', 'progress').length, 1, 'a bar of the tasks is drawn, not set');
    // A table written in HTML is summed too: its heading row names the columns, a joined cell is counted once, its tags left out.
    const html = '<table>\n<tr><th>Item</th><th><b>Price</b></th></tr>\n<tr><td>Tea</td><td rowspan="2">2.50</td></tr>\n<tr><td>More tea</td></tr>\n<tr><td>Cake</td><td><span style="font-size: 1.5em">3</span></td></tr>\n</table>';
    assert.strictEqual(dr.columnSum(html, 'price'), 5.5);
    assert.strictEqual(dr.columnSum(`${note}\n\n${html}`, 'Price'), 15);
    // Read other ways: the average, the least, the most, how many numbers; none to read is nothing.
    assert.deepStrictEqual(['average', 'min', 'max', 'count'].map((r) => dr.columnTotal(note, 'Price', r)), [3.17, 2.5, 4, 3]);
    assert.deepStrictEqual(['sum', 'average', 'min', 'count'].map((r) => dr.columnTotal(note, 'Nothing', r)), [0, '', '', 0]);
    const outs = new (require('jsdom').JSDOM)('<p><output data-average="Price"></output><output data-count="price"></output></p>').window.document;
    dr.fillTotals(outs.body, note);
    assert.deepStrictEqual(Array.from(outs.querySelectorAll('output')).map((o) => o.textContent), ['3.17', '3']);
  });

  await check('a field filled in is written as its value: text (quotes and ampersands written as HTML writes them), a date, a slider; an <input> with no type is text; a password is no note\'s', () => {
    const set = (text, index, value) => dr.applyChanges(text, dr.controlChanges(text, 'field', index, value));
    const note = 'Name <input type="text" value="Ann"> Due <input type="date"> Level <input type="range" min="0" max="10" value="4"> <input> <input type="password">';
    assert.strictEqual(dr.controlsOf(note, 'field').length, 4);
    assert.strictEqual(set(note, 0, 'Ann "B" & co'), note.replace('value="Ann"', 'value="Ann &quot;B&quot; &amp; co"'));
    assert.strictEqual(set(note, 1, '2026-12-01'), note.replace('type="date">', 'type="date" value="2026-12-01">'));
    assert.strictEqual(set(note, 2, '7'), note.replace('value="4"', 'value="7"'));
    assert.deepStrictEqual(dr.controlChanges(note, 'field', 0, 'Ann'), [], 'so already');
    const amp = set(note, 0, 'a & b');
    assert.deepStrictEqual(dr.controlChanges(amp, 'field', 0, 'a & b'), [], 'an ampersand read back as written');
  });

  await check('folds of a named group: one opened closes the others, written as one change; one closed alone is closed; drawn by group, one opened closing the others of its view, their closing not written', async () => {
    const group = '<details name="g" open>\n<summary>A</summary>\n\nOne\n\n</details>\n\n<details name="g">\n<summary>B</summary>\n\nTwo\n\n</details>\n\n<details>\n<summary>C</summary>\n\nThree\n\n</details>';
    const set = (text, index, value) => dr.applyChanges(text, dr.controlChanges(text, 'details', index, value));
    const opened = set(group, 1, true);
    assert.deepStrictEqual(Array.from(opened.matchAll(/<details[^>]*>/g)).map((m) => m[0]), ['<details name="g">', '<details name="g" open>', '<details>']);
    assert.ok(set(group, 0, false).startsWith('<details name="g">'));
    assert.strictEqual(set(group, 2, true), group.replace('<details>', '<details open>'), 'a fold in no group opens alone');

    const w = await world({ 'A.md': group });
    const controls = feature(w, 'NoteControls');
    const section = w.doc.body.appendChild(w.doc.createElement('div'));
    section.className = 'markdown-preview-section';
    const block = section.appendChild(w.doc.createElement('div'));
    ['A', 'B'].forEach((name, i) => { const d = block.appendChild(w.doc.createElement('details')); d.setAttribute('name', 'g'); d.open = i === 0; });
    // Drawn by group, not by name: the browser would keep one open in the whole window, across a note's two views.
    dr.drawGroups(block);
    const [a, b] = block.querySelectorAll('details');
    assert.deepStrictEqual([a.getAttribute('name'), a.getAttribute('data-dr-group')], [null, 'g']);
    controls.listenIn(block, { sourcePath: 'A.md', getSectionInfo: () => ({ lineStart: 0, lineEnd: 13 }) });
    // One opened: the other of its view closed at once, and both written as one change; its closing is not written.
    b.open = true;
    b.dispatchEvent(new window.Event('toggle'));
    assert.strictEqual(a.open, false);
    a.dispatchEvent(new window.Event('toggle'));
    await settle();
    assert.strictEqual(await w.app.vault.read(w.file('A.md')), opened);
  });

  await check('every fold of a note opened, or closed, by a command', async () => {
    const w = await world({ 'F.md': '<details>\n<summary>a</summary>\n\nx\n\n</details>\n\n<details open><summary>b</summary>y</details>' });
    const controls = feature(w, 'NoteControls');
    const run = (id) => controls.actions().find((a) => a.id === id).run({ file: w.file('F.md') });
    await run('open-all-folds');
    assert.strictEqual(await w.app.vault.read(w.file('F.md')), '<details open>\n<summary>a</summary>\n\nx\n\n</details>\n\n<details open><summary>b</summary>y</details>');
    await run('close-all-folds');
    assert.strictEqual(await w.app.vault.read(w.file('F.md')), '<details>\n<summary>a</summary>\n\nx\n\n</details>\n\n<details><summary>b</summary>y</details>');
  });

  await check('a contents list of the note\'s headings: links nested as the headings are, code and the list itself passed over, written at the cursor and written again where it stands', async () => {
    const note = ['# Aims', 'x', '## First | one', '```', '# not', '```', '### Deep', '## Second', '# Sources'];
    const list = '<nav class="contents">\n\n- [[#Aims]]\n\t- [[#First one|First \\| one]]\n\t\t- [[#Deep]]\n\t- [[#Second]]\n- [[#Sources]]\n\n</nav>';
    assert.strictEqual(dr.contentsOf(note), list);
    assert.strictEqual(dr.contentsOf(['no heading']), null);

    const w = await world({ 'A.md': 'x' });
    const run = (ed) => feature(w, 'NoteContents').actions().find((a) => a.id === 'write-contents').run({ editor: ed });
    const ed = editor('Intro\n\n# One\ntext\n## Two', { line: 1, ch: 0 });
    run(ed);
    assert.strictEqual(ed.getValue(), 'Intro\n\n<nav class="contents">\n\n- [[#One]]\n\t- [[#Two]]\n\n</nav>\n\n# One\ntext\n## Two');
    ed.setValue(ed.getValue().replace('## Two', '## Three'));
    ed.setCursor({ line: 0, ch: 0 });
    run(ed);
    assert.strictEqual(ed.getValue(), 'Intro\n\n<nav class="contents">\n\n- [[#One]]\n\t- [[#Three]]\n\n</nav>\n\n# One\ntext\n## Three');
    const top = editor('# Only', { line: 0, ch: 2 });
    run(top);
    assert.strictEqual(top.getValue(), '<nav class="contents">\n\n- [[#Only]]\n\n</nav>\n\n# Only');
  });

  await check('a note\'s layout written as its cssclasses: one put in or taken out, one width at a time, the person\'s own classes kept; the usual layout takes them all off', async () => {
    assert.deepStrictEqual(dr.toggleLayout(['mine'], 'dr-wide'), ['mine', 'dr-wide']);
    assert.deepStrictEqual(dr.toggleLayout(['dr-wide', 'dr-centred'], 'dr-narrow'), ['dr-centred', 'dr-narrow']);
    assert.deepStrictEqual(dr.toggleLayout('dr-wide', 'dr-wide'), []);
    assert.deepStrictEqual(dr.withoutLayouts(['dr-wide', 'mine', 'dr-print-ready']), ['mine']);

    const w = await world({ 'L.md': '---\ncssclasses: mine\n---\ntext' });
    const layout = feature(w, 'NoteLayout');
    const pick = async (name) => {
      const done = layout.actions().find((a) => a.id === 'set-note-layout').run({ file: w.file('L.md') });
      await settle();
      const m = front();
      m.pick(m.getItems().find((l) => l.name.startsWith(name)));
      await done;
      return w.plugin.notes.get(w.file('L.md'), 'cssclasses');
    };
    assert.deepStrictEqual(await pick('Wide'), ['mine', 'dr-wide']);
    assert.deepStrictEqual(await pick('Centred'), ['mine', 'dr-wide', 'dr-centred']);
    assert.deepStrictEqual(await pick('Wide'), ['mine', 'dr-centred']);
    assert.deepStrictEqual(await pick('The usual layout'), ['mine']);
  });

  await check('a folder as a website: each note a page beside its folders, each folder an index of them, a note whose publish is false left out; addresses relative so the site opens from disk', async () => {
    assert.strictEqual(dr.relativeUrl('', 'Sub/B.html'), 'Sub/B.html');
    assert.strictEqual(dr.relativeUrl('Sub', 'A.html'), '../A.html');
    assert.strictEqual(dr.relativeUrl('Sub/Deep', 'Sub/Other/C d.html'), '../Other/C%20d.html');
    assert.strictEqual(dr.relativeUrl('Sub', 'index.html'), '../index.html');

    const w = await world({ 'Site/A.md': 'See B', 'Site/Sub/B.md': '# Two', 'Site/Private.md': '---\npublish: false\n---\nsecret', 'Site/Empty/x.png': 'png', 'Other.md': 'out' });
    const site = feature(w, 'WebSite');
    const { notes } = dr.siteOf(w.app, w.app.vault.getAbstractFileByPath('Site'));
    assert.deepStrictEqual(notes.map((n) => n.path), ['Site/A.md', 'Site/Sub/B.md']);
    await site.actions().find((a) => a.id === 'export-website').run({ folder: w.app.vault.getAbstractFileByPath('Site') });
    const read = (p) => w.app.vault.read(w.app.vault.getAbstractFileByPath(p));
    const index = await read('Site (web)/index.html');
    assert.ok(index.includes('<a href="Sub/index.html">Sub/</a>') && index.includes('<a href="A.html">A</a>'), index);
    assert.ok(!index.includes('Private') && !index.includes('Empty/'), 'no page for a note left out, no index of a folder with no notes');
    assert.ok((await read('Site (web)/Sub/index.html')).includes('<a href="B.html">B</a>'));
    assert.ok((await read('Site (web)/Sub/B.html')).includes('<a href="../index.html">Site/</a><a href="index.html">Sub/</a>'), 'the path over the page');
    assert.strictEqual(w.app.vault.getAbstractFileByPath('Site (web)/Private.html'), null);
  });

  await check('a table written in HTML edited by its grid: a row added below or taken out, a column added after or taken out, cells joined right or down and split again; a joined cell grows or shrinks where an edit crosses it', () => {
    const T = '<table>\n<tr><th>A</th><th>B</th><th>C</th></tr>\n<tr><td>1</td><td>2</td><td>3</td></tr>\n</table>';
    const ed = (text, word, kind) => dr.applyChanges(text, dr.tableChanges(text, text.indexOf(word), kind));
    assert.strictEqual(ed(T, '1', 'row-below'), T.replace('<td>3</td></tr>', '<td>3</td></tr>\n<tr><td></td><td></td><td></td></tr>'));
    assert.strictEqual(ed(T, '2', 'remove-row'), '<table>\n<tr><th>A</th><th>B</th><th>C</th></tr>\n</table>');
    assert.strictEqual(ed(T, 'B', 'column-after'), '<table>\n<tr><th>A</th><th>B</th><th></th><th>C</th></tr>\n<tr><td>1</td><td>2</td><td></td><td>3</td></tr>\n</table>');
    assert.strictEqual(ed(T, 'C', 'remove-column'), '<table>\n<tr><th>A</th><th>B</th></tr>\n<tr><td>1</td><td>2</td></tr>\n</table>');
    const joined = ed(T, '1', 'join-right');
    assert.strictEqual(joined, '<table>\n<tr><th>A</th><th>B</th><th>C</th></tr>\n<tr><td colspan="2">1 2</td><td>3</td></tr>\n</table>');
    assert.strictEqual(ed(joined, '1 2', 'split'), '<table>\n<tr><th>A</th><th>B</th><th>C</th></tr>\n<tr><td>1 2</td><td></td><td>3</td></tr>\n</table>');
    assert.strictEqual(ed(joined, 'A', 'column-after'), '<table>\n<tr><th>A</th><th></th><th>B</th><th>C</th></tr>\n<tr><td colspan="3">1 2</td><td>3</td></tr>\n</table>');
    assert.strictEqual(ed(joined, 'B', 'remove-column'), '<table>\n<tr><th>A</th><th>C</th></tr>\n<tr><td>1 2</td><td>3</td></tr>\n</table>');
    const down = ed(T, 'B', 'join-down');
    assert.strictEqual(down, '<table>\n<tr><th>A</th><th rowspan="2">B<br>2</th><th>C</th></tr>\n<tr><td>1</td><td>3</td></tr>\n</table>');
    assert.strictEqual(ed(down, '1', 'row-below'), '<table>\n<tr><th>A</th><th rowspan="2">B<br>2</th><th>C</th></tr>\n<tr><td>1</td><td>3</td></tr>\n<tr><td></td><td></td><td></td></tr>\n</table>');
    assert.strictEqual(ed(down, 'A', 'row-below'), '<table>\n<tr><th>A</th><th rowspan="3">B<br>2</th><th>C</th></tr>\n<tr><td></td><td></td></tr>\n<tr><td>1</td><td>3</td></tr>\n</table>');
    assert.strictEqual(ed(down, 'A', 'remove-row'), '<table>\n<tr><td>1</td><th>B<br>2</th><td>3</td></tr>\n</table>');
    assert.strictEqual(ed(down, 'B<br>', 'split'), '<table>\n<tr><th>A</th><th>B<br>2</th><th>C</th></tr>\n<tr><td>1</td><th></th><td>3</td></tr>\n</table>');
    assert.deepStrictEqual(dr.tableChanges(T, T.indexOf('C'), 'join-right'), [], 'nothing after the last cell');
    assert.deepStrictEqual(dr.tableChanges('<p>no table</p>', 3, 'row-below'), []);
  });

  await check('the cell of a table round the cursor: the one it is in, the later where it stands between two, the nearest before it between rows', () => {
    const text = '<table>\n<tr><td>One</td><td>Two</td></tr>\n<tr><td>Three</td></tr>\n</table>';
    const words = (i) => { const t = dr.tableAt(text, i); return dr.cellWords(text, t.at); };
    assert.strictEqual(words(text.indexOf('One')), 'One');
    assert.strictEqual(words(text.indexOf('<td>Two')), 'Two');
    assert.strictEqual(words(text.indexOf('</tr>\n<tr>') + 3), 'Two');
    assert.strictEqual(dr.tableAt(text, 0).at.el.name, 'td');
  });

  await check('in the editor: a table edit is one change, offered only in a table, the cursor kept', async () => {
    const w = await world({ 'A.md': 'x' });
    const tables = feature(w, 'HtmlTables');
    const act = (id) => tables.actions().find((a) => a.id === id);
    const text = 'Top\n\n<table>\n<tr><td>1</td><td>2</td></tr>\n</table>';
    const e = editor(text, { line: 3, ch: 5 });
    assert.strictEqual(act('add-table-row').when({ editor: editor('Top', { line: 0, ch: 1 }) }), false);
    assert.strictEqual(act('add-table-row').when({ editor: e }), true);
    act('add-table-column').run({ editor: e });
    assert.strictEqual(e.getValue(), 'Top\n\n<table>\n<tr><td>1</td><td></td><td>2</td></tr>\n</table>');
    assert.strictEqual(e.changes.length, 1);
    assert.deepStrictEqual(e.getCursor(), { line: 3, ch: 5 });
  });

  await check('suggestions follow what is typed: a tag after < and a letter, an attribute inside a tag, a style\'s property inside its style; none after < alone, in a value or in a property\'s value', () => {
    const at = (before, forced) => { const a = dr.suggestionAt(before, forced); return a && [a.kind, a.query, a.start, a.tag].filter((x) => x !== undefined); };
    assert.deepStrictEqual(at('Some <de'), ['tag', 'de', 5]);
    assert.deepStrictEqual(at('Some <'), null);
    assert.deepStrictEqual(at('Some <', true), ['tag', '', 5]);
    assert.deepStrictEqual(at('a<b'), null);
    assert.deepStrictEqual(at('<td col'), ['attr', 'col', 4, 'td']);
    assert.deepStrictEqual(at('<td title="a b'), null);
    assert.deepStrictEqual(at('<div style="color: red; border-r'), ['css', 'border-r', 24]);
    assert.deepStrictEqual(at('<div style="color: re'), null);
    assert.deepStrictEqual(at('<div style="', true), ['css', '', 12]);
    const names = (a) => dr.suggestionsFor(a).map((x) => x.name);
    assert.deepStrictEqual(names({ kind: 'tag', query: 'de' }).slice(0, 2), ['details', 'del']);
    assert.ok(names({ kind: 'attr', tag: 'td', query: '' }).includes('rowspan'));
    assert.strictEqual(names({ kind: 'css', query: 'radius' })[0], 'border-radius', 'a name containing what is typed after those beginning so');
    assert.deepStrictEqual(dr.writeSuggestion(dr.suggestionsFor({ kind: 'tag', query: 'mark' })[0]), { text: '<mark></mark>', select: [6, 6] });
    assert.deepStrictEqual(dr.writeSuggestion({ kind: 'css', name: 'border-radius', example: '8px' }), { text: 'border-radius: 8px', select: [15, 18] });
    assert.deepStrictEqual(dr.writeSuggestion({ kind: 'attr', name: 'open', flag: true }), { text: 'open', select: [4, 4] });
  });

  await check('the suggestion list in the editor: open after <d, closed in code, the one chosen written over what was typed; a block on lines of its own', async () => {
    const w = await world({ 'A.md': 'x' });
    const suggest = w.plugin.editorSuggests[0];
    const ed = editor('Write <ma', { line: 0, ch: 9 });
    const info = suggest.onTrigger({ line: 0, ch: 9 }, ed, null);
    assert.deepStrictEqual(info, { start: { line: 0, ch: 6 }, end: { line: 0, ch: 9 }, query: 'ma' });
    suggest.context = Object.assign({ editor: ed }, info);
    const items = suggest.getSuggestions(suggest.context);
    assert.strictEqual(items[0].name, 'mark');
    suggest.selectSuggestion(items[0]);
    assert.strictEqual(ed.getValue(), 'Write <mark></mark>');
    assert.deepStrictEqual(ed.getCursor(), { line: 0, ch: 12 });
    // A block on lines of its own: after the line's words, in place of a list's mark alone, a blank line round it.
    const block = (text, cursor) => {
      const e = editor(text, cursor);
      suggest.context = Object.assign({ editor: e }, suggest.onTrigger(cursor, e, null));
      suggest.selectSuggestion(suggest.getSuggestions(suggest.context).find((x) => x.name === 'section'));
      return [e.getValue(), e.getCursor()];
    };
    assert.deepStrictEqual(block('Some words <sec', { line: 0, ch: 15 }), ['Some words\n\n<section>\n\n\n\n</section>', { line: 4, ch: 0 }]);
    assert.deepStrictEqual(block('- a\n- <sec\n- b', { line: 1, ch: 6 }), ['- a\n\n<section>\n\n\n\n</section>\n\n- b', { line: 4, ch: 0 }]);
    assert.deepStrictEqual(block('> <sec', { line: 0, ch: 6 }), ['<section>\n\n\n\n</section>', { line: 2, ch: 0 }]);
    assert.deepStrictEqual(block('Text\n<sec', { line: 1, ch: 4 }), ['Text\n\n<section>\n\n\n\n</section>', { line: 4, ch: 0 }]);
    assert.strictEqual(dr.htmlBlocks(block('- a\n- <sec\n- b', { line: 1, ch: 6 })[0].split('\n')).length, 1, 'drawn as a block');
    assert.strictEqual(suggest.onTrigger({ line: 1, ch: 3 }, editor('```\n<ma\n```', { line: 1, ch: 3 }), null), null, 'not in a fence');
    assert.strictEqual(suggest.onTrigger({ line: 0, ch: 4 }, editor('`<ma', { line: 0, ch: 4 }), null), null, 'not in backticks');
  });

  await check('a style\'s property set, changed or taken off, the rest of the style as written; a style made where there is none', () => {
    const set = (text, prop, value) => { const el = dr.htmlAt(text, 1); return dr.applyChanges(text, [dr.styleChange(text, el, prop, value)].filter(Boolean)); };
    assert.strictEqual(set('<div style="border: 1px solid; padding: 1em">x</div>', 'border-radius', '8px'), '<div style="border: 1px solid; padding: 1em; border-radius: 8px">x</div>');
    assert.strictEqual(set('<div style="border: 1px solid; padding: 1em">x</div>', 'border', '2px dashed teal'), '<div style="border: 2px dashed teal; padding: 1em">x</div>');
    assert.strictEqual(set('<div style="border: 1px solid; padding: 1em">x</div>', 'padding', ''), '<div style="border: 1px solid">x</div>');
    assert.strictEqual(set('<div style="color: red;">x</div>', 'background', 'teal'), '<div style="color: red; background: teal">x</div>');
    assert.strictEqual(set('<span>x</span>', 'color', 'navy'), '<span style="color: navy">x</span>');
    assert.deepStrictEqual(dr.styleOf('<p style="a: 1; b: c d">', { from: 0, openTo: 23 }).map((d) => [d.prop, d.value]), [['a', '1'], ['b', 'c d']]);
  });

  await check('the HTML checked: an element never closed, a closing tag that closes nothing, Markdown with no blank line to be read by, what Obsidian takes out; what HTML lets stay open and code passed over', () => {
    const words = (text) => dr.htmlProblems(text).map((p) => [text.slice(p.at).split('\n')[0].slice(0, 12), p.words.split(':')[0]]);
    assert.deepStrictEqual(words('<div>\n\nText\n\n</div>\n<ul><li>one<li>two</ul>\n`<div>`'), []);
    assert.deepStrictEqual(words('<div style="x">\nopen'), [['<div style="', '<div> is never closed']]);
    assert.deepStrictEqual(words('a</span>'), [['</span>', '</span> closes nothing']]);
    assert.deepStrictEqual(words('<div>\n**bold**\n</div>'), [['<div>', 'The Markdown in <div> shows as typed']]);
    assert.deepStrictEqual(words('<b onclick="x()">a</b> <a href="javascript:x">b</a>'), [['<b onclick="', 'Obsidian takes onclick out of <b>'], ['<a href="jav', 'Obsidian takes a javascript']]);
    assert.deepStrictEqual(words('<div><span>a</div>'), [['<span>a</div', '<span> is never closed']]);
  });

  await check('the HTML checked knows what Obsidian draws: a <style> and the like taken out, a name that is none flagged, the element a misspelt one is nearest offered; inside an <svg> its own names pass', () => {
    const words = (text) => dr.htmlProblems(text).map((p) => p.words);
    assert.deepStrictEqual(words('<style>p { color: red }</style>'), ['Obsidian takes a <style> out: style the element itself (Style the HTML…), or the vault with a CSS snippet.']);
    assert.deepStrictEqual(words('<detials>\n<summary>A</summary>\n\nB\n\n</detials>'), ['Obsidian draws no <detials>: is it <details>?']);
    assert.deepStrictEqual(words('<dvi>x</dvi>'), ['Obsidian draws no <dvi>: is it <div>?']);
    assert.deepStrictEqual(words('a <zz>b</zz> <my-widget></my-widget>'), ['Obsidian draws no <zz>: its tags are taken out and its words left.', 'Obsidian draws no <my-widget>: its tags are taken out and its words left.']);
    assert.deepStrictEqual(words('<svg viewBox="0 0 2 2"><circle cx="1" cy="1" r="1"></circle><path d="M0 0"/></svg>'), []);
    assert.strictEqual(dr.meantElement('fieldst'), 'fieldset');
    assert.strictEqual(dr.meantElement('xyzzy'), null);
  });

  await check('the HTML checked comes with a fix where it is sure: blank lines put round Markdown, a misspelt name made the one meant, both its tags; none where a blank line would not make a block', () => {
    const fixed = (text) => { const p = dr.htmlProblems(text).find((x) => x.fix); return p ? dr.applyChanges(text, p.fix.changes) : null; };
    assert.strictEqual(fixed('Top\n<div style="columns: 2">\n- one\n- two\n</div>\nEnd'), 'Top\n<div style="columns: 2">\n\n- one\n- two\n\n</div>\nEnd');
    assert.strictEqual(fixed('<details><summary>A</summary>\n**b**</details>'), '<details>\n\n<summary>A</summary>\n**b**\n\n</details>');
    assert.strictEqual(dr.htmlBlocks(fixed('<div>\n**b**\n</div>').split('\n')).length, 1, 'the fix makes a block GitHub reads');
    assert.strictEqual(fixed('Text <div>\n**b**\n</div>'), null, 'opened inside a line');
    assert.strictEqual(fixed('<div>\n**b**\n</div> more'), null, 'closed inside a line');
    assert.strictEqual(fixed('<detials><summary>A</summary></detials>'), '<details><summary>A</summary></details>');
    assert.strictEqual(fixed('<Dvi>x'), '<div>x');
  });

  await check('in the editor: Check the HTML goes to the one chosen, and makes its fix as one change', async () => {
    const w = await world({ 'A.md': 'x' });
    const assist = feature(w, 'HtmlAssist');
    const ed = editor('Top\n<div>\n**b**\n</div>', { line: 0, ch: 0 });
    w.app.workspace.activeEditor = { editor: ed };
    const done = assist.actions().find((a) => a.id === 'check-html').run({ editor: ed });
    await settle();
    const m = front();
    assert.deepStrictEqual(m.getItems().map((i) => m.getItemText(i)), ['The Markdown in <div> shows as typed: put a blank line after <div> and before </div>.']);
    m.pick(m.getItems()[0]);
    await done;
    assert.strictEqual(ed.getValue(), 'Top\n<div>\n\n**b**\n\n</div>');
    assert.deepStrictEqual(ed.getCursor(), { line: 1, ch: 0 });
  });

  await check('a Markdown table turned into HTML, each column\'s alignment on its cells, an escaped bar a bar; and back while Markdown can hold it', async () => {
    const md = ['| Item | Price |', '| :-- | --: |', '| Tea \\| milk | **2.50** |', '| Cake |'];
    const lines = ['Top', '', ...md, '', 'End'];
    assert.deepStrictEqual(dr.markdownTableAt(lines, 4), { from: 2, to: 5 });
    assert.strictEqual(dr.markdownTableAt(lines, 0), null);
    assert.strictEqual(dr.markdownTableAt(['```', '| a | b |', '| - | - |', '```'], 1), null, 'not in code');
    const html = dr.tableToHtml(md);
    assert.strictEqual(html, '<table>\n<tr><th style="text-align: left">Item</th><th style="text-align: right">Price</th></tr>\n<tr><td style="text-align: left">Tea | milk</td><td style="text-align: right">**2.50**</td></tr>\n<tr><td style="text-align: left">Cake</td><td style="text-align: right"></td></tr>\n</table>');
    const back = dr.tableToMarkdown(html, dr.tableAt(html, 3));
    assert.strictEqual(back.text, '| Item | Price |\n| :-- | --: |\n| Tea \\| milk | **2.50** |\n| Cake |  |');
    const joined = dr.applyChanges(html, dr.tableChanges(html, html.indexOf('Tea'), 'join-right'));
    assert.match(dr.tableToMarkdown(joined, dr.tableAt(joined, 3)).why, /joined cells/);
    const styled = '<table>\n<tr><th style="color: red">A</th></tr>\n</table>';
    assert.match(dr.tableToMarkdown(styled, dr.tableAt(styled, 3)).why, /styles of its own/);

    const w = await world({ 'A.md': 'x' });
    const tables = feature(w, 'HtmlTables');
    const act = (id) => tables.actions().find((a) => a.id === id);
    const ed = editor(lines.join('\n'), { line: 3, ch: 2 });
    assert.ok(act('table-to-html').when({ editor: ed }) && !act('table-to-markdown').when({ editor: ed }));
    act('table-to-html').run({ editor: ed });
    assert.strictEqual(ed.getValue(), ['Top', '', html, '', 'End'].join('\n'));
    assert.ok(!act('table-to-html').when({ editor: ed }) && act('table-to-markdown').when({ editor: ed }));
    act('table-to-markdown').run({ editor: ed });
    assert.strictEqual(ed.getValue(), ['Top', '', back.text, '', 'End'].join('\n'));
  });

  await check('a table sorted by a column: numbers by size, words as read, the empty last; again, the other way round; its heading rows and footing left; joined rows refused', () => {
    const md = ['| Item | Price |', '| --- | --: |', '| Tea | €2.50 |', '| cake |  |', '| Bread | 10 |', '| apple | 1,200 |'];
    const byPrice = dr.sortMarkdownTable(md, 1);
    assert.deepStrictEqual(byPrice.lines.slice(2).map((l) => l.split('|')[1].trim()), ['Tea', 'Bread', 'apple', 'cake']);
    assert.deepStrictEqual([byPrice.rising, byPrice.heading], [true, 'Price']);
    assert.deepStrictEqual(dr.sortMarkdownTable(md, 0).lines.slice(2).map((l) => l.split('|')[1].trim()), ['apple', 'Bread', 'cake', 'Tea']);
    const back = dr.sortMarkdownTable(byPrice.lines, 1);
    assert.deepStrictEqual([back.rising, back.lines.slice(2).map((l) => l.split('|')[1].trim())], [false, ['apple', 'Bread', 'Tea', 'cake']], 'the empty last either way');
    assert.deepStrictEqual([dr.markdownColumnAt('| Tea | 2 |', 3), dr.markdownColumnAt('| Tea | 2 |', 7), dr.markdownColumnAt('Tea \\| x | 2', 10)], [0, 1, 1]);

    const html = '<table>\n<thead><tr><th>Item</th><th>Price</th></tr></thead>\n<tr><td>Tea</td><td>3</td></tr>\n<tr><td>Cake</td><td>1</td></tr>\n<tfoot><tr><td>All</td><td>4</td></tr></tfoot>\n</table>';
    const sorted = dr.sortHtmlTable(html, dr.tableAt(html, html.indexOf('Tea')), 1);
    assert.strictEqual(dr.applyChanges(html, sorted.changes), html.replace('<tr><td>Tea</td><td>3</td></tr>\n<tr><td>Cake</td><td>1</td></tr>', '<tr><td>Cake</td><td>1</td></tr>\n<tr><td>Tea</td><td>3</td></tr>'));
    assert.deepStrictEqual([sorted.rising, sorted.heading], [true, 'Price']);
    const plain = '<table>\n<tr><th>N</th></tr>\n<tr><td>b</td></tr>\n<tr><td>a</td></tr>\n</table>';
    assert.ok(dr.applyChanges(plain, dr.sortHtmlTable(plain, dr.tableAt(plain, 10), 0).changes).includes('<tr><td>a</td></tr>\n<tr><td>b</td></tr>'), 'a first row of headings stays');
    const joined = '<table>\n<tr><th>N</th><th>M</th></tr>\n<tr><td rowspan="2">b</td><td>1</td></tr>\n<tr><td>2</td></tr>\n</table>';
    assert.match(dr.sortHtmlTable(joined, dr.tableAt(joined, 10), 1).why, /joined/);
  });

  await check('in the editor: a table sorted by the cursor\'s column as one change, the cursor kept, a notice saying how; the selection put in a tag chosen', async () => {
    const w = await world({ 'A.md': 'x' });
    const tables = feature(w, 'HtmlTables');
    const sort = tables.actions().find((a) => a.id === 'sort-table');
    const ed = editor('Top\n\n| Item | Price |\n| --- | --- |\n| Tea | 3 |\n| Cake | 1 |\n', { line: 4, ch: 9 });
    assert.ok(sort.when({ editor: ed }));
    sort.run({ editor: ed });
    assert.strictEqual(ed.getValue(), 'Top\n\n| Item | Price |\n| --- | --- |\n| Cake | 1 |\n| Tea | 3 |\n');
    assert.deepStrictEqual(ed.getCursor(), { line: 4, ch: 9 });
    const notices = require('./obsidian.js').Notice.log;
    assert.strictEqual(notices[notices.length - 1], 'Sorted by Price, rising.');
    assert.ok(!sort.when({ editor: editor('No table', { line: 0, ch: 0 }) }));

    const assist = feature(w, 'HtmlAssist');
    const words = editor('Say hello now', { line: 0, ch: 4 });
    words.setSelection({ line: 0, ch: 4 }, { line: 0, ch: 9 });
    const done = assist.actions().find((a) => a.id === 'suggest-html').run({ editor: words });
    await settle();
    const m = front();
    m.pick(m.getItems().find((t) => t.name === 'mark'));
    await done;
    assert.strictEqual(words.getValue(), 'Say <mark>hello</mark> now');
  });

  await check('the HTML checked: a radio with no name is a group of its own', () => {
    assert.deepStrictEqual(dr.htmlProblems('<input type="radio"> <input type="radio" name="g">').map((p) => p.at), [0]);
  });

  await check('tasks counted under a heading (to the next as high), as a bar or in words; a property of the notes in the folder read as a total', async () => {
    const note = '# Plan\n- [x] a\n## Groceries\n- [x] milk\n- [ ] eggs\n### Later\n- [ ] jam\n## Other\n- [x] b\n';
    assert.deepStrictEqual(dr.tasksOf(note, 'groceries'), { done: 1, all: 3 }, 'a heading below it is still under it');
    assert.deepStrictEqual(dr.tasksOf(note, 'Later'), { done: 0, all: 1 });
    assert.deepStrictEqual(dr.tasksOf(note, 'Nowhere'), { done: 0, all: 0 });
    assert.deepStrictEqual(dr.tasksOf(note), { done: 3, all: 5 });
    const doc = new (require('jsdom').JSDOM)('<p><progress data-of="tasks" data-under="Groceries"></progress><output data-of="tasks"></output><output data-sum="price" data-in="folder"></output><output data-average="price" data-in="folder"></output></p>').window.document;
    dr.fillTotals(doc.body, note, (key) => (key === 'price' ? [2, 4] : []));
    const [bar, words, sum, avg] = doc.querySelectorAll('progress, output');
    assert.deepStrictEqual([bar.value, bar.max, words.textContent, sum.textContent, avg.textContent], [1, 3, '3 of 5', '6', '3']);

    const w = await world({ 'Shop/A.md': '---\nprice: 2.5\n---\n', 'Shop/B.md': '---\nprice: "€4"\n---\n', 'Shop/C.md': 'none', 'Other/D.md': '---\nprice: 100\n---\n' });
    const values = feature(w, 'NoteControls').folderOf(w.file('Shop/C.md'));
    assert.deepStrictEqual(values('price').sort(), [2.5, 4]);
  });

  await check('an abbreviation written out: names, classes, ids, attributes, words, repeats numbered, inside, after, back out, groups; a block a line, the cursor in the first empty place', () => {
    const out = (a) => { const r = dr.expandAbbreviation(a); return r && [r.text, r.text.slice(r.at, r.at + 5)]; };
    assert.deepStrictEqual(out('ul>li.item$*2'), ['<ul>\n<li class="item1"></li>\n<li class="item2"></li>\n</ul>', '</li>']);
    assert.deepStrictEqual(out('table>tr*2>td*2'), ['<table>\n<tr><td></td><td></td></tr>\n<tr><td></td><td></td></tr>\n</table>', '</td>']);
    assert.deepStrictEqual(out('ul>.x'), ['<ul>\n<li class="x"></li>\n</ul>', '</li>'], 'an li where a list holds one');
    assert.deepStrictEqual(out('details>summary{More & less}+p'), ['<details>\n<summary>More &amp; less</summary>\n<p></p>\n</details>', '</p>\n']);
    assert.deepStrictEqual(out('div>ul>li^p'), ['<div>\n<ul>\n<li></li>\n</ul>\n<p></p>\n</div>', '</li>']);
    assert.deepStrictEqual(out('(div>p)*2'), ['<div>\n<p></p>\n</div>\n<div>\n<p></p>\n</div>', '</p>\n']);
    assert.deepStrictEqual(out('a[href=#top]{Top}+img'), ['<a href="#top">Top</a><img src="" alt="">', '" alt']);
    assert.deepStrictEqual(out('#main.wide'), ['<div id="main" class="wide"></div>', '</div']);
    assert.strictEqual(dr.expandAbbreviation('ul>'), null);
    assert.strictEqual(dr.expandAbbreviation('a b'), null);
    assert.deepStrictEqual([dr.abbreviationStart('See ul>li{a b}*2'), dr.abbreviationStart('ul'), dr.abbreviationStart('ul ')], [4, 0, -1]);
  });

  await check('in the editor: an abbreviation written out where it stands, or the one selected; HTML selected turned into Markdown; the check finds an image with no alt and a link with no address', async () => {
    const w = await world({ 'A.md': 'x' });
    const assist = feature(w, 'HtmlAssist');
    const run = (id, ed) => assist.actions().find((a) => a.id === id).run({ editor: ed });
    const ed = editor('List: ul>li*2', { line: 0, ch: 13 });
    run('expand-html-abbreviation', ed);
    assert.strictEqual(ed.getValue(), 'List: <ul>\n<li></li>\n<li></li>\n</ul>');
    assert.deepStrictEqual(ed.getCursor(), { line: 1, ch: 4 });
    const sel = editor('x span.red y', { line: 0, ch: 0 });
    sel.setSelection({ line: 0, ch: 2 }, { line: 0, ch: 10 });
    run('expand-html-abbreviation', sel);
    assert.strictEqual(sel.getValue(), 'x <span class="red"></span> y');
    const source = '<p>A <b>bold</b> <a href="https://x.com">link</a></p>';
    const html = editor(source, { line: 0, ch: 0 });
    html.setSelection({ line: 0, ch: 0 }, { line: 0, ch: source.length });
    run('html-to-markdown', html);
    assert.strictEqual(html.getValue(), 'A **bold** [link](https://x.com)');
    assert.deepStrictEqual(dr.htmlProblems('<img src="a.png"> <img src="b.png" alt=""> <a>x</a> <a id="top"></a> <a href="#">y</a>').map((p) => p.words.split(':')[0]), ['An image with no alt', 'A link with no address']);
  });

  await check('round the HTML: a selection made wider (words, the element, the one round it), the other tag, an element renamed (both tags), moved past the one beside it', () => {
    const text = 'A <div>\n<p>One <b>two</b></p>\n<p>Three</p>\n</div> z';
    const at = (w) => text.indexOf(w);
    const wide = (from, to) => { const r = dr.widerSelection(text, from, to); return r && text.slice(r[0], r[1]); };
    assert.strictEqual(wide(at('two') + 1, at('two') + 1), 'two');
    assert.strictEqual(wide(at('two'), at('two') + 3), '<b>two</b>');
    assert.strictEqual(wide(at('<b>'), at('</p>')), 'One <b>two</b>');
    assert.strictEqual(wide(at('One'), at('</p>')), '<p>One <b>two</b></p>');
    assert.strictEqual(wide(at('<p>'), at('</p>') + 4), '<p>One <b>two</b></p>\n<p>Three</p>', 'the words of the element round it');
    assert.strictEqual(wide(at('<p>'), at('Three</p>') + 9), '<div>\n<p>One <b>two</b></p>\n<p>Three</p>\n</div>');
    assert.strictEqual(wide(0, text.length), null);
    assert.strictEqual(text.slice(dr.otherTag(text, at('<b>') + 1), dr.otherTag(text, at('<b>') + 1) + 1), 'b', 'from the opening tag to the closing one');
    assert.strictEqual(dr.otherTag(text, at('</b>') + 2), at('<b>') + 1);
    assert.strictEqual(dr.otherTag(text, at('Three')), at('<p>Three') + 1, 'in its words: its opening tag');
    assert.strictEqual(dr.otherTag(text, 0), null);
    assert.strictEqual(dr.applyChanges(text, dr.renameChanges(text, at('Three'), 'h2')), text.replace('<p>Three</p>', '<h2>Three</h2>'));
    const down = dr.moveChanges(text, at('One'), 1);
    assert.strictEqual(dr.applyChanges(text, down.changes), 'A <div>\n<p>Three</p>\n<p>One <b>two</b></p>\n</div> z');
    assert.strictEqual(dr.applyChanges(text, down.changes).slice(down.offset, down.offset + 3), 'One', 'the cursor goes with it');
    assert.strictEqual(dr.moveChanges(text, at('Three'), 1), null, 'nothing after the last');
    const up = dr.moveChanges(text, at('Three'), -1);
    assert.strictEqual(dr.applyChanges(text, up.changes), 'A <div>\n<p>Three</p>\n<p>One <b>two</b></p>\n</div> z');
    assert.strictEqual(dr.applyChanges(text, up.changes).slice(up.offset, up.offset + 5), 'Three');
  });

  await check('in the editor: HTML over several lines folds from the line it opens on, its closing tag left in sight; one on a line, a void element and code do not', () => {
    const { Text } = require('@codemirror/state');
    const doc = Text.of(['<details>', '<summary>A</summary>', '', 'Body', '', '</details>', '<span>one</span>', '```', '<div>', '</div>', '```', 'x <div>', '</div>']);
    const folds = dr.htmlFoldsIn(doc);
    assert.deepStrictEqual([...folds.keys()], [1]);
    const f = folds.get(1);
    assert.strictEqual(doc.sliceString(f.from, f.to), '\n<summary>A</summary>\n\nBody\n');
  });

  await check('copied HTML made ready for a note: wrappers, scripts and styles out, classes, ids and styles off, a block a line and no blank line, a table a row a line', () => {
    const page = '<html><head><style>p{}</style><meta charset="utf-8"></head><body><!-- c --><b style="font-weight:normal" id="docs-internal-guid-1"><p class="x" style="color: red">A <span>plain</span> <span style="color:red">red</span> <a href="https://x.com" class="l">link</a></p>\n\n<table class="t"><tbody><tr><th>N</th><th colspan="2">M</th></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table><script>x()</script><o:p></o:p></b></body></html>';
    assert.strictEqual(dr.cleanHtml('<p><span style="font-weight:700">Bold</span> <span style="font-style: italic; text-decoration: underline">both</span></p>', window.document), '<p><b>Bold</b> <i><u>both</u></i></p>', 'marked by a style, kept as a tag');
    assert.strictEqual(dr.cleanHtml(page, window.document), '<p>A plain red <a href="https://x.com">link</a></p>\n<table>\n<tbody>\n<tr><th>N</th><th colspan="2">M</th></tr>\n<tr><td>1</td><td>2</td><td>3</td></tr>\n</tbody>\n</table>');
  });

  await check('in the editor: an element renamed through a sheet, the cursor kept in its words; moved as one change; the selection widened; offered only in HTML', async () => {
    const w = await world({ 'A.md': 'x' });
    const moves = feature(w, 'HtmlMoves');
    const act = (id) => moves.actions().find((a) => a.id === id);
    const ed = editor('<p>One</p>\n<p>Two</p>', { line: 1, ch: 4 });
    const done = act('rename-html').run({ editor: ed });
    await answer('blockquote');
    await done;
    assert.strictEqual(ed.getValue(), '<p>One</p>\n<blockquote>Two</blockquote>');
    assert.strictEqual(ed.getLine(1).slice(ed.getCursor().ch, ed.getCursor().ch + 2), 'wo');
    act('move-html-up').run({ editor: ed });
    assert.strictEqual(ed.getValue(), '<blockquote>Two</blockquote>\n<p>One</p>');
    act('select-html-wider').run({ editor: ed });
    assert.strictEqual(ed.getSelection(), 'Two');
    assert.ok(!act('rename-html').when({ editor: editor('plain', { line: 0, ch: 1 }) }));
  });

  await check('a heading\'s section put in a block chosen, the heading in it, to the next heading as high (a lower one inside), blank lines at its end left out, inside the HTML it is in', async () => {
    const w = await world({ 'A.md': 'x' });
    const html = feature(w, 'NoteHtml');
    const act = (id) => html.actions().find((a) => a.id === id);
    const ed = editor('# Top\n\n## Plan\nFirst\n### Detail\nMore\n\n## Next\nRest', { line: 3, ch: 2 });
    assert.deepStrictEqual(html.sectionHere(ed), { from: 2, to: 5 });
    const done = act('put-section-in').run({ editor: ed });
    await settle();
    const m = front();
    assert.ok(m.getItems().every((p) => dr.isBlockHtml(p.markup) && p.markup.includes('⟦')), 'blocks that hold words, only');
    m.pick(m.getItems().find((p) => p.name === 'A note box'));
    await done;
    assert.ok(ed.getValue().startsWith('# Top\n\n<div style="border-left: 4px solid var(--color-blue, #086ddd);'), ed.getValue());
    assert.ok(ed.getValue().includes('">\n\n## Plan\nFirst\n### Detail\nMore\n\n</div>\n\n## Next\nRest'), ed.getValue());
    assert.strictEqual(dr.htmlBlocks(ed.getValue().split('\n')).length, 1);
    assert.ok(!act('put-section-in').when({ editor: editor('No heading', { line: 0, ch: 0 }) }));
    // Inside the HTML the heading is in, and not into HTML closed after the section.
    assert.deepStrictEqual(html.sectionHere(editor('<div>\n\n## A\ntext\n\n</div>\n\n## B', { line: 3, ch: 0 })), { from: 2, to: 3 });
    assert.deepStrictEqual(html.sectionHere(editor('## A\ntext\n\n<div>\n\n## B\n\n</div>', { line: 1, ch: 0 })), { from: 0, to: 1 });
    assert.deepStrictEqual(html.sectionHere(editor('## A\n\n<div>\n\nin\n\n</div>\n\nafter', { line: 0, ch: 0 })), { from: 0, to: 8 }, 'HTML wholly in it is in it');
  });

  await check('another part added like the one round the cursor: its own tags, a fold of a group closed and its summary a placeholder, the words to type over selected; inside the layout it is part of', async () => {
    const w = await world({ 'A.md': 'x' });
    const html = feature(w, 'NoteHtml');
    const act = (id) => html.actions().find((a) => a.id === id);
    const side = dr.writeHtml(dr.HTML_PARTS.find((p) => p.name === 'Two parts side by side').markup).text;
    const ed = editor(side, { line: 4, ch: 0 });
    act('add-part-like').run({ editor: ed });
    const parts = dr.htmlBlocks(ed.getValue().split('\n'));
    assert.deepStrictEqual([parts.length, parts[0].inner.length], [1, 3], 'a third part inside the same row');
    assert.strictEqual(ed.getSelection(), 'Text');
    const folds = '<details name="g" open>\n<summary>One</summary>\n\nFirst\n\n</details>';
    const fe = editor(folds, { line: 3, ch: 0 });
    act('add-part-like').run({ editor: fe });
    assert.strictEqual(fe.getValue(), `${folds}\n\n<details name="g">\n<summary>Summary</summary>\n\nText\n\n</details>`);
    assert.ok(!act('add-part-like').when({ editor: editor('plain', { line: 0, ch: 0 }) }));
  });

  await check('a colour set by Style the HTML… chosen from the theme\'s by name: a line or words in it, a fill a light wash of it; a value of one\'s own still asked for', async () => {
    const w = await world({ 'A.md': 'x' });
    const assist = feature(w, 'HtmlAssist');
    const ed = editor('<div style="padding: 1em">x</div>', { line: 0, ch: 28 });
    const style = async (prop, colour, typed) => {
      const done = assist.styleHtml(ed);
      await settle();
      let m = front();
      m.pick(m.getItems().find((p) => p.name === prop));
      await settle();
      m = front();
      m.pick(m.getItems().find((c) => c.name === colour));
      if (typed) await answer(typed);
      await done;
    };
    await style('background', 'Blue');
    assert.strictEqual(ed.getValue(), '<div style="padding: 1em; background: rgba(var(--color-blue-rgb, 8, 109, 221), 0.15)">x</div>');
    await style('color', 'Red');
    assert.ok(ed.getValue().includes('color: var(--color-red, #e93147)'));
    await style('border-color', 'A value of your own…', 'teal');
    assert.ok(ed.getValue().includes('border-color: teal'));
  });

  await check('terms: marked where defined, the meaning its paragraph or its title, code passed over; looked up across the vault, the note opened at the one chosen; a glossary of the folder written, and again where it stands', async () => {
    const text = '# Logic\n\nA <dfn>proof</dfn> is an argument\nthat **leaves** no [[Doubt|doubt]].\n\n- <dfn title="A true thing">Axiom</dfn> is used.\n\n```\n<dfn>not</dfn>\n```\n`<dfn>nor</dfn>`';
    assert.deepStrictEqual(dr.termsIn(text).map((t) => [t.term, t.meaning, t.line, t.heading]), [
      ['proof', 'A proof is an argument that leaves no doubt.', 2, 'Logic'],
      ['Axiom', 'A true thing', 5, 'Logic'],
    ]);
    const w = await world({ 'Maths/Logic.md': text, 'Maths/Sets.md': 'A <dfn>set</dfn> holds things.', 'Maths/Index.md': 'Start\n', 'Other/Far.md': 'The <dfn>far term</dfn> lives elsewhere.' });
    const terms = feature(w, 'Terms');
    const act = (id) => terms.actions().find((a) => a.id === id);
    const ed = editor('Say proof here', { line: 0, ch: 4 });
    ed.setSelection({ line: 0, ch: 3 }, { line: 0, ch: 10 });
    assert.ok(act('mark-term').when({ editor: ed }));
    act('mark-term').run({ editor: ed });
    assert.strictEqual(ed.getValue(), 'Say <dfn>proof</dfn> here');
    assert.strictEqual(ed.getSelection(), 'proof');
    assert.ok(!act('mark-term').when({ editor: ed }), 'not round a term again');

    const done = act('look-up-term').run({});
    await settle();
    const m = front();
    assert.deepStrictEqual(m.getItems().map((t) => t.term), ['Axiom', 'far term', 'proof', 'set']);
    m.pick(m.getItems().find((t) => t.term === 'set'));
    await done;
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'Maths/Sets.md');

    const index = w.file('Maths/Index.md');
    const g = editor('Start\n', { line: 1, ch: 0 });
    await act('write-glossary').run({ editor: g, file: index });
    assert.strictEqual(g.getValue(), 'Start\n\n<section class="glossary">\n\n- [[Logic#Logic|Axiom]]: A true thing\n- [[Logic#Logic|proof]]: A proof is an argument that leaves no doubt.\n- [[Sets|set]]: A set holds things.\n\n</section>\n');
    await w.app.vault.modify(w.file('Maths/Sets.md'), 'A <dfn>set</dfn> holds many things.');
    g.setCursor({ line: 0, ch: 0 });
    await act('write-glossary').run({ editor: g, file: index });
    assert.ok(g.getValue().includes('- [[Sets|set]]: A set holds many things.\n\n</section>\n'), 'written again where it stands, the note read again once changed');
    assert.strictEqual(dr.htmlBlocks(g.getValue().split('\n')).length, 1);
  });

  check.done();
})();
