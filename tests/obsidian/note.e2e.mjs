// The note and the graph in the real app: pages in reading view, the 3D graph, routes on the real graph.
import { browser, expect } from '@wdio/globals';
import { GUIDE_NOTES, OLD_NOTES, auditGuides } from './guides.mjs';
import { readUntil, shot, suite } from './helpers.mjs';

/** In the active note, what stands round its title, in order, and how far its head moves when the text is scrolled 200px. */
const lookAt = (mode) => browser.execute(async (mode) => {
  const view = document.querySelector('.workspace-leaf.mod-active .view-content');
  const place = mode === 'source' ? view.querySelector('.markdown-source-view .cm-sizer') : view.querySelector('.markdown-preview-sizer > .mod-header');
  if (!place) return { order: [] };
  const names = { 'dr-note-place': 'folder', 'inline-title': 'title', 'metadata-container': 'properties', 'dr-note-head': 'head', 'cm-contentContainer': 'text' };
  const order = Array.from(place.children).map((c) => names[Array.from(c.classList).find((k) => names[k])]).filter(Boolean);
  const head = place.querySelector(':scope > .dr-note-head');
  const title = place.querySelector(':scope > .inline-title');
  if (!head || !title) return { order };
  // The path and the title on one line: the same top, and the title's first letter a unit or two after the path's slash.
  const path = place.querySelector(':scope > .dr-note-place');
  const glyph = (node) => { const range = document.createRange(); range.setStart(node, 0); range.setEnd(node, 1); return range.getBoundingClientRect(); };
  const letter = title.firstChild ? glyph(title.firstChild) : title.getBoundingClientRect();
  const slash = path ? glyph(Array.from(path.children).filter((c) => c.textContent === '/').pop().firstChild) : null;
  const line = slash ? [Math.round(slash.top - letter.top), Math.round(letter.left - slash.right)] : null;
  const [h, t] = [head.getBoundingClientRect(), title.getBoundingClientRect()];
  // Whatever the app scrolls the note in: the nearest box round the head that has more to show than it shows.
  let scroller = head.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
  if (!scroller) return { order, line, moved: 0, edges: [Math.round(h.left - t.left), Math.round(h.right - t.right)] };
  scroller.scrollTop = 200;
  await new Promise((r) => setTimeout(r, 400));
  const moved = h.top - head.getBoundingClientRect().top;
  scroller.scrollTop = 0;
  return { order, line, moved, edges: [Math.round(h.left - t.left), Math.round(h.right - t.right)] };
}, mode);

