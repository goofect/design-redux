/*
 * The tools: property tools, each one Undo (rename, retype, remove a
 * property everywhere, rename a value or a tag, give a value to a folder);
 * the graph's routes and filter; the 3D graph; maps (one model,
 * smooth at 500 nodes, worked from the keys); the menu filter, the actions
 * menu and diagnostics.
 */
const assert = require('assert');
const { load, world, suite, settle, obsidian, window, front } = require('./harness.js');

const dr = load();
const check = suite('tools');
const feature = (w, name) => w.plugin.features.find((f) => f.constructor.name === name);
const answer = async (pick) => { await settle(); const m = front(); pick(m); await settle(); };
const key = (el, k) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const props = (w, p) => w.plugin.notes.props(w.file(p));

// The clipboard, stood in for.
let board = '';
Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { board = String(t); }, readText: async () => board } });
// A 2D context that counts what is drawn.
const drawn = { rects: 0, strokes: 0, spheres: 0 };
window.HTMLCanvasElement.prototype.getContext = function () {
  const count = { fillRect: () => drawn.rects++, stroke: () => drawn.strokes++, drawImage: () => drawn.spheres++, createRadialGradient: () => ({ addColorStop() {} }) };
  return new Proxy({}, { get: (_, k) => count[k] || (() => {}), set: () => true });
};

const VAULT = {
  'Logic/A.md': '---\nstatus: Draft\ncourse: logic\ntags: [formal, logic/proof]\nweek: "3"\n---\nText #formal and #formalism and `#formal` here. [[Missing one]]\n',
  'Logic/B.md': '---\nStatus: draft\n---\n#formal/sub\n',
  'Logic/C.md': '---\nstate: done\nstatus: draft\n---\n',
  'Logic/Sub/S.md': '---\nweek: three\n---\n',
  'Reading/D.md': '---\nstatus: done\ndomain: [ethics]\n---\n',
  'Reading/E.md': '',
};