suite('Design Redux in Obsidian: notes and graphs', function () {
  it('puts the path on the title\'s line and the head under it, in both views, as wide as the text, scrolling with it', async function () {
    const lines = Array.from({ length: 120 }, (_, i) => `Line ${i + 1} of the first page.`).join('\n\n');
    await browser.executeObsidian(async ({ app }, lines) => {
      const file = app.vault.getAbstractFileByPath('Politics/Long.md') || (await app.vault.create('Politics/Long.md', `---\nalbum: Politics\n---\n${lines}\n\n%%page: Sources%%\nThe second page.\n`));
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
    }, lines);
    const editing = await readUntil(() => lookAt('source'), (r) => r.order.includes('head') && r.order.includes('folder'));
    await shot('note-head-editing');
    await browser.executeObsidian(async ({ app }) => {
      await app.workspace.getLeaf(false).setViewState({ type: 'markdown', state: { file: 'Politics/Long.md', mode: 'preview' } });
    });
    // Reading view takes the editor's place in the text once it has drawn: let it, then scroll.
    await browser.pause(1500);
    const reading = await readUntil(() => lookAt('preview'), (r) => r.order.includes('head') && r.order.includes('folder'));
    await shot('note-head-reading');
    [editing, reading].forEach((r) => {
      const at = (name) => r.order.indexOf(name);
      expect(at('folder')).toBe(at('title') - 1);
      expect(at('title')).toBeLessThan(at('head'));
      expect(Math.abs(r.line[0])).toBeLessThanOrEqual(2);
      expect(r.line[1]).toBeGreaterThanOrEqual(8);
      expect(r.line[1]).toBeLessThanOrEqual(20);
      if (r.order.includes('text')) expect(at('head')).toBeLessThan(at('text'));
      expect(r.edges).toEqual([0, 0]);
      expect(r.moved).toBeGreaterThan(150);
    });
  });

  it('keeps the path and the title on one line through switches of note and mode: Obsidian moves its one title between the editor and reading view, and the path follows it', async function () {
    const lined = (r) => r.line && Math.abs(r.line[0]) <= 2 && r.line[1] >= 8 && r.line[1] <= 20;
    const open = (path, mode) => browser.executeObsidian(async ({ app }, path, mode) => {
      const file = app.vault.getAbstractFileByPath(path) || (await app.vault.create(path, '---\nstatus: draft\n---\nText.\n'));
      await app.workspace.getLeaf(false).openFile(file, { state: { mode, source: false } });
    }, path, mode);
    const seen = [];
    for (const [path, mode] of [['Politics/Switched a.md', 'preview'], ['Politics/Switched b.md', 'source'], ['Politics/Switched a.md', 'source'], ['Politics/Switched b.md', 'preview']]) {
      await open(path, mode);
      seen.push(await readUntil(() => lookAt(mode), lined, 4000).catch(() => null));
    }
    for (let i = 0; i < 2; i++) {
      const was = await browser.executeObsidian(({ app }) => { const mode = app.workspace.activeLeaf.view.getMode(); app.commands.executeCommandById('markdown:toggle-preview'); return mode; });
      seen.push(await readUntil(() => lookAt(was === 'preview' ? 'source' : 'preview'), lined, 4000).catch(() => null));
    }
    expect(seen.map((r) => !!r && lined(r))).toEqual([true, true, true, true, true, true]);
  });

  it('draws a note\'s mentions right under its text in the editor, as in reading view: each linking note with the line that links, the unlinked folded; a short note does not scroll for them', async function () {
    const seen = await browser.executeObsidian(async ({ app }) => {
      const at = `Mentioned ${Date.now()}`;
      await app.vault.create(`Politics/${at}.md`, 'A short note.\n');
      await app.vault.create(`Politics/${at} source.md`, `Read [[${at}]] first.\n`);
      await new Promise((r) => setTimeout(r, 800));
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(`Politics/${at}.md`), { state: { mode: 'source', source: false } });
      await new Promise((r) => setTimeout(r, 1500));
      const leaf = document.querySelector('.workspace-leaf.mod-active');
      const foot = leaf.querySelector('.cm-sizer > .dr-note-foot');
      const lines = Array.from(leaf.querySelectorAll('.cm-content > .cm-line')).filter((l) => l.textContent.trim());
      const scroller = leaf.querySelector('.cm-scroller');
      return {
        gap: foot ? Math.round(foot.getBoundingClientRect().top - lines[lines.length - 1].getBoundingClientRect().bottom) : null,
        rows: foot ? Array.from(foot.querySelectorAll('.dr-row')).map((r) => [r.querySelector('.dr-row-name').textContent, (r.querySelector('.dr-row-line') || {}).textContent, (r.querySelector('.dr-row-line-mark') || {}).textContent]) : null,
        unlinked: foot ? (foot.querySelector('.dr-mentions-toggle') || {}).textContent : null,
        scrolls: scroller.scrollHeight > scroller.clientHeight + 1,
        at,
      };
    });
    expect(seen.gap).toBeGreaterThanOrEqual(0);
    expect(seen.gap).toBeLessThanOrEqual(72);
    expect(seen.rows).toEqual([[`${seen.at} source`, `Read ${seen.at} first.`, seen.at]]);
    expect(seen.unlinked).toBe('Unlinked mentions');
    expect(seen.scrolls).toBe(false);
  });

  it('shows many page tabs whole: one the edge would cut is not drawn, and an ellipsis stands there', async function () {
    const text = Array.from({ length: 12 }, (_, i) => `%%page: Exercises for week ${i + 1}%%\nText ${i + 1}.`).join('\n');
    await browser.executeObsidian(async ({ app }, text) => {
      const file = app.vault.getAbstractFileByPath('Politics/Many pages.md') || (await app.vault.create('Politics/Many pages.md', text));
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
    }, text);
    const seen = await readUntil(() => browser.execute(() => {
      const row = document.querySelector('.workspace-leaf.mod-active .cm-sizer .dr-note-head .dr-tabs');
      if (!row) return null;
      const box = row.getBoundingClientRect();
      const column = row.closest('.dr-note-head').getBoundingClientRect();
      const room = row.hasAttribute('data-more-after') ? 32 : 0;
      const tabs = Array.from(row.children);
      const shown = tabs.filter((t) => !t.hasAttribute('data-cut'));
      const cut = shown.filter((t) => { const r = t.getBoundingClientRect(); return r.left < box.left - 0.5 || r.right > box.right - room + 0.5; });
      return { tabs: tabs.length, shown: shown.length, cut: cut.length, after: row.hasAttribute('data-more-after'), inColumn: box.right <= column.right + 0.5 };
    }), (r) => r && r.tabs === 12 && r.shown < 12);
    await shot('many-tabs');
    expect(seen.inColumn).toBe(true);
    expect(seen.cut).toBe(0);
    expect(seen.after).toBe(true);
  });

  it('hides the other pages in reading view', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath('Politics/Pages.md');
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: 'preview' } });
    });
    const text = await readUntil(
      () => browser.execute(() => (document.querySelector('.workspace-leaf.mod-active .markdown-preview-view') || {}).innerText || ''),
      (t) => t.includes('First page text')
    );
    expect(text).toContain('First page text');
    expect(text).not.toContain('Second page text');
    await shot('pages-reading');
    // A page's text right under its marker, as Add page writes it, is one block with the marker: shown with its page.
    const pages = await browser.executeObsidian(async ({ app }) => {
      const path = `Politics/Marked pages ${Date.now()}.md`;
      const file = await app.vault.create(path, '---\nalbum: Politics\n---\n%%page: Notes%%\nNotes text.\n\n%%page: Sources%%\nSources text.\n');
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'preview' } });
      return path;
    });
    const shown = () => browser.execute(() => (document.querySelector('.workspace-leaf.mod-active .markdown-preview-view') || {}).innerText || '');
    const first = await readUntil(shown, (t) => t.includes('Notes text'));
    expect(first).not.toContain('Sources text');
    await browser.executeObsidian(async ({ app }, path) => {
      const pages = app.plugins.plugins['design-redux'].features.find((f) => f.constructor.name === 'NotePages');
      await pages.open(app.vault.getAbstractFileByPath(path), 'Sources');
    }, pages);
    const second = await readUntil(shown, (t) => t.includes('Sources text'));
    expect(second).not.toContain('Notes text');
  });

  it('shows every page as plain text in the file on disk', async function () {
    const raw = await browser.executeObsidian(({ app }) => app.vault.adapter.read('Politics/Pages.md'));
    expect(raw).toContain('%%page: Sources%%');
    expect(raw).toContain('Second page text.');
  });

  it('opens the 3D graph: notes as spheres in perspective, their links as lines', async function () {
    // A small linked vault of its own: a ring of notes, each linked on to the next and across.
    await browser.executeObsidian(async ({ app }) => {
      if (!app.vault.getAbstractFileByPath('Graph')) await app.vault.createFolder('Graph');
      for (let i = 0; i < 14; i++) {
        const path = `Graph/G${i}.md`;
        if (!app.vault.getAbstractFileByPath(path)) await app.vault.create(path, `[[G${(i + 1) % 14}]] [[G${(i * 5 + 3) % 14}]]`);
      }
      await new Promise((r) => setTimeout(r, 1200));
      app.commands.executeCommandById('design-redux:open-graph-3d');
    });
    const seen = await readUntil(
      () => browser.executeObsidian(({ app }) => {
        const leaf = app.workspace.getLeavesOfType('design-redux-graph-3d')[0];
        const view = leaf && leaf.view;
        if (!view || !view.canvas || !view.screen) return null;
        // How much of the canvas is painted in something other than the ground: the spheres and the lines.
        const c = view.canvas;
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const ground = [data[0], data[1], data[2]];
        let painted = 0;
        for (let i = 0; i < data.length; i += 16) if (Math.abs(data[i] - ground[0]) + Math.abs(data[i + 1] - ground[1]) + Math.abs(data[i + 2] - ground[2]) > 60) painted++;
        const radii = view.space.nodes.map((_, i) => view.r(i));
        return { links: view.space.links.length, painted: painted / (data.length / 16), smallest: Math.min(...radii), largest: Math.max(...radii) };
      }),
      (v) => v && v.links > 0
    );
    expect(seen.links).toBeGreaterThanOrEqual(14);
    expect(seen.painted).toBeGreaterThan(0.005);
    expect(seen.smallest).toBeGreaterThanOrEqual(3);
    expect(seen.largest).toBeGreaterThan(seen.smallest);
    await browser.pause(500);
    await shot('graph-3d');
    await browser.executeObsidian(async ({ app }) => {
      app.workspace.getLeavesOfType('design-redux-graph-3d').forEach((l) => l.detach());
      const f = app.vault.getAbstractFileByPath('Graph');
      if (f) await app.vault.delete(f, true);
    });
  });

  it('turns routes on the real graph on and off without errors', async function () {
    const kinds = await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: 'graph', active: true });
      await new Promise((r) => setTimeout(r, 2000));
      app.commands.executeCommandById('design-redux:toggle-graph-routes');
      await new Promise((r) => setTimeout(r, 800));
      const p = app.plugins.plugins['design-redux'];
      const routes = p.features.find((f) => f.constructor.name === 'GraphRoutes');
      const on = routes.active('graph');
      app.commands.executeCommandById('design-redux:toggle-graph-routes');
      await new Promise((r) => setTimeout(r, 800));
      return [on, routes.active('graph')];
    });
    expect(kinds).toEqual([true, false]);
  });

  it('opens the map of the vault', async function () {
    await browser.executeObsidian(({ app }) => { app.commands.executeCommandById('design-redux:open-map'); });
    const n = await readUntil(
      () => browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('design-redux-mindmap').length),
      (v) => v > 0
    );
    expect(n).toBeGreaterThan(0);
    await browser.pause(1000);
    await shot('map');
  });

  it('goes to a footnote picked in the palette, each as it reads, with the keys back in the text', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const path = 'Politics/Cited.md';
      const file = app.vault.getAbstractFileByPath(path) || (await app.vault.create(path, 'One[^1] two[^2].\n\n[^1]: Compare [[Home|the home note]], 4.\n[^2]: Plain.\n'));
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
      app.commands.executeCommandById('design-redux:show-footnotes');
    });
    const offered = await readUntil(
      () => browser.execute(() => Array.from(document.querySelectorAll('.prompt .suggestion-item')).map((e) => e.textContent.replace(/\s+/g, ' '))),
      (v) => v.length > 1
    );
    expect(offered).toEqual(['1 Compare the home note, 4.', '2 Plain.']);
    await browser.keys(['ArrowDown', 'Enter']);
    const at = await readUntil(
      () => browser.executeObsidian(({ app }) => ({ cursor: app.workspace.activeEditor.editor.getCursor(), inText: !!document.activeElement.closest('.cm-editor') })),
      (v) => v.cursor.ch === 11
    );
    expect(at).toEqual({ cursor: { line: 0, ch: 11 }, inText: true });
  });

  it('draws an outline (1.1., 1.2.) as Obsidian draws its own numbered lists, and leaves typing in it to Obsidian: Enter after an item is a new line, no marker', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const path = 'Politics/Outline.md';
      const start = '1. Intro\n1.1. Background\n1.2. Scope\n\t1.2.1. Detail\n';
      const had = app.vault.getAbstractFileByPath(path);
      // Written afresh, so a second try starts where the first did.
      const file = had ? (await app.vault.modify(had, start), had) : await app.vault.create(path, start);
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: 'source', source: false } });
      const editor = app.workspace.activeEditor.editor;
      editor.focus();
      editor.setCursor({ line: 1, ch: editor.getLine(1).length });
    });
    const value = () => browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.getValue());
    await browser.keys(['Enter']);
    await browser.keys('New');
    expect(await readUntil(value, (t) => t.includes('New'))).toBe('1. Intro\n1.1. Background\nNew\n1.2. Scope\n\t1.2.1. Detail\n');
    // Beside Obsidian's own "1.": the same grey, the same inset, the same spacing between items.
    const drawn = await browser.execute(() => {
      const lines = Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line'));
      const own = lines.find((l) => l.textContent.startsWith('1. Intro'));
      const ours = lines.find((l) => l.textContent.startsWith('1.1. '));
      const mark = (l) => l.querySelector('.cm-formatting-list-ol');
      const box = (l) => l.getBoundingClientRect();
      return {
        colour: [getComputedStyle(mark(own)).color, getComputedStyle(mark(ours)).color],
        spacing: [getComputedStyle(own).paddingTop, getComputedStyle(ours).paddingTop],
        inset: [Math.round(mark(own).getBoundingClientRect().left - box(own).left), Math.round(mark(ours).getBoundingClientRect().left - box(ours).left)],
        hang: parseFloat(getComputedStyle(ours).paddingLeft) > 0,
        // Each of our markers fits the box the hang reckons: its words never run into it.
        fits: lines.filter((l) => l.classList.contains('dr-marked-item')).map((l) => {
          const prefix = l.querySelector('.dr-list-prefix');
          const range = document.createRange();
          range.selectNodeContents(prefix);
          const room = prefix.getBoundingClientRect().right - range.getBoundingClientRect().left;
          return range.getBoundingClientRect().width <= room + 0.5;
        }),
      };
    });
    expect(drawn.colour[1]).toBe(drawn.colour[0]);
    expect(drawn.spacing[1]).toBe(drawn.spacing[0]);
    expect(drawn.inset[1]).toBe(drawn.inset[0]);
    expect(drawn.hang).toBe(true);
    expect(drawn.fits).toEqual([true, true, true]);
    await shot('outline-list-editor');
    await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.getMostRecentLeaf();
      await leaf.setViewState({ type: 'markdown', state: { file: 'Politics/Outline.md', mode: 'preview' } });
    });
    const rows = await readUntil(
      () => browser.execute(() => Array.from(document.querySelectorAll('.workspace-leaf.mod-active .markdown-preview-view li.dr-own-marked')).map((li) => li.dataset.marker)),
      (v) => v.length >= 3
    );
    expect(rows).toEqual(['1.1.', '1.2.', '1.2.1.']);
    const read = await browser.execute(() => {
      const view = document.querySelector('.workspace-leaf.mod-active .markdown-preview-view');
      const own = view.querySelector('ol > li:not(.dr-own-marked)');
      const ours = view.querySelector('ol > li.dr-own-marked');
      const marker = (li) => getComputedStyle(li, '::marker');
      return { colour: [marker(own).color, marker(ours).color], content: marker(ours).content, spacing: [getComputedStyle(own).paddingTop, getComputedStyle(ours).paddingTop] };
    });
    expect(read.colour[1]).toBe(read.colour[0]);
    expect(read.spacing[1]).toBe(read.spacing[0]);
    expect(read.content).toContain('1.1.');
    await shot('outline-list');
  });

  it('draws an item written as text where Markdown makes its line code (indented past its list after a blank line) as it draws every other, and the outline command makes such lines Obsidian\'s own', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const text = '2. [[Responsible government]]\n\ti. **Summary**\n\tWords.\n\n\t2.1. [[Parliamentary accountability]]\n\t\ti. **Summary**\n\n\t\tii. **Function**\n\t\tMore words.\n';
      // Written afresh, so a second try starts where the first did (the first turns its outline into Obsidian's lists).
      const had = app.vault.getAbstractFileByPath('Politics/Indented.md');
      const file = had ? (await app.vault.modify(had, text), had) : await app.vault.create('Politics/Indented.md', text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      app.workspace.activeEditor.editor.setCursor({ line: 0, ch: 0 });
    });
    const marked = await readUntil(
      () => browser.execute(() => Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line.dr-marked-item')).map((l) => l.textContent.trim())),
      (v) => v.join('|') === 'i. Summary|2.1. Parliamentary accountability|i. Summary|ii. Function'
    );
    expect(marked).toEqual(['i. Summary', '2.1. Parliamentary accountability', 'i. Summary', 'ii. Function']);
    const code = () => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active .cm-hmd-indented-code').length);
    // The outline command makes the note's outline numbers Obsidian's lists: nothing under them is code any more, and 2.1. reads as it did.
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:make-outline-list'));
    expect(await readUntil(code, (n) => n === 0)).toBe(0);
    const text = await browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.getValue());
    expect(text).toContain('\t1. [[Parliamentary accountability]]\n');
    expect(text).toContain('numbering: "1.1"');
    await browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.setCursor({ line: 0, ch: 0 }));
    const labels = await readUntil(
      () => browser.execute(() => Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line .dr-number')).map((n) => n.textContent.trim())),
      (v) => v.includes('2.1.')
    );
    expect(labels).toContain('2.1.');
    await shot('outline-made-lists');
  });

  it('draws what Markdown takes for code under a list as the note\'s text: each line the editor\'s, its words as live preview draws any line\'s (an element\'s marks only where the cursor touches it), without the code\'s look, and in reading view', async function () {
    const text = 'A. regime\n1. [[Fusion of powers]]\n\ti. **Summary**\n\tThe *fusion of powers* is the core.\n\n3. [[Responsible government]]\n\ti. **Summary**\n\tWords.\n\n\t3.1. [[Parliamentary accountability]]\n\t\ti. **Summary**\n\t\t*Parliamentary accountability* is the doctrine.\n\n\t\tii. **Function**\n\t\t*Parliamentary accountability* connects things.\n\n\t\t3.1.1. [[Parliamentary oversight]]\n\t\t\ti. **Summary**\n\t\t\t*Parliamentary oversight* is the mechanism.\n\n\t\t\tii. **Process**\n\t\t\tIt works in three stages.\n\n\t3.2. [[Confidence convention]]\n\t\ti. **Summary**\n';
    const path = await browser.executeObsidian(async ({ app }, text) => {
      const path = `Politics/As text ${Date.now()}.md`;
      const file = await app.vault.create(path, text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      app.workspace.activeEditor.editor.setCursor({ line: 0, ch: 0 });
      return path;
    }, text);
    const look = () => browser.execute(() => {
      const view = document.querySelector('.workspace-leaf.mod-active .markdown-source-view');
      // Each such line stays a line of the editor's, its words drawn in it as live preview draws any line's.
      const lines = Array.from(view.querySelectorAll('.cm-line.dr-as-text-raw'));
      const plain = Array.from(view.querySelectorAll('.cm-line')).find((l) => l.textContent.includes('is the doctrine'));
      return {
        lines: lines.length,
        apart: view.querySelectorAll('.cm-content > .dr-as-text-block').length,
        marks: lines.filter((l) => l.textContent.includes('**')).length,
        bold: lines.flatMap((l) => Array.from(l.querySelectorAll('.cm-strong'))).map((b) => b.textContent),
        links: lines.flatMap((l) => Array.from(l.querySelectorAll('.cm-hmd-internal-link .cm-underline'))).map((a) => a.textContent),
        face: lines.length ? [getComputedStyle(lines[0].querySelector('.cm-strong')).fontFamily, getComputedStyle(plain).fontFamily] : [],
        // The guides: Obsidian's own, on the line above as on these.
        guides: (() => {
          const mark = (el) => { const s = getComputedStyle(el, '::before'); return [Math.round(el.getBoundingClientRect().left + parseFloat(s.marginLeft)), s.borderRightColor, s.borderRightWidth]; };
          return { own: Array.from(plain.querySelectorAll('.cm-indent')).map(mark), ours: lines.length ? Array.from(lines[0].querySelectorAll('.cm-indent')).map(mark) : [] };
        })(),
      };
    });
    const shown = await readUntil(look, (v) => v.lines > 0 && v.bold.length > 0);
    expect(shown.apart).toBe(0);
    expect(shown.marks).toBe(0);
    expect(shown.bold).toEqual(['Function', 'Summary', 'Process']);
    expect(shown.links).toEqual(['Parliamentary oversight']);
    expect(shown.face[0]).toBe(shown.face[1]);
    expect(shown.guides.ours).toEqual(shown.guides.own);
    await shot('as-text-editor');
    // The cursor in a word in bold: that word's marks shown, as live preview shows them, the rest of the lines as they were;
    // in the text's face and size, with no line round it, a long line hung by its indent.
    await browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.setCursor({ line: 13, ch: 9 }));
    const raw = await readUntil(
      () => browser.execute(() => {
        const lines = Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line.dr-as-text-raw'));
        const typed = lines.filter((l) => l.textContent.includes('**'));
        const code = typed.map((l) => l.querySelector('.cm-inline-code')).find(Boolean);
        const plain = document.querySelector('.workspace-leaf.mod-active .cm-line:not(.dr-as-text-raw)');
        return {
          lines: typed.map((l) => l.textContent.trim()),
          marks: typed.flatMap((l) => Array.from(l.querySelectorAll('.cm-formatting-strong'))).map((m) => m.textContent),
          border: code ? getComputedStyle(code).borderTopWidth : '',
          face: code ? [getComputedStyle(code).fontFamily, getComputedStyle(plain).fontFamily] : [],
          size: code ? [getComputedStyle(code).fontSize, getComputedStyle(plain).fontSize] : [],
          hung: lines.every((l) => parseFloat(getComputedStyle(l).textIndent) < 0),
        };
      }),
      (v) => v.lines.length > 0
    );
    expect(raw.lines).toEqual(['ii. **Function**']);
    expect(raw.marks).toEqual(['**', '**']);
    expect(raw.border).toBe('0px');
    expect(raw.face[0]).toBe(raw.face[1]);
    expect(raw.size[0]).toBe(raw.size[1]);
    expect(raw.hung).toBe(true);
    await shot('as-text-editing');
    // Typing in it is Obsidian's: Enter at the end of 3.1.1. is a new line, with no marker the plugin made.
    await browser.executeObsidian(({ app }) => {
      const editor = app.workspace.activeEditor.editor;
      editor.focus();
      editor.setCursor({ line: 16, ch: editor.getLine(16).length });
    });
    await browser.keys(['Enter']);
    await browser.keys('Next');
    const typed = await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.getLine(17)), (l) => l.includes('Next'));
    expect(typed.trim()).toBe('Next');
    await browser.executeObsidian(async ({ app }, path) => {
      await app.workspace.getMostRecentLeaf().setViewState({ type: 'markdown', state: { file: path, mode: 'preview' } });
    }, path);
    const read = await readUntil(
      () => browser.execute(() => {
        const view = document.querySelector('.workspace-leaf.mod-active .markdown-preview-view');
        return { code: view.querySelectorAll('li pre').length, bold: Array.from(view.querySelectorAll('li strong')).map((b) => b.textContent) };
      }),
      (v) => v.bold.length > 0
    );
    expect(read.code).toBe(0);
    expect(read.bold).toContain('Function');
    await shot('as-text-reading');
  });

  it('keeps a line Markdown takes for code still as the cursor goes into it: drawn as text or as typed, an item stands in the same place and is as tall', async function () {
    const text = '3. [[Responsible]]\n\ti. **Summary**\n\n\t3.1. [[Accountability]]\n\t\ti. **Summary**\n\n\t\tii. **Function**\n\t\tWords.\n\n\t\t3.1.1. [[Oversight]]\n';
    await browser.executeObsidian(async ({ app }, text) => {
      const file = await app.vault.create(`Politics/Still ${Date.now()}.md`, text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      app.workspace.activeEditor.editor.setCursor({ line: 0, ch: 0 });
    }, text);
    const where = () => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .cm-content');
      const at = (s) => {
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const i = n.data.indexOf(s);
          if (i < 0) continue;
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const b = r.getBoundingClientRect();
          return [Math.round(b.left), Math.round(b.top)];
        }
        return null;
      };
      return { item: at('ii.'), below: at('3.1.1') };
    });
    const away = await readUntil(where, (v) => v.item && v.below);
    for (const line of [6, 7]) {
      await browser.executeObsidian(({ app }, line) => app.workspace.activeEditor.editor.setCursor({ line, ch: 4 }), line);
      await browser.pause(300);
      expect([line, await where()]).toEqual([line, away]);
    }
  });

  it('leaves typing in a list written as text to Obsidian (Enter splits no item into a new one, nothing is counted on), and moves an item with what is under it from the palette', async function () {
    const value = () => browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.getValue());
    const at = (line, ch) => browser.executeObsidian(({ app }, line, ch) => { const e = app.workspace.activeEditor.editor; e.focus(); e.setCursor({ line, ch }); }, line, ch);
    await browser.executeObsidian(async ({ app }) => {
      const file = await app.vault.create(`Politics/Typing ${Date.now()}.md`, '3. Top\n\t3.1. one\n\tthree\n\t3.2. four\n\t3.3. five\n');
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
    });
    await at(1, 9);
    await browser.keys(['Enter']);
    await browser.keys('more');
    const typed = await readUntil(value, (t) => t.includes('more'));
    expect(typed).not.toMatch(/3\.2\. more/);
    expect(typed).toContain('\t3.2. four\n\t3.3. five');
    // An item moved up with what is under it (its words), from the palette's command; the markers stay where they were.
    await browser.executeObsidian(({ app }) => {
      const e = app.workspace.activeEditor.editor;
      e.setValue('3. Top\n\t3.1. one\n\tthree\n\t3.2. four\n\t3.3. five\n');
      e.focus();
      e.setCursor({ line: 3, ch: 8 });
    });
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:move-list-item-up'));
    expect(await readUntil(value, (t) => t.indexOf('four') < t.indexOf('one'))).toBe('3. Top\n\t3.1. four\n\t3.2. one\n\tthree\n\t3.3. five\n');
  });

  it('lays a list written as text out as Obsidian lays out its own: every line, an item, the words under one or one after a blank line, stands where the same line of an Obsidian list does, its guides with it', async function () {
    // The same list twice, Obsidian's numbers and markers written as text, each line at the same indent.
    // (A number straight after a line of words Obsidian takes for the words' text, not an item: so the words come after it.)
    const shape = (a, b, c) => `${a} One\n\t${b} Two\n\t\t${c} Three\n\t\tWords three.\n\tWords two.\n\n\t\t${b} After a gap\n`;
    const text = `${shape('a.', 'i.', '1.1.')}\nPart\n\n${shape('1.', '1.', '1.')}`;
    await browser.executeObsidian(async ({ app }, text) => {
      const file = await app.vault.create(`Politics/Laid out ${Date.now()}.md`, text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      app.workspace.activeEditor.editor.setCursor({ line: 8, ch: 0 });
    }, text);
    const measure = () => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .cm-content');
      const leftAt = (node, i) => { const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1); return Math.round(r.getBoundingClientRect().left); };
      // Each line's first character drawn, and its guides, in the order the lines come.
      return Array.from(root.querySelectorAll('.cm-line, .dr-as-text-line')).filter((l) => l.textContent.trim() && !l.textContent.includes('Part')).map((line) => {
        const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        let first = null;
        for (let n = walk.nextNode(); n && first === null; n = walk.nextNode()) { const i = n.data.search(/\S/); if (i >= 0) first = leftAt(n, i); }
        const guides = Array.from(line.querySelectorAll('.cm-indent')).filter((s) => parseFloat(getComputedStyle(s, '::before').borderInlineEndWidth) > 0).map((s) => Math.round(s.getBoundingClientRect().left));
        return [line.textContent.trim().slice(0, 12), first, guides];
      });
    });
    const got = await readUntil(measure, (v) => v.length >= 12);
    const ours = got.slice(0, 6);
    const own = got.slice(6, 12);
    ours.forEach(([name, x, guides], i) => expect([name, Math.abs(x - own[i][1]) <= 1 || x - own[i][1], guides]).toEqual([name, true, own[i][2]]));
    await shot('laid-out');
  });

  it('draws a list written as text to the screen pixel as Obsidian draws its own list of the same shape, at a fractional size and zoom: every line where and as tall as its twin, its guides in the same columns of pixels, lit as the twin\'s', async function () {
    const long = 'is the central body of the system made of the executive and the legislature';
    const twin = (m) => ['1. [[Parliament]]', `\t${m.i} **Summary**`, `\t*Parliament* ${long}`, '', `\t${m.ii} **Function**`, '', '', `\t${m.iii} **Upstream**`, '', `\t${m.c1} [[Cabinet]]`, `\t\t${m.i} **Summary**`, '', '', `\t\t${m.c1b} [[PM]]`, `\t\t\t${m.i} **Summary**`, '\t\t\tThe *PM* heads it', '', `\t\t\t${m.ii} **Function**`, '', `\t${m.c2} [[Confidence]]`, `\t\t${m.i} **Summary**`, '\t\tThe *chamber*'];
    const own = twin({ i: '1.', ii: '2.', iii: '3.', c1: '4.', c1b: '1.', c2: '5.' });
    const ours = twin({ i: 'i.', ii: 'ii.', iii: 'iii.', c1: '1.1.', c1b: '1.1.', c2: '1.2.' });
    // In one note, so both lists stand on the same edge, in the same width.
    const second = own.length + 3;
    const was = await browser.executeObsidian(async ({ app }, text) => {
      const was = app.vault.getConfig('baseFontSize');
      app.vault.setConfig('baseFontSize', 15);
      if (typeof app.updateFontSize === 'function') app.updateFontSize();
      require('electron').webFrame.setZoomFactor(1.1);
      const had = app.vault.getAbstractFileByPath('Politics/Twins.md');
      const file = had ? (await app.vault.modify(had, text), had) : await app.vault.create('Politics/Twins.md', text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      return was;
    }, own.concat(['', 'Part', '']).concat(ours).join('\n') + '\n');
    try {
      // One list's lines from the content's edge: height, first character, guides and which are lit, and their pixels.
      const read = async (first, cursor) => {
        const rows = await browser.executeObsidian(async ({ app }, first, cursor, n) => {
          const editor = app.workspace.activeEditor.editor;
          editor.focus();
          editor.setCursor({ line: first + cursor, ch: 0 });
          const view = editor.cm;
          view.dispatch({ effects: require('@codemirror/view').EditorView.scrollIntoView(view.state.doc.line(first + 1).from, { y: 'start', yMargin: 40 }) });
          await new Promise((r) => setTimeout(r, 400));
          const x0 = view.contentDOM.getBoundingClientRect().left;
          return Array.from({ length: n }, (_, i) => {
            const at = view.domAtPos(view.state.doc.line(first + i + 1).from);
            const el = (at.node.nodeType === 1 ? at.node : at.node.parentElement).closest('.cm-line');
            const box = el.getBoundingClientRect();
            const ind = Array.from(el.querySelectorAll('.cm-indent')).filter((s) => parseFloat(getComputedStyle(s, '::before').borderInlineEndWidth) > 0);
            const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let start = null;
            for (let t = walk.nextNode(); t && start === null; t = walk.nextNode()) {
              const k = t.data.search(/\S/);
              if (k < 0) continue;
              const g = document.createRange();
              g.setStart(t, k);
              g.setEnd(t, k + 1);
              start = g.getBoundingClientRect().left - x0;
            }
            return { h: box.height, top: box.top, bottom: box.bottom, x0, first: start, guides: ind.map((s) => s.getBoundingClientRect().left + parseFloat(getComputedStyle(s, '::before').marginInlineStart) - x0), active: ind.map((s) => s.classList.contains('cm-active-indent')) };
          });
        }, first, cursor, own.length);
        const png = await browser.takeScreenshot();
        const pixels = await browser.execute(async (b64, rows) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const c = document.createElement('canvas');
          [c.width, c.height] = [img.width, img.height];
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          const dpr = img.width / window.innerWidth;
          return rows.map((row) => row.guides.map((x) => {
            if ((row.first !== null && row.first < x + 8) || row.bottom * dpr > img.height) return null;
            const left = Math.round((row.x0 + x) * dpr) - 4;
            const cells = [];
            for (let y = Math.ceil(row.top * dpr); y < Math.floor(row.bottom * dpr); y++) {
              const d = g.getImageData(left, y, 9, 1).data;
              const lit = [];
              let max = 0;
              for (let i = 0; i < 9; i++) { const v = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); if (v > 20) { lit.push(left + i - Math.round(row.x0 * dpr)); max = Math.max(max, v); } }
              cells.push(`${lit.join(',')}@${max}`);
            }
            return cells;
          }));
        }, png, rows);
        return { rows, pixels };
      };
      // With the cursor at the top, and on an item with lines under it (whose guide Obsidian lights).
      for (const cursor of [0, 13]) {
        const a = await read(0, cursor);
        const b = await read(second, cursor);
        a.rows.forEach((row, i) => {
          const q = b.rows[i];
          expect([i, Math.abs(q.h - row.h) < 0.01, row.first === null ? q.first : Math.abs(q.first - row.first) < 0.01]).toEqual([i, true, row.first === null ? null : true]);
          expect([i, q.guides.length, q.guides.every((x, k) => Math.abs(x - row.guides[k]) < 0.01), q.active]).toEqual([i, row.guides.length, true, row.active]);
          // The same pixels down each guide (a line standing a fraction of a pixel lower may cover one row more).
          a.pixels[i].forEach((cells, k) => {
            const theirs = b.pixels[i][k];
            if (!cells || !theirs) return;
            const m = Math.min(cells.length, theirs.length);
            expect([i, k, theirs.slice(0, m), Math.abs(cells.length - theirs.length) <= 1]).toEqual([i, k, cells.slice(0, m), true]);
          });
        });
      }
      await shot('twins');
    } finally {
      await browser.executeObsidian(({ app }, was) => {
        require('electron').webFrame.setZoomFactor(1);
        app.vault.setConfig('baseFontSize', was || 16);
        if (typeof app.updateFontSize === 'function') app.updateFontSize();
      }, was);
    }
  });

  it('draws the words of a list written as text as live preview draws those of Obsidian\'s own list, where Markdown takes a line for code too: every word in its place, size and look, an element\'s marks shown only where the cursor touches it in an editor in focus', async function () {
    const body = (i, c, ii) => `1. [[Parliament]]\n\t${i} **Summary**\n\n\t${c} [[Cabinet]]\n\t\t${i} **Summary** and *more* ==hi== ~~no~~\n\n\t\t${c} [[PM|Prime]] leads [md](https://e.com)\n\t\t\t${i} **Summary** #tag\n\t\t\tThe *PM* heads [[Note]]\n\n\t\t\t${ii} ***Both*** \`code\` [^1]\n`;
    const seen = {};
    for (const [name, text] of [['own', body('1.', '2.', '2.')], ['ours', body('i.', '1.1.', 'ii.')]]) {
      await browser.executeObsidian(async ({ app }, name, text) => {
        const path = `Politics/Words ${name}.md`;
        const had = app.vault.getAbstractFileByPath(path);
        const file = had ? (await app.vault.modify(had, text), had) : await app.vault.create(path, text);
        await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      }, name, text);
      seen[name] = [];
      for (const [line, needle] of [[0, null], [6, 'Prime'], [6, 'md'], [7, 'Summary'], [8, 'Note'], [10, 'Both'], [10, 'code'], [4, 'hi']]) {
        for (const focus of [true, false]) {
          seen[name].push(await browser.executeObsidian(async ({ app }, line, needle, focus) => {
            const e = app.workspace.activeEditor.editor;
            e.focus();
            e.setCursor({ line, ch: needle ? e.getLine(line).indexOf(needle) + 1 : 0 });
            if (!focus) e.cm.contentDOM.blur();
            await new Promise((r) => setTimeout(r, 250));
            const view = e.cm;
            return [4, 6, 7, 8, 10].map((n) => {
              const at = view.domAtPos(view.state.doc.line(n + 1).from);
              const el = (at.node.nodeType === 1 ? at.node : at.node.parentElement).closest('.cm-line');
              const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
              const words = [];
              for (let t = walk.nextNode(); t; t = walk.nextNode()) {
                const re = /\S+/g;
                let m;
                while ((m = re.exec(t.data))) {
                  const r = document.createRange();
                  r.setStart(t, m.index);
                  r.setEnd(t, m.index + m[0].length);
                  const box = r.getBoundingClientRect();
                  const cs = getComputedStyle(t.parentElement);
                  let deco = '';
                  for (let x = t.parentElement; x && x !== el; x = x.parentElement) if (getComputedStyle(x).textDecorationLine !== 'none') deco += getComputedStyle(x).textDecorationLine;
                  words.push([m[0], box.left, box.width, cs.fontFamily, cs.fontWeight, cs.fontStyle, cs.color, deco, cs.backgroundColor, cs.opacity]);
                }
              }
              // From the first word after the marker, whose width differs by its numbering.
              const rest = words.slice(1);
              return rest.map((w) => [w[0], Math.round((w[1] - rest[0][1]) * 100) / 100, Math.round(w[2] * 100) / 100].concat(w.slice(3)).join('~')).concat([`height ${Math.round(el.getBoundingClientRect().height * 100) / 100}`]);
            });
          }, line, needle, focus));
        }
      }
    }
    seen.own.forEach((lines, i) => lines.forEach((words, k) => expect([i, k, seen.ours[i][k]]).toEqual([i, k, words])));
  });

  it('renders a list written as text in reading view as Obsidian renders its own of the same shape: every item, marker and word where and as its twin\'s, each item\'s label its marker; a list Markdown splits into blocks drawn whole, and kept current when a later block changes', async function () {
    const long = 'is the central body of the system made of the executive and the legislature';
    const twin = (m) => ['1. [[Parliament]]', `\t${m.i} **Summary**`, `\t*Parliament* ${long}`, '', `\t${m.ii} **Function**`, '', `\t${m.c1} [[Cabinet]]`, `\t\t${m.i} **Summary**`, '', `\t\t${m.c1b} [[PM]]`, `\t\t\t${m.i} **Summary**`, '\t\t\tThe *PM* heads it', '', `${m.a} First`, `\t${m.i} sub`, '', `\t${m.ii} sub two`, `${m.b} Second`, '', 'After.'].join('\n') + '\n';
    const read = (name, text) => browser.executeObsidian(async ({ app }, name, text) => {
      const path = `Politics/Read ${name}.md`;
      const had = app.vault.getAbstractFileByPath(path);
      const file = had ? (await app.vault.modify(had, text), had) : await app.vault.create(path, text);
      const leaf = app.workspace.getLeaf(false);
      if (!leaf.view.file || leaf.view.file.path !== path) await leaf.openFile(file, { state: { mode: 'preview' } });
      await new Promise((r) => setTimeout(r, 1200));
      const view = leaf.view.previewMode.containerEl;
      const sizer = view.querySelector('.markdown-preview-sizer');
      const x0 = sizer.getBoundingClientRect().left;
      const walk = document.createTreeWalker(sizer, NodeFilter.SHOW_TEXT);
      const words = [];
      let y0 = null;
      for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        if (t.parentElement.closest('.mod-header, .dr-note-head, .dr-note-place, .inline-title, .mod-footer, .embedded-backlinks')) continue;
        const re = /\S+/g;
        let m;
        while ((m = re.exec(t.data))) {
          const r = document.createRange();
          r.setStart(t, m.index);
          r.setEnd(t, m.index + m[0].length);
          const b = r.getBoundingClientRect();
          if (y0 === null) y0 = b.top;
          const cs = getComputedStyle(t.parentElement);
          words.push([m[0], Math.round((b.left - x0) * 100) / 100, Math.round((b.top - y0) * 100) / 100, Math.round(b.width * 100) / 100, cs.fontWeight, cs.fontStyle, cs.color].join('~'));
        }
      }
      const items = Array.from(sizer.querySelectorAll('li')).map((li) => [Math.round((li.getBoundingClientRect().left - x0) * 100) / 100, Math.round(li.getBoundingClientRect().height * 100) / 100, getComputedStyle(li, '::marker').color]);
      const markers = Array.from(sizer.querySelectorAll('li')).map((li) => li.dataset.marker || '');
      return { words, items, markers };
    }, name, text);
    const own = await read('own', twin({ i: '1.', ii: '2.', c1: '3.', c1b: '1.', a: '1.', b: '2.' }));
    const ours = await read('ours', twin({ i: 'i.', ii: 'ii.', c1: '1.1.', c1b: '1.1.', a: 'a.', b: 'b.' }));
    expect(ours.items).toEqual(own.items);
    expect(ours.words).toEqual(own.words);
    expect(ours.markers).toEqual(['', 'i.', 'ii.', '1.1.', 'i.', '1.1.', 'i.', 'a.', 'i.', 'ii.', 'b.']);
    await shot('own-lists-reading');
    // A later block of the split list changed alone (its text only): the list drawn whole again, with it.
    const changed = await read('ours', twin({ i: 'i.', ii: 'ii.', c1: '1.1.', c1b: '1.1.', a: 'a.', b: 'b.' }).replace('sub two', 'sub three'));
    expect(changed.words.filter((w) => w.startsWith('three~') || w.startsWith('two~')).map((w) => w.split('~')[0])).toEqual(['three']);
  });

  it('draws an outline\'s guides as Obsidian draws its own, in every look and mode: one for each level of a line\'s indent, each where its level\'s stand, none on an empty line', async function () {
    const found = [];
    // A non-breaking space pasted in an indent is reported, below: Obsidian draws the guide after it that much further on.
    const sound = Object.fromEntries(Object.entries(OLD_NOTES).filter(([name]) => name !== 'a non-breaking space'));
    for (const [name, text] of Object.entries({ ...GUIDE_NOTES, ...sound })) {
      for (const look of OLD_NOTES[name] ? [['theme', 'plugin']] : [['redux', 'plugin'], ['redux', 'window'], ['theme', 'plugin']]) {
        for (const mode of [{ mode: 'source', source: false }, { mode: 'source', source: true }]) for (const cursorAt of ['', 'ii. **', '\te']) {
          await browser.executeObsidian(async ({ app, plugins }, text, look, mode, name, cursorAt) => {
            Object.assign(plugins.designRedux.settings, { look: look[0], lookScope: look[1] });
            await plugins.designRedux.saveSettings();
            const path = `Politics/Audit ${name}.md`;
            let file = app.vault.getAbstractFileByPath(path);
            if (file) await app.vault.modify(file, text);
            else file = await app.vault.create(path, text);
            const leaf = app.workspace.getLeaf(false);
            await leaf.openFile(file, { state: mode });
            await leaf.setViewState({ type: 'markdown', state: { file: file.path, ...mode } });
            // The cursor where it is drawn differently: on an item, on words among code, or at the top.
            const at = cursorAt ? text.split('\n').findIndex((l) => l.includes(cursorAt)) : 0;
            app.workspace.activeEditor.editor.setCursor({ line: Math.max(0, at), ch: 0 });
            await new Promise((r) => setTimeout(r, 500));
          }, text, look, mode, name, cursorAt);
          const got = await browser.executeObsidian(auditGuides);
          const where = `${name}, look ${look.join('/')}, ${mode.source ? 'source' : 'live preview'}, cursor ${cursorAt || 'at the top'}`;
          got.violations.forEach((v) => found.push({ where, ...v }));
          if (got.violations.length) await shot(`guides-audit-${name}-${look.join('-')}-${mode.source ? 'source' : 'live'}`);
        }
      }
    }
    await browser.executeObsidian(async ({ plugins }) => {
      Object.assign(plugins.designRedux.settings, { look: 'redux', lookScope: 'plugin' });
      await plugins.designRedux.saveSettings();
    });
    // Typing, as the person types: Enter after a line of words, Tab twice, words; Enter after an item's last words. The guides are
    // audited after every key, in both modes.
    for (const mode of [{ mode: 'source', source: false }, { mode: 'source', source: true }]) {
      await browser.executeObsidian(async ({ app }, text, mode) => {
        const path = 'Politics/Audit typing.md';
        let file = app.vault.getAbstractFileByPath(path);
        if (file) await app.vault.modify(file, text);
        else file = await app.vault.create(path, text);
        const leaf = app.workspace.getLeaf(false);
        await leaf.setViewState({ type: 'markdown', state: { file: file.path, ...mode } });
        const e = app.workspace.activeEditor.editor;
        const n = e.getValue().split('\n').findIndex((l) => l.includes('are shared.'));
        e.setCursor({ line: n, ch: e.getLine(n).length });
        e.focus();
        await new Promise((r) => setTimeout(r, 400));
      }, GUIDE_NOTES.tabs, mode);
      const steps = [['Enter'], ['Tab'], ['Tab'], ['W', 'o', 'r', 'd'], ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'End', 'Enter']];
      for (const keys of steps) {
        await browser.keys(keys);
        await browser.pause(250);
        const got = await browser.executeObsidian(auditGuides);
        const where = `typing in ${mode.source ? 'source' : 'live preview'}, after ${keys.join(' ')}`;
        got.violations.forEach((v) => found.push({ where, ...v }));
      }
    }
    if (found.length) console.log(JSON.stringify(found, null, 1));
    expect(found).toEqual([]);
    // The note with a non-breaking space in an indent: that line reported, and no other.
    const pasted = await browser.executeObsidian(async ({ app }, text) => {
      const path = 'Politics/Audit pasted.md';
      let file = app.vault.getAbstractFileByPath(path);
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create(path, text);
      await app.workspace.getLeaf(false).setViewState({ type: 'markdown', state: { file: file.path, mode: 'source', source: false } });
      await new Promise((r) => setTimeout(r, 500));
    }, OLD_NOTES['a non-breaking space']).then(() => browser.executeObsidian(auditGuides));
    expect([...new Set(pasted.violations.map((v) => v.text))]).toEqual(['→\u00a0→*Concurrent powers* are shared.']);
  });

  it('checks a note\'s indent guides by command: nothing to mend on a sound one; a broken one listed, with a report that shows each line\'s indent', async function () {
    await browser.executeObsidian(async ({ app }, text) => {
      const path = 'Politics/Audit command.md';
      let file = app.vault.getAbstractFileByPath(path);
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create(path, text);
      await app.workspace.getLeaf(false).setViewState({ type: 'markdown', state: { file: file.path, mode: 'source', source: false } });
      await new Promise((r) => setTimeout(r, 500));
      app.commands.executeCommandById('design-redux:check-guides');
    }, GUIDE_NOTES.tabs);
    const sound = await readUntil(() => browser.execute(() => { const d = document.querySelector('dialog.dr-sheet'); return d ? d.textContent : ''; }), (t) => t.includes('INDENT GUIDES') || t.includes('Indent guides'));
    expect(sound).toContain('Nothing to mend');
    await browser.keys(['Escape']);
    // Broken on purpose: the guides hidden, as a theme or an old snippet might.
    const broken = await browser.executeObsidian(async ({ app, plugins }) => {
      const style = document.head.appendChild(document.createElement('style'));
      style.textContent = '.markdown-source-view.mod-cm6 .cm-indent::before { display: none }';
      await new Promise((r) => setTimeout(r, 200));
      const got = plugins.designRedux.features.find((f) => f.constructor.name === 'GuideCheck').check();
      const sheet = document.querySelector('dialog.dr-sheet');
      const rows = sheet ? sheet.querySelectorAll('.dr-row').length : 0;
      const report = [];
      const clip = navigator.clipboard.writeText;
      navigator.clipboard.writeText = async (t) => void report.push(t);
      sheet.querySelector('.dr-sheet-actions .dr-button').click();
      await new Promise((r) => setTimeout(r, 200));
      navigator.clipboard.writeText = clip;
      style.remove();
      return { problems: got.violations.length, rows, report: report[0] || '' };
    });
    expect(broken.problems).toBeGreaterThan(5);
    expect(broken.rows).toBeGreaterThan(5);
    expect(broken.report).toMatch(/Line \d+: \d guides? for the \d levels? of its indent\n  →/);
    expect(broken.report).toContain('Indentation guides: on');
  });

  it('leaves a blank line of a list written as text to Obsidian: an empty line a gap in the guides, a blank line that keeps its indent their guides, the caret and typing Obsidian\'s', async function () {
    // As the person writes it: blank lines between an item's parts, some empty, some only the indent.
    const text = '2. [[Division]]\n\ti. **Summary**\n\tWords.\n\n\t2.1. [[Concurrent]]\n\t\ti. **Summary**\n\t\tMore words.\n\t\t\n\t\tii. **Internal**\n\t\t\n\t\tiii. **Upstream**\n\nAfter.\n';
    await browser.executeObsidian(async ({ app }, text) => {
      const file = await app.vault.create(`Politics/Guides ${Date.now()}.md`, text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      app.workspace.activeEditor.editor.setCursor({ line: 12, ch: 0 });
    }, text);
    const seen = await readUntil(() => browser.execute(() => {
      const lines = Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-content > .cm-line'));
      const xs = (line) => Array.from(line.querySelectorAll('.cm-indent')).filter((s) => parseFloat(getComputedStyle(s, '::before').borderInlineEndWidth) > 0).map((s) => Math.round(s.getBoundingClientRect().left));
      const blank = lines.filter((l) => !l.textContent.trim());
      return {
        lines: lines.length,
        items: lines.filter((l) => l.textContent.trim()).map(xs),
        blank: blank.map(xs),
        // A blank line keeps a line's height: it is the gap the person wrote.
        heights: blank.map((l) => Math.round(l.getBoundingClientRect().height)),
        line: Math.round(lines.find((l) => l.textContent.includes('Words')).getBoundingClientRect().height),
      };
    }), (v) => v.lines >= 13);
    // The item lines keep their guides; a blank line of tabs under 2.1. has its two (2. and 2.1.), an empty one none: a gap.
    expect(seen.items.some((g) => g.length)).toBe(true);
    expect(seen.blank.map((g) => g.length)).toEqual([0, 2, 2, 0, 0]);
    seen.heights.forEach((h) => expect([h, h >= seen.line * 0.8]).toEqual([h, true]));
    await shot('guides-blank-gaps');
    // A gap made with Enter after a line of words: a blank line, the caret on it where the words typed there will stand, not at the margin.
    await browser.executeObsidian(({ app }) => {
      const e = app.workspace.activeEditor.editor;
      const at = e.getValue().split('\n').findIndex((l) => l.includes('More words.'));
      e.setCursor({ line: at, ch: e.getLine(at).length });
      e.focus();
    });
    await browser.keys(['Enter']);
    const gap = await readUntil(() => browser.executeObsidian(({ app }) => {
      // Where CodeMirror draws the caret (a collapsed DOM range beside a widget has no box to measure).
      const view = app.workspace.activeEditor.editor.cm;
      const head = view.state.selection.main.head;
      const caret = view.coordsAtPos(head).left;
      const words = Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line')).find((l) => l.textContent.includes('More words.'));
      const range = document.createRange();
      const text = Array.from(words.querySelectorAll('*')).concat(words).flatMap((n) => Array.from(n.childNodes)).find((n) => n.nodeType === 3 && n.data.includes('More'));
      range.setStart(text, text.data.indexOf('More'));
      range.setEnd(text, text.data.indexOf('More') + 1);
      return Math.round(caret - range.getBoundingClientRect().left);
    }), (d) => Math.abs(d) <= 24, 3000);
    // After the spaces, which stay text: by the words, within one indent of them, not at the margin.
    expect([gap, Math.abs(gap) <= 24]).toEqual([gap, true]);
    // A click on a blank line, then typing: the indent is kept, the words go after it.
    await browser.keys(['Escape']);
    const target = await browser.executeObsidian(({ app }) => {
      const e = app.workspace.activeEditor.editor;
      const n = e.getValue().split('\n').findIndex((l, i, all) => !l.trim() && l.length && all[i + 1] && all[i + 1].includes('Internal'));
      const view = e.cm;
      const line = view.state.doc.line(n + 1);
      const box = view.coordsAtPos(line.to);
      return { n, x: Math.round(box.left + 40), y: Math.round((box.top + box.bottom) / 2) };
    });
    await browser.performActions([{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: target.x, y: target.y, origin: 'viewport' }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }]);
    await browser.keys(['W', 'o', 'r', 'd']);
    const typed = await readUntil(() => browser.executeObsidian(({ app }, n) => app.workspace.activeEditor.editor.getLine(n), target.n), (l) => l.includes('Word'), 3000);
    expect(typed).toBe('\t\tWord');
  });

  it('numbers Obsidian\'s own lists as the note\'s numbering says: Obsidian keeps the list (Enter, its numbers, folding, collapsing) and the labels follow it, in live preview and reading view', async function () {
    // A note of its own each try, so a second try starts where the first did.
    const path = await browser.executeObsidian(async ({ app }) => {
      const path = `Politics/Numbered ${Date.now()}.md`;
      const file = await app.vault.create(path, '---\nnumbering: 1.1\n---\n1. Intro\n\t1. Background\n\t2. Scope\n\t\t1. Detail\n2. Method\n');
      await new Promise((r) => setTimeout(r, 300));
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: 'source', source: false } });
      const editor = app.workspace.activeEditor.editor;
      editor.focus();
      editor.setCursor({ line: 7, ch: editor.getLine(7).length });
      return path;
    });
    const labels = () => browser.execute(() => Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line .dr-number')).map((n) => n.textContent.trim()));
    expect(await readUntil(labels, (v) => v.length === 3)).toEqual(['1.1.', '1.2.', '1.2.1.']);
    // Obsidian's own Enter: it puts the item in and numbers the rest again; the labels follow.
    await browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.setCursor({ line: 4, ch: 14 }));
    await browser.keys(['Enter']);
    await browser.keys('New');
    const value = () => browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.getValue());
    expect(await readUntil(value, (t) => t.includes('New'))).toBe('---\nnumbering: 1.1\n---\n1. Intro\n\t1. Background\n\t2. New\n\t3. Scope\n\t\t1. Detail\n2. Method\n');
    await browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.setCursor({ line: 8, ch: 9 }));
    expect(await readUntil(labels, (v) => v.length === 4)).toEqual(['1.1.', '1.2.', '1.3.', '1.3.1.']);
    const drawn = await browser.execute(() => {
      const lines = Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-line'));
      const own = lines.find((l) => l.textContent.startsWith('1. Intro'));
      const ours = lines.find((l) => l.querySelector('.dr-number'));
      const label = ours.querySelector('.dr-number');
      const mark = own.querySelector('.cm-formatting-list-ol');
      // The words start where the line's hang says: the label is as wide as it was measured.
      const words = label.getBoundingClientRect().right;
      return {
        colour: [getComputedStyle(mark).color, getComputedStyle(label).color],
        inset: [getComputedStyle(mark).paddingLeft, getComputedStyle(label).paddingLeft],
        alone: !label.parentElement.matches('.cm-formatting-list-ol') && ours.querySelectorAll('.cm-formatting-list-ol').length === 1,
        fold: !!own.querySelector('.cm-fold-indicator'),
        fits: Math.abs(words - (ours.getBoundingClientRect().left + parseFloat(getComputedStyle(ours).paddingLeft))) < 2,
      };
    });
    expect(drawn.colour[1]).toBe(drawn.colour[0]);
    expect(drawn.inset[1]).toBe(drawn.inset[0]);
    expect(drawn.alone).toBe(true);
    expect(drawn.fold).toBe(true);
    expect(drawn.fits).toBe(true);
    // The cursor in a number: it shows as typed there, as live preview shows other marks.
    await browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.setCursor({ line: 4, ch: 2 }));
    expect(await readUntil(labels, (v) => v.length === 3)).toEqual(['1.2.', '1.3.', '1.3.1.']);
    await shot('numbered-editor');
    await browser.executeObsidian(async ({ app }, path) => {
      await app.workspace.getMostRecentLeaf().setViewState({ type: 'markdown', state: { file: path, mode: 'preview' } });
    }, path);
    const read = await readUntil(
      () => browser.execute(() => {
        const view = document.querySelector('.workspace-leaf.mod-active .markdown-preview-view');
        const items = Array.from(view.querySelectorAll('li'));
        return {
          labels: items.map((li) => li.dataset.drNumber),
          marker: items[1] ? getComputedStyle(items[1], '::marker').content : '',
          collapse: !!view.querySelector('li > .list-collapse-indicator'),
        };
      }),
      (v) => v.labels.length === 6
    );
    expect(read.labels).toEqual(['1.', '1.1.', '1.2.', '1.3.', '1.3.1.', '2.']);
    expect(read.marker).toContain('1.1.');
    expect(read.collapse).toBe(true);
    await shot('numbered-reading');
  });

  it('keeps a folded section the footnotes leave alone folded when they are put in order', async function () {
    // Obsidian unfolds a section whose text changes; the footnotes change only One's and Three's, so Two stays folded.
    const before = '# One\nBody[^2] then[^1].\n\n# Two\nMore text.\n\n# Three\n\n[^1]: a\n[^2]: b\n';
    await browser.executeObsidian(async ({ app }, text) => {
      const path = 'Politics/Folded.md';
      const was = app.vault.getAbstractFileByPath(path);
      // Out of order every time, a second try too.
      const file = was ? (await app.vault.modify(was, text), was) : await app.vault.create(path, text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
    }, before);
    const folded = () => browser.execute(() => Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-editor .cm-line:has(.cm-foldPlaceholder)')).map((l) => l.textContent.replace(/…$/, '').trim()));
    // A note just made is drawn a moment later: fold it once its headings are there.
    await readUntil(() => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active .cm-editor .HyperMD-header').length), (n) => n === 3);
    const all = await readUntil(async () => { await browser.executeObsidian(({ app }) => app.commands.executeCommandById('editor:fold-all')); return folded(); }, (v) => v.length === 3);
    expect(all.length).toBe(3);
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:tidy-footnotes'));
    const text = await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeEditor.editor.getValue()), (t) => t.startsWith('# One\nBody[^1]'));
    expect(text).toBe('# One\nBody[^1] then[^2].\n\n# Two\nMore text.\n\n# Three\n\n[^1]: b\n[^2]: a\n');
    await browser.pause(300);
    expect(await folded()).toEqual(['Two']);
  });

  it('offers the values used for a property under its field in the head, and writes the one taken with Enter', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const make = async (path, text) => app.vault.getAbstractFileByPath(path) || app.vault.create(path, text);
      await make('Politics/Phase one.md', '---\nphase: drafted\n---\n');
      await make('Politics/Phase two.md', '---\nphase: done\n---\n');
      const file = await make('Politics/Phase three.md', '---\nphase: new\n---\nText.\n');
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
    });
    const value = await $('.workspace-leaf.mod-active .dr-note-head .dr-prop[data-key="phase"]');
    await value.waitForExist({ timeout: 8000 });
    await value.click();
    await browser.keys(['Backspace', 'd']);
    const offered = await readUntil(
      () => browser.execute(() => Array.from(document.querySelectorAll('.suggestion-container .suggestion-item')).map((e) => e.textContent)),
      (v) => v.length > 0
    );
    expect(offered).toEqual(['done', 'drafted']);
    const look = await browser.execute(() => {
      const box = getComputedStyle(document.querySelector('.suggestion-container'));
      return { shadow: box.boxShadow, radius: box.borderRadius, font: getComputedStyle(document.querySelector('.suggestion-item')).fontFamily };
    });
    await shot('ledger-suggested-values');
    expect(look.shadow).toBe('none');
    expect(look.radius).toBe('0px');
    await browser.keys(['ArrowDown', 'Enter']);
    const written = await readUntil(
      () => browser.executeObsidian(({ app }) => (app.metadataCache.getFileCache(app.vault.getAbstractFileByPath('Politics/Phase three.md')).frontmatter || {}).phase),
      (v) => v === 'drafted'
    );
    expect(written).toBe('drafted');
    expect(await browser.execute(() => document.querySelectorAll('.suggestion-container').length)).toBe(0);
  });

  it('edits a date in the browser\'s own date field, in the plugin\'s face and with no glyph, and turns a yes or no where it stands', async function () {
    const kind = await browser.executeObsidian(async ({ app }) => {
      const text = '---\ndue: 2026-01-05\ndone: false\n---\nText.\n';
      let file = app.vault.getAbstractFileByPath('Politics/Dated.md');
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create('Politics/Dated.md', text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
      await new Promise((r) => setTimeout(r, 300));
      return typeof (app.metadataCache.getFileCache(file).frontmatter || {}).due;
    });
    expect(kind).toBe('string');
    const due = await $('.workspace-leaf.mod-active .dr-note-head .dr-prop[data-key="due"]');
    await due.waitForExist({ timeout: 8000 });
    await due.click();
    const field = await browser.execute(() => {
      const input = document.querySelector('.workspace-leaf.mod-active .dr-note-head .dr-prop[data-key="due"] input');
      if (!input) return null;
      // The rules that take the field's glyphs away are there (one pseudo-element the browser didn't know would drop a whole rule).
      const rules = Array.from(document.styleSheets).flatMap((sheet) => { try { return Array.from(sheet.cssRules); } catch (e) { return []; } }).map((r) => r.selectorText || '');
      const glyph = rules.some((t) => t.includes('dr-input::-webkit-calendar-picker-indicator')) && rules.some((t) => t.includes('dr-input::-webkit-datetime-edit'));
      const seen = { type: input.type, value: input.value, glyph: glyph ? 'none' : 'kept', font: getComputedStyle(input).fontFamily, face: getComputedStyle(document.querySelector('.workspace-leaf.mod-active .dr-note-props')).fontFamily };
      input.value = '2026-03-02';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return seen;
    });
    await browser.keys(['Escape']);
    expect(field && [field.type, field.value, field.glyph]).toEqual(['date', '2026-01-05', 'none']);
    expect(field.font).toBe(field.face);
    const read = () => browser.executeObsidian(({ app }) => app.metadataCache.getFileCache(app.vault.getAbstractFileByPath('Politics/Dated.md')).frontmatter || {});
    expect((await readUntil(read, (fm) => fm.due === '2026-03-02')).due).toBe('2026-03-02');
    const done = await $('.workspace-leaf.mod-active .dr-note-head .dr-prop[data-key="done"]');
    await done.waitForExist({ timeout: 8000 });
    await done.click();
    expect((await readUntil(read, (fm) => fm.done === true)).done).toBe(true);
    expect(await browser.execute(() => !!document.querySelector('.workspace-leaf.mod-active .dr-note-head .dr-prop[data-key="done"] input'))).toBe(false);
  });

  it('draws the HTML a note holds in reading view: a heading group\'s line grey, a disclosure with no triangle (with the look on Obsidian\'s own regions), a progress bar the keys set and write into the text', async function () {
    const seen = await browser.executeObsidian(async ({ app, plugins }) => {
      // The note's own text takes the look only where it reaches Obsidian's regions.
      plugins.designRedux.settings.lookScope = 'window';
      await plugins.designRedux.saveSettings();
      const text = '# HTML\n\n<hgroup>\n<h2>Logic</h2>\n<p>A first course</p>\n</hgroup>\n\n<details>\n<summary>Proof</summary>\n\nBy induction.\n\n</details>\n\nDone: <progress value="2" max="5"></progress>\n';
      let file = app.vault.getAbstractFileByPath('Politics/Html.md');
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create('Politics/Html.md', text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'preview' } });
      await new Promise((r) => setTimeout(r, 800));
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const bar = root && root.querySelector('progress');
      const sub = root && root.querySelector('hgroup > p');
      const summary = root && root.querySelector('details > summary');
      return {
        bar: bar ? [bar.getAttribute('role'), bar.value, bar.max, getComputedStyle(bar).borderTopLeftRadius] : null,
        grey: sub ? getComputedStyle(sub).color !== getComputedStyle(root.querySelector('hgroup > h2')).color : null,
        marker: summary ? getComputedStyle(summary).listStyleType : null,
      };
    });
    expect(seen.bar).toEqual(['slider', 2, 5, '0px']);
    expect(seen.grey).toBe(true);
    expect(seen.marker).toBe('none');
    await shot('note-html-reading');
    await browser.execute(() => document.querySelector('.workspace-leaf.mod-active .markdown-reading-view progress').focus());
    await browser.keys(['ArrowRight', 'ArrowRight']);
    const written = await readUntil(
      () => browser.executeObsidian(({ app }) => app.vault.read(app.vault.getAbstractFileByPath('Politics/Html.md'))),
      (t) => t.includes('value="4"')
    );
    expect(written).toContain('<progress value="4" max="5"></progress>');
    const refocused = await readUntil(() => browser.execute(() => document.activeElement && document.activeElement.tagName), (t) => t === 'PROGRESS', 3000).catch(() => null);
    expect(refocused).toBe('PROGRESS');
    await browser.executeObsidian(async ({ plugins }) => {
      plugins.designRedux.settings.lookScope = 'plugin';
      await plugins.designRedux.saveSettings();
    });
  });

  it('draws HTML that holds Markdown whole, as on GitHub, in reading view: the Markdown inside the element, folded under its summary or set in columns, and drawn again when what is inside changes', async function () {
    const text = 'Top.\n\n<details>\n<summary>Proof</summary>\n\nBy **induction**.\n\n- one\n- two\n\n<div style="columns: 2">\n\nInner [[Home]]\n\n</div>\n\n</details>\n\nAfter.\n';
    const look = () => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const details = root && root.querySelector('details');
      const cols = details && details.querySelector('div[style]');
      return {
        inside: details ? Array.from(details.children).map((c) => c.tagName + (c.querySelector('strong') ? ' ' + c.querySelector('strong').textContent : '')) : null,
        columns: cols ? getComputedStyle(cols).columnCount : null,
        link: !!(cols && cols.querySelector('a.internal-link')),
        outside: root ? Array.from(root.querySelectorAll('.markdown-preview-section p')).filter((p) => !p.closest('details')).map((p) => p.textContent) : null,
      };
    });
    await browser.executeObsidian(async ({ app }, text) => {
      let file = app.vault.getAbstractFileByPath('Politics/Holds.md');
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create('Politics/Holds.md', text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'preview' } });
    }, text);
    const seen = await readUntil(look, (s) => s.inside && s.inside.length === 4);
    expect(seen).toEqual({ inside: ['SUMMARY', 'P induction', 'UL', 'DIV'], columns: '2', link: true, outside: ['Top.', 'After.'] });
    await browser.execute(() => { document.querySelector('.workspace-leaf.mod-active .markdown-reading-view details').open = true; });
    await shot('note-html-holds-reading');
    // Only the block inside is drawn again by Obsidian: the element above it is drawn again from the new text.
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath('Politics/Holds.md');
      await app.vault.modify(file, (await app.vault.read(file)).replace('**induction**', '**cases**'));
    });
    const again = await readUntil(look, (s) => s.inside && s.inside[1] === 'P cases');
    expect(again.inside).toEqual(['SUMMARY', 'P cases', 'UL', 'DIV']);
    expect(again.outside).toEqual(['Top.', 'After.']);
  });

  it('draws the boxes Add HTML… writes in reading view: text in a box, two parts side by side, a quote and who said it, the Markdown inside each', async function () {
    const text = 'Top.\n\n<div style="border: 1px solid; padding: 1em">\n\nIn a **box**\n\n</div>\n\n<div style="display: flex; gap: 2em">\n\n<div style="flex: 1">\n\n**Left**\n\n</div>\n\n<div style="flex: 1">\n\nRight\n\n</div>\n\n</div>\n\n<blockquote>\n\nA **quote**\n\n<cite>Someone</cite>\n\n</blockquote>\n';
    const look = () => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const divs = root ? Array.from(root.querySelectorAll('div[style]')) : [];
      const box = divs.find((d) => d.style.border);
      const row = divs.find((d) => d.style.display === 'flex');
      const quote = root && root.querySelector('blockquote');
      return {
        box: box ? [getComputedStyle(box).borderTopWidth, getComputedStyle(box).borderTopStyle, box.querySelector('strong') && box.querySelector('strong').textContent] : null,
        row: row ? [getComputedStyle(row).display, Array.from(row.children).map((c) => c.textContent.trim())] : null,
        sideBySide: row && row.children.length === 2 ? row.children[0].getBoundingClientRect().top === row.children[1].getBoundingClientRect().top : null,
        quote: quote ? [quote.querySelector('strong') && quote.querySelector('strong').textContent, quote.querySelector('cite') && quote.querySelector('cite').textContent] : null,
      };
    });
    await browser.executeObsidian(async ({ app }, text) => {
      let file = app.vault.getAbstractFileByPath('Politics/Boxes.md');
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create('Politics/Boxes.md', text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'preview' } });
    }, text);
    const seen = await readUntil(look, (s) => s.box && s.row && s.quote);
    expect(seen).toEqual({ box: ['1px', 'solid', 'box'], row: ['flex', ['Left', 'Right']], sideBySide: true, quote: ['quote', 'Someone'] });
    await shot('note-html-boxes-reading');
  });

  it('keeps the rest of what Add HTML… writes in reading view: a box with a title, parts in a grid, an image beside the text, a page, a page break, colour behind words, how words are said, a gauge', async function () {
    const text = '<mark style="background: rgb(255 200 0 / 40%)">Lit</mark> <ruby>Words<rt>Said</rt></ruby> <meter value="0.6"></meter>\n\n<fieldset>\n<legend>Title</legend>\n\nIn **it**\n\n</fieldset>\n\n<div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 1em">\n\n<div>\n\nOne\n\n</div>\n\n<div>\n\nTwo\n\n</div>\n\n<div>\n\nThree\n\n</div>\n\n</div>\n\n<div style="float: right; width: 40%; margin: 0 1em 1em">\n\nBeside\n\n</div>\n\nText after.\n\n<div style="break-after: page"></div>\n\n<iframe src="about:blank" style="width: 100%; height: 400px; border: 0"></iframe>\n';
    const look = () => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      if (!root) return {};
      const cs = (el) => (el ? getComputedStyle(el) : {});
      const divs = Array.from(root.querySelectorAll('div[style]'));
      const grid = divs.find((d) => d.style.display === 'grid');
      const float = divs.find((d) => d.style.float);
      const after = Array.from(root.querySelectorAll('p')).find((p) => p.textContent === 'Text after.');
      return {
        fieldset: [root.querySelector('fieldset legend') && root.querySelector('fieldset legend').textContent, !!root.querySelector('fieldset strong')],
        grid: grid ? [cs(grid).gridTemplateColumns.split(' ').length, grid.children.length] : null,
        float: float && after ? [cs(float).float, after.getBoundingClientRect().top < float.getBoundingClientRect().bottom] : null,
        iframe: !!root.querySelector('iframe'),
        pageBreak: divs.some((d) => d.style.breakAfter === 'page'),
        mark: cs(root.querySelector('mark')).backgroundColor || null,
        ruby: root.querySelector('ruby rt') ? root.querySelector('ruby rt').textContent : null,
        meter: root.querySelector('meter') ? root.querySelector('meter').value : null,
      };
    });
    await browser.executeObsidian(async ({ app }, text) => {
      let file = app.vault.getAbstractFileByPath('Politics/More html.md');
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create('Politics/More html.md', text);
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'preview' } });
    }, text);
    const seen = await readUntil(look, (s) => s.grid && s.float && s.meter !== null && s.pageBreak && s.iframe);
    expect(seen).toEqual({ fieldset: ['Title', true], grid: [3, 3], float: ['right', true], iframe: true, pageBreak: true, mark: 'rgba(255, 200, 0, 0.4)', ruby: 'Said', meter: 0.6 });
    await shot('note-html-more-reading');
  });

  it('draws HTML that holds Markdown whole in live preview, one block over Obsidian\'s own: its summary folds, and pressed elsewhere it shows its source, as long as the cursor is in it in the editor in focus', async function () {
    const blocks = () => browser.execute(() => {
      const content = document.querySelector('.workspace-leaf.mod-active .markdown-source-view .cm-content');
      const ours = content ? Array.from(content.querySelectorAll(':scope > .dr-html-block')) : [];
      const details = ours[0] && ours[0].querySelector('details');
      return {
        ours: ours.length,
        embeds: content ? content.querySelectorAll(':scope > .cm-html-embed').length : null,
        inside: details ? Array.from(details.children).map((c) => c.tagName) : null,
        open: details ? details.open : null,
        source: content ? Array.from(content.querySelectorAll(':scope > .cm-line')).some((l) => l.textContent.includes('<summary>')) : null,
      };
    });
    await browser.executeObsidian(async ({ app }) => {
      // A fold opened before (for the reading view's shot) stays open, written in the note: closed again here.
      const file = app.vault.getAbstractFileByPath('Politics/Holds.md');
      await app.vault.modify(file, (await app.vault.read(file)).replace('<details open>', '<details>'));
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: 'source', source: false } });
      const editor = leaf.view.editor;
      editor.focus();
      editor.setCursor({ line: editor.lastLine(), ch: 0 });
    });
    const drawn = await readUntil(blocks, (b) => b.inside && b.inside.length === 4);
    expect(drawn).toEqual({ ours: 1, embeds: 1, inside: ['SUMMARY', 'P', 'UL', 'DIV'], open: false, source: false });
    await $('.workspace-leaf.mod-active .dr-html-block summary').click();
    const opened = await readUntil(blocks, (b) => b.open === true);
    expect([opened.ours, opened.open, opened.source]).toEqual([1, true, false]);
    // Opened, it stays so: written into the note.
    expect(await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue()), (t) => t.includes('<details open>'))).toContain('<details open>');
    await shot('note-html-holds-live');
    await $('.workspace-leaf.mod-active .dr-html-block details > p').click();
    expect((await readUntil(blocks, (b) => b.source === true)).ours).toBe(0);
    // The cursor left in it, the editor out of focus: drawn again.
    await browser.execute(() => document.activeElement && document.activeElement.blur());
    expect((await readUntil(blocks, (b) => b.ours === 1)).source).toBe(false);
  });

  it('offers Add HTML… in the command palette and the text\'s menu: what HTML can add, named in plain words with the markup each writes; the one chosen written in, what to change left selected', async function () {
    const offered = await browser.executeObsidian(async ({ app, obsidian }) => {
      let file = app.vault.getAbstractFileByPath('Politics/Add html.md');
      if (file) await app.vault.modify(file, 'Intro\n\nA line in columns\n');
      else file = await app.vault.create('Politics/Add html.md', 'Intro\n\nA line in columns\n');
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: 'source', source: false } });
      const editor = leaf.view.editor;
      editor.focus();
      editor.setCursor({ line: 2, ch: 4 });
      const menu = new obsidian.Menu();
      app.workspace.trigger('editor-menu', menu, editor, leaf.view);
      // Under the one HTML entry, which opens what applies there.
      const html = (menu.items || []).find((i) => i.titleEl && i.titleEl.textContent === 'HTML');
      const inMenu = !!html && ((html.submenu && html.submenu.items) || []).some((i) => i.titleEl && i.titleEl.textContent === 'Add HTML…');
      menu.hide && menu.hide();
      app.commands.executeCommandById('design-redux:add-html');
      await new Promise((r) => setTimeout(r, 300));
      const first = document.querySelector('.prompt .suggestion-item');
      const grey = first && getComputedStyle(first.querySelector('.suggestion-note')).color !== getComputedStyle(first.querySelector('.suggestion-title')).color;
      return { inMenu, grey, first: first ? [first.querySelector('.suggestion-title').textContent, first.querySelector('.suggestion-note').textContent] : null };
    });
    expect(offered).toEqual({ inMenu: true, grey: true, first: ['Text that folds under a summary', '<details> <summary>Summary</summary> Text that folds </details>'] });
    await shot('note-html-add');
    await $('.prompt-input').setValue('columns');
    await browser.keys(['Enter']);
    const written = await readUntil(
      () => browser.executeObsidian(({ app }) => ({ text: app.workspace.activeEditor.editor.getValue(), selected: app.workspace.activeEditor.editor.getSelection() })),
      (w) => w.text.includes('columns: 2')
    );
    expect(written).toEqual({ text: 'Intro\n\n<div style="columns: 2">\n\nA line in columns\n\n</div>\n', selected: '2' });
  });

  it('opens what a link in a property\'s value links to when it is pressed', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const make = async (path, text) => app.vault.getAbstractFileByPath(path) || app.vault.create(path, text);
      await make('Politics/Linked.md', 'Linked to.');
      const file = await make('Politics/Linking.md', '---\nrelated: "[[Linked]]"\n---\nText.\n');
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
    });
    const link = await $('.workspace-leaf.mod-active .dr-note-head .dr-prop[data-key="related"] .dr-link');
    await link.waitForExist({ timeout: 8000 });
    expect(await link.getText()).toBe('Linked');
    await link.click();
    const open = await readUntil(() => browser.executeObsidian(({ app }) => (app.workspace.getActiveFile() || {}).path), (p) => p === 'Politics/Linked.md');
    expect(open).toBe('Politics/Linked.md');
  });

  it('shows a folder\'s form as empty rows in a note\'s ledger, a value wrong for Obsidian\'s type of it red with why, and on a row a menu of what can be done to the property, in sections, each entry with an icon, its type checked', async function () {
    const at = await browser.executeObsidian(async ({ app }) => {
      const dir = `Shelf ${Date.now()}`;
      await app.vault.createFolder(dir);
      await app.vault.create(`${dir}/One.md`, '---\ncode: S-01\nyear: 1879\n---\n');
      await app.vault.create(`${dir}/Two.md`, '---\ncode: S-02\nyear: soon\n---\n');
      await app.vault.create(`${dir}/Three.md`, 'Empty yet.\n');
      app.metadataTypeManager.setType('year', 'number');
      await new Promise((r) => setTimeout(r, 500));
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(`${dir}/Three.md`), { state: { mode: 'source', source: false } });
      return dir;
    });
    const rows = () => browser.execute(() => Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-sizer .dr-note-head .dr-prop')).map((r) => [r.dataset.key, r.querySelector('.dr-prop-value').textContent, r.dataset.form || '', (r.querySelector('.dr-prop-why') || {}).textContent || '']));
    expect(await readUntil(rows, (r) => r.length === 2)).toEqual([['code', '—', 'true', ''], ['year', '—', 'true', '']]);
    await browser.executeObsidian(async ({ app }, dir) => {
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(`${dir}/Two.md`), { state: { mode: 'source', source: false } });
    }, at);
    expect(await readUntil(rows, (r) => r.length === 2 && r[0][1] === 'S-02')).toEqual([['code', 'S-02', '', ''], ['year', 'soon', '', 'not a number']]);
    // The row's menu, read as it is shown (Obsidian may draw menus natively, out of the page).
    const menu = await browser.executeObsidian(({ obsidian }) => {
      const row = document.querySelector('.workspace-leaf.mod-active .cm-sizer .dr-prop[data-key="year"]');
      const proto = obsidian.Menu.prototype;
      const was = proto.showAtMouseEvent;
      let shown = null;
      proto.showAtMouseEvent = function () { shown = this; return this; };
      try {
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      } finally {
        proto.showAtMouseEvent = was;
      }
      const entries = (m) => m.items.filter((i) => i.titleEl).map((i) => ({ title: i.titleEl.textContent, section: i.section, icon: !!(i.iconEl && i.iconEl.querySelector('svg')), checked: !!i.checked }));
      const type = shown.items.find((i) => i.titleEl && i.titleEl.textContent === 'Type');
      return { entries: entries(shown), order: Array.isArray(shown.sections) ? shown.sections : null, types: type && type.submenu ? entries(type.submenu) : null };
    });
    // Drawn section by section, in the order the menu was given: what changes it, the notes it leads to, what takes it away.
    const of = (section) => menu.entries.filter((e) => e.section === section).map((e) => e.title);
    expect(menu.order).toEqual(['action', 'view', 'danger']);
    expect([of('action'), of('view'), of('danger')]).toEqual([['Rename…', 'Add a property', 'Rename everywhere…', 'Rename this value everywhere…', 'Type', 'Give this value to the folder…'], ['Notes with this value', 'Notes here without it'], ['Remove', 'Remove everywhere…']]);
    expect(menu.entries.filter((e) => !e.icon).map((e) => e.title)).toEqual([]);
    expect(menu.types.map((t) => t.title)).toEqual(['Text', 'List', 'Number', 'Checkbox', 'Date', 'Date & time']);
    expect(menu.types.filter((t) => t.checked).map((t) => t.title)).toEqual(['Number']);
    await browser.executeObsidian(({ app }) => app.metadataTypeManager.setType('year', 'text'));
  });

  it('adds a property where the properties stand: a row at the ledger\'s foot, typed with the keys, its name offered, Enter to the value and Enter writes it', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const make = async (path, text) => app.vault.getAbstractFileByPath(path) || app.vault.create(path, text);
      await make('Politics/Course one.md', '---\ncourse: IR\n---\n');
      const file = await make('Politics/Course two.md', '---\nstatus: draft\n---\nText.\n');
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
    });
    await (await $('.workspace-leaf.mod-active .dr-note-head .dr-prop[data-key="status"]')).waitForExist({ timeout: 8000 });
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:add-property'));
    const row = await $('.workspace-leaf.mod-active .dr-note-head .dr-prop-new');
    await row.waitForExist({ timeout: 4000 });
    const at = await browser.execute(() => {
      const r = document.querySelector('.workspace-leaf.mod-active .dr-prop-new');
      return { foot: r.previousElementSibling && r.previousElementSibling.dataset.key, focused: document.activeElement === r.querySelector('input') };
    });
    expect(at).toEqual({ foot: 'status', focused: true });
    await browser.keys(['c', 'o', 'u']);
    const offered = await readUntil(
      () => browser.execute(() => Array.from(document.querySelectorAll('.suggestion-container .suggestion-item')).map((e) => e.textContent)),
      (v) => v.length > 0
    );
    expect(offered[0]).toBe('course');
    await shot('ledger-adding');
    await browser.keys(['ArrowDown', 'Enter']);
    await browser.keys(['I', 'R', 'Enter']);
    const written = await readUntil(
      () => browser.executeObsidian(({ app }) => (app.metadataCache.getFileCache(app.vault.getAbstractFileByPath('Politics/Course two.md')).frontmatter || {}).course),
      (v) => v === 'IR'
    );
    expect(written).toBe('IR');
    expect(await browser.execute(() => document.querySelectorAll('.dr-prop-new').length)).toBe(0);
  });

  it('opens the ledger\'s row for Obsidian\'s own ways to add a property, its block hidden: "---" typed at a note\'s top and its Add file property; a list\'s value written as a list, the keys back in the text after', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath('Politics/Fresh start.md') || (await app.vault.create('Politics/Fresh start.md', ''));
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' }, active: true });
    });
    await (await $('.workspace-leaf.mod-active .cm-content')).waitForExist({ timeout: 8000 });
    await browser.executeObsidian(({ app }) => {
      const editor = app.workspace.activeLeaf.view.editor;
      editor.focus();
      editor.setCursor({ line: 0, ch: 0 });
    });
    await browser.keys(['-', '-', '-']);
    const row = await $('.workspace-leaf.mod-active .dr-note-head .dr-prop-new');
    await row.waitForExist({ timeout: 4000 });
    const focused = () => browser.execute(() => document.activeElement.getAttribute('aria-label') || document.activeElement.className);
    expect(await focused()).toBe('Property name');
    // Escape takes it away, the keys back in the text; Add file property (⌘;) opens it again.
    await browser.keys(['Escape']);
    expect(await focused()).toContain('cm-content');
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('markdown:add-metadata-property'));
    await (await $('.workspace-leaf.mod-active .dr-note-head .dr-prop-new')).waitForExist({ timeout: 4000 });
    expect(await focused()).toBe('Property name');
    await browser.keys([...'tags: one, #two', 'Enter']);
    const written = await readUntil(
      () => browser.executeObsidian(({ app }) => (app.metadataCache.getFileCache(app.vault.getAbstractFileByPath('Politics/Fresh start.md')).frontmatter || {}).tags || null),
      (v) => Array.isArray(v)
    );
    expect(written).toEqual(['one', 'two']);
    expect(await browser.execute(() => document.activeElement.classList.contains('cm-content'))).toBe(true);
  });
});