(async () => {
  await check('rename a property everywhere: its place kept, joined where the new name is taken, one Undo', async () => {
    const w = await world(VAULT);
    const tools = feature(w, 'PropertyTools');
    assert.strictEqual(await tools.renameProperty('status', 'state'), 4);
    assert.deepStrictEqual(Object.keys(props(w, 'Logic/A.md')), ['state', 'course', 'tags', 'week']);
    assert.deepStrictEqual(props(w, 'Logic/C.md'), { state: ['done', 'draft'] });
    assert.deepStrictEqual(props(w, 'Logic/B.md'), { state: 'draft' });
    w.app.commands.executeCommandById('design-redux:undo-bulk-change');
    await settle();
    assert.deepStrictEqual(props(w, 'Logic/C.md'), { state: 'done', status: 'draft' });
    assert.deepStrictEqual(Object.keys(props(w, 'Logic/A.md')), ['status', 'course', 'tags', 'week']);
  });

  await check('rename into a name that is taken: the two are one; rename a value; change a type, dates too; remove one everywhere, asked first', async () => {
    const w = await world(Object.assign({}, VAULT, { 'Logic/F.md': '---\nstatus: draft\ndue: "2026-01-05T09:30"\n---\n' }));
    const tools = feature(w, 'PropertyTools');
    await tools.renameProperty('course', 'domain');
    assert.deepStrictEqual(props(w, 'Logic/A.md').domain, 'logic');
    assert.ok(!('course' in props(w, 'Logic/A.md')));
    await tools.renameValue('status', 'done', 'finished');
    assert.strictEqual(props(w, 'Reading/D.md').status, 'finished');
    assert.strictEqual(await tools.changeType('week', 'number'), 1);
    assert.deepStrictEqual([props(w, 'Logic/A.md').week, props(w, 'Logic/Sub/S.md').week], [3, 'three']);
    assert.ok(obsidian.Notice.log.some((m) => /1 could not be read as number/.test(m)));
    assert.deepStrictEqual([dr.retype('yes', 'checkbox'), dr.retype('a, b', 'multitext'), dr.retype(['x'], 'text'), dr.retype(['x', 'y'], 'number')], [true, ['a', 'b'], 'x', undefined]);
    assert.deepStrictEqual([dr.retype('2026-01-05T09:30', 'date'), dr.retype('2026-01-05', 'datetime'), dr.retype('soon', 'date')], ['2026-01-05', '2026-01-05T00:00', undefined]);
    await tools.changeType('due', 'date');
    assert.strictEqual(props(w, 'Logic/F.md').due, '2026-01-05');
    // Removed everywhere once the sheet is answered; Cancel leaves every note as it was.
    const removing = tools.removeEverywhere('status');
    await answer((m) => m.contentEl.querySelector('.dr-sheet-actions > .dr-button:first-child').click());
    assert.strictEqual(await removing, 0);
    const removed = tools.removeEverywhere('status');
    await answer((m) => m.contentEl.querySelector('.dr-sheet-actions > .dr-button:last-child').click());
    assert.strictEqual(await removed, 5);
    assert.deepStrictEqual(['Logic/A.md', 'Logic/B.md', 'Logic/C.md', 'Logic/F.md', 'Reading/D.md'].filter((p) => Object.keys(props(w, p)).some((k) => k.toLowerCase() === 'status')), []);
    await tools.bulk.undo();
    assert.strictEqual(props(w, 'Logic/B.md').Status, 'draft');
  });

  await check('a value given to the whole folder: where a note has none, or, asked, where it has its own too; one Undo', async () => {
    const w = await world(Object.assign({}, VAULT, { 'Logic/G.md': '' }));
    const tools = feature(w, 'PropertyTools');
    assert.strictEqual(await tools.give(w.file('Logic/A.md'), 'course', false), 3);
    assert.deepStrictEqual(['B', 'C', 'G'].map((x) => props(w, `Logic/${x}.md`).course), ['logic', 'logic', 'logic']);
    await w.plugin.lastUndo.run();
    assert.strictEqual(props(w, 'Logic/G.md').course, undefined);
    // Where notes have their own, a sheet asks whether to keep theirs.
    tools.giveToFolder(w.file('Logic/A.md'), 'status');
    await answer((m) => m.contentEl.querySelector('.dr-sheet-actions > .dr-button:last-child').click());
    await settle();
    assert.deepStrictEqual(['B', 'C', 'G'].map((x) => w.plugin.notes.get(w.file(`Logic/${x}.md`), 'status')), ['Draft', 'Draft', 'Draft']);
    assert.deepStrictEqual(Object.keys(props(w, 'Logic/B.md')), ['Status'], 'a second spelling of the name written beside the note\'s own');
  });

  await check('a code assigned: the next in its folder, as many figures, written to the note\'s code with an Undo; a folder with none asked its prefix; never one a note has: its menu entry grey, saying which', async () => {
    const w = await world({ 'Arch/A.md': '---\ncode: AR-04\n---\n', 'Arch/B.md': '---\ncode: AR-1\n---\n', 'Arch/New.md': '', 'Journal/Day.md': '' });
    const tools = feature(w, 'PropertyTools');
    assert.deepStrictEqual([dr.readCode('ar-07'), dr.readCode('AR 7'), dr.nextCode([{ prefix: 'AR', n: 4, width: 2 }, { prefix: 'AR', n: 1, width: 1 }]), dr.prefixFor('Journal')], [{ prefix: 'AR', n: 7, width: 2 }, null, 'AR-05', 'JO']);
    assert.strictEqual(await tools.assignCode(w.file('Arch/New.md')), 'AR-05');
    assert.strictEqual(props(w, 'Arch/New.md').code, 'AR-05');
    assert.ok(obsidian.Notice.log.some((m) => String(m).startsWith('AR-05 written to New.')), obsidian.Notice.log.slice(-1)[0]);
    assert.strictEqual(await tools.assignCode(w.file('Arch/A.md')), null, 'a code written over one');
    assert.strictEqual(props(w, 'Arch/A.md').code, 'AR-04');
    // A folder with none: its prefix asked, the first code its.
    const first = tools.assignCode(w.file('Journal/Day.md'));
    await settle();
    const m = front();
    assert.strictEqual(m.contentEl.querySelector('input').value, 'JO');
    m.contentEl.querySelector('input').value = 'jn';
    m.contentEl.querySelector('.dr-sheet-actions > .dr-button:last-child').click();
    assert.strictEqual(await first, 'JN-01');
    // From the palette only where it can be done; in a coded note's menu, grey, with which code it has.
    await w.app.workspace.getLeaf().openFile(w.file('Arch/A.md'));
    assert.strictEqual(w.app.commands.commands['design-redux:assign-code'].checkCallback(true), false);
    const menu = dr.noteMenu(w.plugin, w.file('Arch/A.md'));
    const item = menu.items.find((i) => (i.title.textContent || i.title) && String(i.title.textContent || i.title).startsWith('Assign code'));
    assert.ok(item && item.disabled, 'the entry is not grey on a coded note');
    assert.strictEqual(item.title.textContent, 'Assign codeHas AR-04');
  });

  await check('rename a tag everywhere: in properties and text, nested ones too, not in code or a longer tag; one Undo puts the text back', async () => {
    const w = await world(VAULT);
    const tools = feature(w, 'PropertyTools');
    const before = w.text('Logic/A.md');
    await tools.renameTag('formal', 'rigorous');
    assert.deepStrictEqual(props(w, 'Logic/A.md').tags, ['rigorous', 'logic/proof']);
    assert.ok(w.text('Logic/A.md').includes('Text #rigorous and #formalism and `#formal` here.'));
    assert.ok(w.text('Logic/B.md').includes('#rigorous/sub'));
    await tools.bulk.undo();
    const body = (t) => t.replace(/^---\n[\s\S]*?\n---\n/, '');
    assert.strictEqual(body(w.text('Logic/A.md')), body(before));
    assert.deepStrictEqual(props(w, 'Logic/A.md').tags, ['formal', 'logic/proof']);
  });

  await check('a note written after a bulk change keeps what was written: Undo leaves its text alone', async () => {
    const w = await world(VAULT);
    const tools = feature(w, 'PropertyTools');
    await tools.renameTag('formal', 'rigorous');
    const file = w.app.vault.getAbstractFileByPath('Logic/A.md');
    await w.app.vault.process(file, (t) => `${t}\nWritten since.`);
    await tools.bulk.undo();
    assert.ok(w.text('Logic/A.md').includes('Written since.'));
    assert.ok(w.text('Logic/A.md').includes('Text #rigorous'));
  });

  await check('graph routes: the long lines worked out from links alone; left out of a graph only once turned on for its kind', async () => {
    assert.deepStrictEqual(dr.redundantLinks({ A: { B: 1, C: 1 }, B: { C: 1 }, C: {} }), [['A', 'C']]);
    assert.deepStrictEqual(dr.redundantLinks({ A: { B: 1 }, B: { A: 1 } }), []);
    const w = await world({ 'A.md': '[[B]] [[C]]', 'B.md': '[[C]]', 'C.md': '' });
    const link = (a, b) => ({ source: { id: a }, target: { id: b }, line: { visible: true } });
    const renderer = { links: [link('A.md', 'B.md'), link('A.md', 'C.md'), link('B.md', 'C.md')], changed() { this.n = (this.n || 0) + 1; } };
    w.app.viewRegistry.graph = (leaf) => {
      const view = new obsidian.ItemView(leaf);
      view.getViewType = () => 'graph';
      view.renderer = renderer;
      const controls = view.contentEl.appendChild(w.doc.createElement('div'));
      controls.className = 'graph-controls';
      controls.appendChild(w.doc.createElement('input')).type = 'search';
      return view;
    };
    const leaf = w.app.workspace.getLeaf();
    await leaf.setViewState({ type: 'graph', active: true });
    assert.deepStrictEqual(renderer.links.map((l) => l.line.visible), [true, true, true], 'routes are on before they were asked for');
    w.app.commands.executeCommandById('design-redux:toggle-graph-routes');
    await settle();
    assert.deepStrictEqual(w.plugin.settings.graphRouting, { graph: true });
    assert.deepStrictEqual(renderer.links.map((l) => l.line.visible), [true, false, true]);
    // The graph's filter: a field of the plugin's that writes the graph's own search.
    const input = leaf.view.contentEl.querySelector('.dr-graph-filter input');
    input.value = 'domain=Law, status';
    key(input, 'Enter');
    await settle();
    assert.strictEqual(leaf.view.contentEl.querySelector('.graph-controls input').value, '[domain:Law] [status]');
    assert.deepStrictEqual(w.plugin.settings.graphFilters.graph, { text: 'domain=Law, status' });
    // A folder's graph, from its menu: Obsidian's own, in a new tab, its search the folder's path.
    await w.app.vault.createFolder('Law');
    const opened = await w.plugin.features.find((f) => f instanceof dr.GraphFilter).openFolder(w.app.vault.getAbstractFileByPath('Law'));
    assert.strictEqual(opened.view.getViewType(), 'graph');
    assert.notStrictEqual(opened, leaf, 'the folder’s graph took the open one’s tab');
    assert.strictEqual(opened.view.contentEl.querySelector('.graph-controls input').value, 'path:"Law/"');
    assert.ok(w.app.commands.commands['design-redux:open-graph-folder']);
    w.plugin.unload();
    assert.deepStrictEqual(renderer.links.map((l) => l.line.visible), [true, true, true], 'unloading left lines out');
    assert.ok(!leaf.view.contentEl.querySelector('.dr-graph-filter'));
  });

  await check('the 3D graph: the same cloud every time, seen in perspective (near larger); spheres and lines drawn far to near; picked by a click, opened by a second; turned by the keys', async () => {
    const files = {};
    for (let i = 0; i < 30; i++) files[`N${i}.md`] = `[[N${(i * 7 + 3) % 30}]] [[N${(i + 1) % 30}]]`;
    const w = await world(files);
    const space = dr.graphSpace(w.plugin);
    assert.strictEqual(space.nodes.length, 30);
    const a = dr.layoutSpace(30, space.links);
    const b = dr.layoutSpace(30, space.links);
    assert.ok(a.every((v, i) => v === b[i]) && a.every(Number.isFinite), 'the layout differs from run to run');
    assert.strictEqual(dr.graphSpace(w.plugin, w.file('N0.md'), 1).nodes.length, 5);
    const t = Date.now();
    dr.layoutSpace(2000, Array.from({ length: 3000 }, (_, i) => [i % 2000, (i * 13) % 2000]));
    assert.ok(Date.now() - t < 4000, `2,000 notes took ${Date.now() - t}ms to lay out`);
    // In perspective: of two notes the same size, the nearer is drawn larger and further from the middle.
    const two = new Float32Array([10, 0, 30, 10, 0, -30]);
    const seen = dr.project(two, { yaw: 0, pitch: 0, zoom: 1, w: 100, h: 100, radius: 32 });
    assert.ok(seen[3] > 1 && seen[7] < 1 && seen[2] > seen[6], 'no perspective: near and far are the same size');
    assert.ok(seen[0] - 50 > seen[4] - 50, 'the nearer note is not further from the middle');
    assert.ok(dr.sphereRadius(4, seen[3], 1, 5) > dr.sphereRadius(4, seen[7], 1, 5) && dr.sphereRadius(9, 1, 1, 5) > dr.sphereRadius(1, 1, 1, 5));
    // Drawn far to near, spheres and lines together: a line between two far notes goes before a near sphere.
    const order = dr.drawOrder(new Float32Array([0, 0, -5, 1, 0, 0, -4, 1, 0, 0, 9, 1]), [[0, 1]]);
    assert.deepStrictEqual(order.map((it) => (it.link ? 'link' : it.sphere)), [0, 'link', 1, 2]);
    const g3 = feature(w, 'Graph3D');
    const leaf = await g3.open(null);
    await settle();
    const view = leaf.view;
    assert.ok(view.canvas && !/\d/.test(view.canvas.getAttribute("aria-label")) && !view.contentEl.querySelector(".dr-head .dr-muted"), "a count on the 3D graph");
    assert.ok(drawn.spheres >= 30 && drawn.strokes >= 1, 'no spheres or no lines were drawn');
    const [x, y] = [view.screen[0], view.screen[1]];
    const at = (type) => view.canvas.dispatchEvent(new window.MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
    at('pointerdown'); at('pointerup');
    const picked = view.picked;
    assert.ok(picked >= 0 && w.plugin.selection.path === view.space.nodes[picked].id);
    at('pointerdown'); at('pointerup');
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, view.space.nodes[picked].id);
    const yaw = view.look.yaw;
    key(view.canvas, 'ArrowRight');
    assert.ok(view.look.yaw > yaw);
    w.app.viewRegistry.graph = (l) => { const v = new obsidian.ItemView(l); v.getViewType = () => 'graph'; return v; };
    view.leaf.workspace.setActiveLeaf(view.leaf);
    w.app.commands.executeCommandById('design-redux:toggle-graph-3d');
    await settle();
    assert.strictEqual(view.leaf.getViewState().type, 'graph');
  });

  await check('maps: one model of a tree; laid out with no two boxes on each other; folded and unfolded; a note\'s map follows its parents and stops at a circle', async () => {
    const files = { 'Logic/A.md': '', 'Logic/B.md': '', 'Logic/Sets/S1.md': '', 'Logic/Sets/Deep/D.md': '', 'Root.md': '', 'Kid.md': '---\nparent: "[[Root]]"\n---\n', 'Grandkid.md': '---\nparent: "[[Kid]]"\n---\n', 'X.md': '---\nparent: "[[Y]]"\n---\n', 'Y.md': '---\nparent: "[[X]]"\n---\n' };
    const w = await world(files);
    assert.strictEqual(dr.folderMap(w.plugin, w.app.vault.getRoot()).label, 'Seminar', 'the vault\'s map is not named after the vault');
    const tree = dr.folderMap(w.plugin, w.file('Logic'));
    assert.deepStrictEqual(tree.children.map((c) => c.label), ['Sets', 'A', 'B']);
    assert.strictEqual(tree.children[0].children.find((c) => c.label === 'Deep').folded, true);
    const boxes = (root) => Array.from(dr.layoutMap(root).at.values());
    const overlap = (list) => list.some((p, i) => list.some((q, j) => j > i && p.x === q.x && Math.abs(p.y - q.y) < dr.MAP.nodeH));
    assert.ok(!overlap(boxes(tree)));
    dr.foldAll(tree, false);
    assert.strictEqual(dr.shownNodes(tree).length, 7);
    assert.ok(!overlap(boxes(tree)));
    const kin = dr.noteMap(w.plugin, w.file('Root.md'));
    assert.deepStrictEqual([kin.label, kin.children[0].label, kin.children[0].children[0].label], ['Root', 'Kid', 'Grandkid']);
    assert.strictEqual(dr.shownNodes(dr.noteMap(w.plugin, w.file('X.md'))).length, 2, 'a circle of parents did not stop');
  });

  await check('the map\'s view: the toolbar the plugin\'s glyphs, the keys walk the tree, Space folds, Enter opens; 500 nodes at once', async () => {
    const files = {};
    for (let f = 0; f < 10; f++) for (let n = 0; n < 49; n++) files[`Big/F${f}/N${n}.md`] = '';
    files['Big/Top.md'] = '';
    const w = await world(files);
    const maps = feature(w, 'Maps');
    const t = Date.now();
    const leaf = await maps.open(w.file('Big'));
    await settle();
    const view = leaf.view;
    dr.foldAll(view.root, false);
    view.draw();
    const took = Date.now() - t;
    assert.strictEqual(view.contentEl.querySelectorAll('.dr-map-node').length, 502, 'the folder, its 10 folders, their 490 notes and its own note');
    assert.ok(took < 1500, `500 nodes took ${took}ms`);
    assert.strictEqual(view.contentEl.querySelectorAll('.dr-map-links path').length, 1, 'the links are not one path');
    const tools = Array.from(view.contentEl.querySelectorAll('.dr-head .dr-icon-button'));
    assert.deepStrictEqual(tools.map((b) => b.querySelector('svg').getAttribute('data-icon')), ['dr-fold', 'dr-unfold', 'dr-fit', 'dr-minus', 'dr-plus']);
    tools[0].click();
    assert.strictEqual(view.contentEl.querySelectorAll('.dr-map-node').length, 12);
    const node = (label) => Array.from(view.contentEl.querySelectorAll('.dr-map-node')).find((n) => n.textContent.startsWith(label));
    const root = node('Big');
    assert.strictEqual(root.getAttribute('aria-selected'), 'true');
    // Words on the ground: no glyph and no colour on any node.
    assert.strictEqual(view.contentEl.querySelectorAll('.dr-map-node svg, .dr-map-node [data-colour]').length, 0);
    key(root, 'ArrowRight');
    assert.ok(node('F0').getAttribute('aria-selected') === 'true' && w.doc.activeElement === node('F0'));
    key(node('F0'), 'ArrowDown');
    assert.strictEqual(node('F1').getAttribute('aria-selected'), 'true');
    key(node('F1'), ' ');
    assert.strictEqual(node('F1').getAttribute('aria-expanded'), 'true');
    key(node('F1'), 'ArrowRight');
    key(w.doc.activeElement, 'Enter');
    await settle();
    assert.strictEqual(w.app.workspace.getActiveFile().path, 'Big/F1/N0.md');
    assert.ok(w.app.viewRegistry['design-redux-outline'], 'a retired view type is not registered');
  });

  await check('the menu filter marks an unwanted entry of Obsidian\'s menus, and takes its mark off when turned off', async () => {
    const w = await world({});
    const menu = w.doc.createElement('div');
    menu.className = 'menu';
    ['Copy', 'Rename property', 'Add file property'].forEach((t) => { const item = menu.appendChild(w.doc.createElement('div')); item.className = 'menu-item'; item.appendChild(w.doc.createElement('div')).className = 'menu-item-title'; item.firstChild.textContent = t; });
    w.doc.body.appendChild(menu);
    await settle();
    assert.deepStrictEqual(Array.from(menu.children).map((i) => i.classList.contains('dr-menu-hidden')), [false, true, true]);
    w.plugin.features.find((f) => f.constructor.name === 'MenuFilter').off();
    assert.ok(!menu.querySelector('.dr-menu-hidden'));
  });

  await check('the actions menu: everything that needs nothing picked, sectioned; diagnostics say nothing of the notes', async () => {
    const w = await world({ 'Private thoughts.md': 'secret words' });
    w.app.commands.executeCommandById('design-redux:open-actions');
    const titles = obsidian.Menu.shown.titles();
    ['Open library', 'Open 3D graph', 'Look the library over', 'Rename a property everywhere…'].forEach((t) => assert.ok(titles.includes(t), `${t} is not on the actions menu`));
    assert.ok(!titles.includes('Open actions menu'));
    const text = dr.diagnosticsText(w.plugin);
    assert.ok(/^Design Redux 4\.0\.0/.test(text) && /Notes: 1;/.test(text));
    assert.ok(!/Private|secret/.test(text), 'diagnostics give away a note');
    w.app.commands.executeCommandById('design-redux:copy-diagnostics');
    await settle();
    assert.strictEqual(board, text);
  });

  check.done();
})();
