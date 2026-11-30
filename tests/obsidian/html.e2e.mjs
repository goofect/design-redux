// HTML in a note past adding it, in the real app: a note as a web page, and the parts that draw or write back.
import { $, browser, expect } from '@wdio/globals';
import { readUntil, shot, suite } from './helpers.mjs';

/** Opens a note made (or remade) with `text`, in `mode`. */
const openNote = (path, text, mode = 'preview') => browser.executeObsidian(async ({ app }, path, text, mode) => {
  let file = app.vault.getAbstractFileByPath(path);
  if (file) await app.vault.modify(file, text);
  else file = await app.vault.create(path, text);
  await app.workspace.getLeaf(false).openFile(file, { state: { mode } });
}, path, text, mode);

// A one-pixel PNG.
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

suite('Design Redux in Obsidian: HTML in a note', function () {
  it('exports a note as a web page that stands alone: its image in it, a link to a heading a link in the page, a link to another note its words, an element holding Markdown drawn whole, no control of Obsidian\'s', async function () {
    await browser.executeObsidian(async ({ app }, pixel) => {
      if (!app.vault.getAbstractFileByPath('Politics/Dot.png')) await app.vault.createBinary('Politics/Dot.png', Uint8Array.from(atob(pixel), (c) => c.charCodeAt(0)).buffer);
    }, PIXEL);
    await openNote('Politics/Web.md', '---\nstatus: draft\n---\n# Aims\n\nSee [[#Aims]] and [[Home]].\n\n![[Dot.png|40]]\n\n<div style="border: 1px solid; padding: 1em">\n\nIn a **box**\n\n</div>\n\n```js\nlet a = 1;\n```\n\n- [x] done\n');
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:export-web-page'));
    const page = await readUntil(() => browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath('Politics/Web.html');
      if (!file) return null;
      const text = await app.vault.read(file);
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const main = doc.querySelector('main');
      const links = Array.from(main.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')]);
      const box = Array.from(main.querySelectorAll('div[style]')).find((d) => d.style.border);
      const img = main.querySelector('img');
      return {
        generator: !!doc.querySelector('meta[name="generator"][content="Design Redux"]'),
        title: [doc.title, main.querySelector('h1.title') && main.querySelector('h1.title').textContent],
        heading: main.querySelector('h1:not(.title)') && main.querySelector('h1:not(.title)').id,
        links,
        homeAsWords: main.textContent.includes('and Home.'),
        image: img ? [img.getAttribute('src').slice(0, 22), img.getAttribute('width')] : null,
        box: box ? box.querySelector('strong') && box.querySelector('strong').textContent : null,
        controls: main.querySelectorAll('button, .copy-code-button, .collapse-indicator, .frontmatter, .metadata-container').length,
        properties: text.includes('status: draft'),
        task: main.querySelector('input[type="checkbox"]') ? main.querySelector('input[type="checkbox"]').disabled : null,
      };
    }), (p) => p && p.image);
    expect(page).toEqual({
      generator: true, title: ['Web', 'Web'], heading: 'aims', links: [['Aims', '#aims']], homeAsWords: true,
      image: ['data:image/png;base64,', '40'], box: 'box', controls: 0, properties: false, task: true,
    });
  });

  it('writes a control set in reading view into the note: a box ticked, a radio picked, a choice from a list, a fold drawn whole opened', async function () {
    const text = 'Tick <input type="checkbox"> and <input type="radio" name="g" checked> <input type="radio" name="g">\n\nPick <select><option>One</option><option>Two</option></select>\n\n<details>\n<summary>More</summary>\n\nIn **it**\n\n</details>\n';
    await openNote('Politics/Controls.md', text);
    const read = () => browser.executeObsidian(({ app }) => app.vault.read(app.vault.getAbstractFileByPath('Politics/Controls.md')));
    const act = (what) => browser.execute((what) => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const el = root && root.querySelector(what.sel);
      if (!el) return false;
      if (what.sel === 'select') { el.selectedIndex = 1; el.dispatchEvent(new Event('change', { bubbles: true })); } else if (what.sel === 'details') el.open = true;
      else el.click();
      return true;
    }, what);
    await readUntil(() => act({ sel: 'input[type="checkbox"]' }), (ok) => ok);
    expect(await readUntil(read, (t) => t.includes('checkbox" checked'))).toContain('<input type="checkbox" checked>');
    await readUntil(() => act({ sel: 'input[type="radio"]:not(:checked)' }), (ok) => ok);
    expect(await readUntil(read, (t) => t.includes('name="g" checked>\n'))).toContain('<input type="radio" name="g"> <input type="radio" name="g" checked>');
    await readUntil(() => act({ sel: 'select' }), (ok) => ok);
    expect(await readUntil(read, (t) => t.includes('selected'))).toContain('<option>One</option><option selected>Two</option>');
    await readUntil(() => act({ sel: 'details' }), (ok) => ok);
    expect(await readUntil(read, (t) => t.includes('<details open>'))).toContain('<details open>\n<summary>More</summary>');
  });

  it('writes a box ticked in live preview into the editor\'s text', async function () {
    await openNote('Politics/Live controls.md', 'First line\n\nTick <input type="checkbox"> here\n', 'source');
    await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.setCursor({ line: 0, ch: 0 }));
    await readUntil(() => browser.execute(() => {
      const box = document.querySelector('.workspace-leaf.mod-active .cm-content input[type="checkbox"]');
      if (box) box.click();
      return !!box;
    }), (ok) => ok);
    const text = await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue()), (t) => t.includes('checked'));
    expect(text).toBe('First line\n\nTick <input type="checkbox" checked> here\n');
  });

  it('sets a progress bar by a press and by the keys, in live preview (its HTML left drawn) and reading view, written into the note, the focus kept on the bar', async function () {
    await openNote('Politics/Bar.md', 'First line\n\nA bar <progress value="3" max="10"></progress> here\n', 'source');
    await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.setCursor({ line: 0, ch: 0 }));
    const bar = '.workspace-leaf.mod-active .cm-line .cm-html-embed progress';
    await readUntil(() => browser.execute((sel) => !!document.querySelector(sel), bar), (ok) => ok);
    await $(bar).click();
    const editorText = () => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue());
    expect(await readUntil(editorText, (t) => t.includes('value="5"'))).toBe('First line\n\nA bar <progress value="5" max="10"></progress> here\n');
    const focused = () => browser.execute(() => { const a = document.activeElement; return a && a.tagName === 'PROGRESS' ? a.getAttribute('aria-valuenow') : null; });
    expect(await readUntil(focused, (v) => v === '5')).toBe('5');
    expect(await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getCursor().line)).toBe(0);
    await browser.keys(['ArrowRight', 'ArrowRight']);
    expect(await readUntil(editorText, (t) => t.includes('value="7"'))).toContain('<progress value="7" max="10">');
    expect(await readUntil(focused, (v) => v === '7')).toBe('7');
    expect(await browser.execute((sel) => !!document.querySelector(sel), bar)).toBe(true);

    // The editor's own save written first: left pending, it would write the bar back over the note below.
    await browser.executeObsidian(async ({ app }) => { await app.workspace.activeLeaf.view.save(); await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file: 'Politics/Bar.md', mode: 'preview' } }); });
    const read = () => browser.executeObsidian(({ app }) => app.vault.read(app.vault.getAbstractFileByPath('Politics/Bar.md')));
    // Reading view draws the note again once its save is read back: the bar focused is one that stays.
    await browser.pause(1000);
    const focusBar = () => browser.execute(() => {
      const b = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view progress[role="slider"]');
      if (!b || document.activeElement === b) return !!b;
      b.focus();
      return false;
    });
    expect(await readUntil(focusBar, (ok) => ok)).toBe(true);
    await browser.keys(['End']);
    expect(await readUntil(read, (t) => t.includes('value="10"'))).toContain('<progress value="10" max="10">');
    expect(await readUntil(focused, (v) => v === '10')).toBe('10');
  });

  it('draws the Markdown in the cells of a table written in HTML in live preview; a Markdown table turned into one by a command, and back', async function () {
    const table = '| Item | Price |\n| :-- | --: |\n| **Tea** | 2 |\n| Cake | 3 |';
    await openNote('Politics/Table.md', `Top\n\n${table}\n\nEnd\n`, 'source');
    const run = (id, line) => browser.executeObsidian(({ app }, id, line) => {
      app.workspace.activeLeaf.view.editor.setCursor({ line, ch: 3 });
      return app.commands.executeCommandById(`design-redux:${id}`);
    }, id, line);
    expect(await run('table-to-html', 4)).toBe(true);
    await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.setCursor({ line: 0, ch: 0 }));
    const cells = () => browser.execute(() => Array.from(document.querySelectorAll('.workspace-leaf.mod-active .cm-content table td')).map((td) => [td.innerHTML, getComputedStyle(td).textAlign]));
    expect(await readUntil(cells, (c) => c.length === 4 && c[0][0].includes('<strong>'))).toEqual([['<strong>Tea</strong>', 'left'], ['2', 'right'], ['Cake', 'left'], ['3', 'right']]);
    expect(await run('table-to-markdown', 3)).toBe(true);
    expect(await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue())).toBe(`Top\n\n${table}\n\nEnd\n`);
  });

  it('writes a field filled in, in reading view and live preview: a line of text, a date', async function () {
    await openNote('Politics/Fields.md', 'Name <input type="text" value="Ann"> due <input type="date">\n');
    const read = () => browser.executeObsidian(({ app }) => app.vault.read(app.vault.getAbstractFileByPath('Politics/Fields.md')));
    const fill = (where, sel, value) => browser.execute((where, sel, value) => {
      const el = document.querySelector(`.workspace-leaf.mod-active ${where} ${sel}`);
      if (!el) return false;
      el.focus();
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, where, sel, value);
    await readUntil(() => fill('.markdown-reading-view', 'input[type="text"]', 'Bea & co'), (ok) => ok);
    expect(await readUntil(read, (t) => t.includes('Bea'))).toBe('Name <input type="text" value="Bea &amp; co"> due <input type="date">\n');
    await browser.executeObsidian(async ({ app }) => { await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file: 'Politics/Fields.md', mode: 'source' } }); app.workspace.activeLeaf.view.editor.setCursor({ line: 1, ch: 0 }); });
    await readUntil(() => fill('.cm-content', 'input[type="date"]', '2026-12-01'), (ok) => ok);
    const text = await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue()), (t) => t.includes('2026'));
    expect(text).toBe('Name <input type="text" value="Bea &amp; co"> due <input type="date" value="2026-12-01">\n');
  });

  it('draws folds of which one is open in reading view and live preview alike, the note drawn in both at once; one opened closes the other, written into the note', async function () {
    const group = '<details name="g" open>\n<summary>One</summary>\n\nFirst\n\n</details>\n\n<details name="g">\n<summary>Two</summary>\n\nSecond\n\n</details>\n';
    await openNote('Politics/Folds.md', group);
    const opened = (where) => browser.execute((where) => {
      const all = Array.from(document.querySelectorAll(`.workspace-leaf.mod-active ${where} details`));
      return all.length === 2 ? all.map((d) => d.open) : null;
    }, where);
    expect(await readUntil(() => opened('.markdown-reading-view'), (o) => o && o[0])).toEqual([true, false]);
    // Reading view may be drawing the note again: the summary pressed once it is there.
    await readUntil(() => browser.execute(() => {
      const summary = document.querySelectorAll('.workspace-leaf.mod-active .markdown-reading-view details summary')[1];
      if (summary) summary.click();
      return !!summary;
    }), (pressed) => pressed);
    expect(await readUntil(() => opened('.markdown-reading-view'), (o) => o && o[1])).toEqual([false, true]);
    const read = () => browser.executeObsidian(({ app }) => app.vault.read(app.vault.getAbstractFileByPath('Politics/Folds.md')));
    expect(await readUntil(read, (t) => t.includes('name="g" open>\n<summary>Two'))).toBe(group.replace('name="g" open', 'name="g"').replace('name="g">\n<summary>Two', 'name="g" open>\n<summary>Two'));
    await browser.executeObsidian(async ({ app }) => { await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file: 'Politics/Folds.md', mode: 'source' } }); app.workspace.activeLeaf.view.editor.setCursor({ line: 13, ch: 0 }); });
    expect(await readUntil(() => opened('.cm-content'), (o) => o && o[1])).toEqual([false, true]);
  });

  it('draws totals of the tasks under a heading, and of a property of the notes in the folder, following a note beside it as it changes', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const put = async (p, t) => { const f = app.vault.getAbstractFileByPath(p); if (f) await app.vault.modify(f, t); else await app.vault.create(p, t); };
      await put('Politics/Priced A.md', '---\nprice: 2.5\n---\n');
      await put('Politics/Priced B.md', '---\nprice: 4\n---\n');
    });
    await openNote('Politics/Sums.md', 'Sum <output data-sum="price" data-in="folder"></output>\n\n## Groceries\n- [x] milk\n- [ ] eggs\n\n## Other\n- [x] b\n\nGroceries <progress data-of="tasks" data-under="Groceries"></progress> <output data-of="tasks"></output>\n');
    const look = () => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const sum = root && root.querySelector('output[data-in]');
      const bar = root && root.querySelector('progress[data-under]');
      const words = root && root.querySelector('output[data-of]');
      return sum && bar && words ? [sum.textContent, bar.value, bar.max, words.textContent] : null;
    });
    expect(await readUntil(look, (r) => r && r[0] === '6.5')).toEqual(['6.5', 1, 2, '2 of 3']);
    await browser.executeObsidian(async ({ app }) => app.vault.modify(app.vault.getAbstractFileByPath('Politics/Priced B.md'), '---\nprice: 10\n---\n'));
    expect(await readUntil(look, (r) => r && r[0] === '12.5')).toEqual(['12.5', 1, 2, '2 of 3']);
  });

  it('folds HTML over several lines by Obsidian\'s own fold command, its closing tag in sight; pastes copied HTML clean', async function () {
    await openNote('Politics/Folding.md', 'Top\n\n<details>\n<summary>A</summary>\n\nBody\n\n</details>\n\nEnd\n', 'source');
    const lines = await browser.executeObsidian(async ({ app }) => {
      const view = app.workspace.activeLeaf.view;
      view.editor.setCursor({ line: 2, ch: 3 });
      app.commands.executeCommandById('editor:toggle-fold');
      await new Promise((r) => setTimeout(r, 300));
      return Array.from(view.containerEl.querySelectorAll('.cm-line')).map((l) => l.textContent).slice(0, 4);
    });
    expect(lines).toEqual(['Top', '', '<details>…', '</details>']);
    const pasted = await browser.executeObsidian(async ({ app }) => {
      require('electron').clipboard.write({ html: '<meta charset="utf-8"><p class="x"><span style="font-weight:700">Bold</span> and <a href="https://example.com/">link</a></p>', text: 'Bold and link' });
      const editor = app.workspace.activeLeaf.view.editor;
      editor.setValue('');
      await app.commands.executeCommandById('design-redux:paste-html');
      await new Promise((r) => setTimeout(r, 300));
      return editor.getValue();
    });
    expect(pasted).toBe('<p><b>Bold</b> and <a href="https://example.com/">link</a></p>');
  });

  it('draws the layout parts Add HTML… writes in the theme\'s colours, light or dark, and stacks parts side by side when the pane is narrow', async function () {
    const parts = await browser.executeObsidian(({ app }) => {
      const plugin = app.plugins.plugins['design-redux'];
      const html = plugin.features.find((f) => f.constructor.name === 'NoteHtml');
      return html.parts().filter((p) => ['A note box', 'Two parts side by side'].includes(p.name)).map((p) => p.markup.replace(/[⟦⟧⟨⟩]/g, ''));
    });
    await openNote('Politics/Design.md', `${parts.join('\n\n')}\n`);
    const look = () => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const box = root && root.querySelector('div[style*="border-left"]');
      const sides = root ? Array.from(root.querySelectorAll('div[style*="flex: 1 1"]')) : [];
      if (!box || sides.length !== 2) return null;
      return { fill: getComputedStyle(box).backgroundColor, tops: sides.map((d) => Math.round(d.getBoundingClientRect().top)) };
    });
    const wide = await readUntil(look, (r) => !!r);
    expect(wide.fill).toBe('rgba(8, 109, 221, 0.1)');
    expect(wide.tops[0]).toBe(wide.tops[1]);
    const after = await browser.execute(async () => {
      document.body.classList.replace('theme-light', 'theme-dark');
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const fill = getComputedStyle(root.querySelector('div[style*="border-left"]')).backgroundColor;
      document.body.classList.replace('theme-dark', 'theme-light');
      const sizer = root.querySelector('.markdown-preview-sizer');
      sizer.style.maxWidth = '300px';
      await new Promise((r) => setTimeout(r, 50));
      const tops = Array.from(root.querySelectorAll('div[style*="flex: 1 1"]')).map((d) => Math.round(d.getBoundingClientRect().top));
      sizer.style.maxWidth = '';
      return { fill, tops };
    });
    expect(after.fill).not.toBe(wide.fill);
    expect(after.tops[1]).toBeGreaterThan(after.tops[0]);
  });

  it('draws totals from the note in reading view and live preview: its tasks done, the sum of a column, drawn again when a task elsewhere is ticked', async function () {
    const text = 'Done: <progress data-of="tasks"></progress> Sum: <output data-sum="Price"></output>\n\n- [x] one\n- [ ] two\n- [ ] three\n\n| Item | Price |\n| --- | --- |\n| Tea | 2.5 |\n| Cake | 3 |\n';
    await openNote('Politics/Totals.md', text);
    const look = (where) => browser.execute((where) => {
      const root = document.querySelector(`.workspace-leaf.mod-active ${where}`);
      const bar = root && root.querySelector('progress[data-of]');
      const sum = root && root.querySelector('output[data-sum]');
      return bar && sum ? [bar.value, bar.max, sum.textContent] : null;
    }, where);
    expect(await readUntil(() => look('.markdown-reading-view'), (r) => r && r[1] === 3)).toEqual([1, 3, '5.5']);
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath('Politics/Totals.md');
      await app.vault.modify(file, (await app.vault.read(file)).replace('- [ ] two', '- [x] two'));
    });
    expect(await readUntil(() => look('.markdown-reading-view'), (r) => r && r[0] === 2)).toEqual([2, 3, '5.5']);
    await browser.executeObsidian(async ({ app }) => { await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file: 'Politics/Totals.md', mode: 'source' } }); app.workspace.activeLeaf.view.editor.setCursor({ line: 4, ch: 0 }); });
    expect(await readUntil(() => look('.markdown-source-view'), (r) => r && r[0] === 2)).toEqual([2, 3, '5.5']);
  });

  it('writes a contents list of the note\'s headings, drawn as links that go to them, and kept as links to them in the note\'s web page', async function () {
    await openNote('Politics/Contents.md', 'Intro\n\n\n\n# One\ntext\n## Two\nmore', 'source');
    await browser.executeObsidian(({ app }) => { app.workspace.activeLeaf.view.editor.setCursor({ line: 2, ch: 0 }); app.commands.executeCommandById('design-redux:write-contents'); });
    const text = await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue()), (t) => t.includes('<nav'));
    expect(text).toContain('<nav class="contents">\n\n- [[#One]]\n\t- [[#Two]]\n\n</nav>');
    await browser.executeObsidian(async ({ app }) => { await app.workspace.activeLeaf.view.save(); await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file: 'Politics/Contents.md', mode: 'preview' } }); });
    const drawn = await readUntil(() => browser.execute(() => {
      const nav = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view nav.contents');
      return nav ? Array.from(nav.querySelectorAll('a.internal-link')).map((a) => [a.textContent, a.getAttribute('data-href'), !!a.closest('li li')]) : null;
    }), (d) => d && d.length === 2);
    expect(drawn).toEqual([['One', '#One', false], ['Two', '#Two', true]]);
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:export-web-page'));
    const links = await readUntil(() => browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath('Politics/Contents.html');
      if (!file) return null;
      const doc = new DOMParser().parseFromString(await app.vault.read(file), 'text/html');
      return Array.from(doc.querySelectorAll('nav.contents a')).map((a) => [a.getAttribute('href'), !!doc.getElementById(a.getAttribute('href').slice(1))]);
    }), (l) => l && l.length === 2);
    expect(links).toEqual([['#one', true], ['#two', true]]);
  });

  it('lays a note out as its cssclasses say, in reading view and the editor: wide as the pane, a narrow line, centred', async function () {
    const measure = (mode) => browser.execute((mode) => {
      const view = document.querySelector(`.workspace-leaf.mod-active ${mode === 'preview' ? '.markdown-preview-view' : '.markdown-source-view'}`);
      const sizer = view && view.querySelector(mode === 'preview' ? '.markdown-preview-sizer' : '.cm-sizer');
      const text = view && view.querySelector(mode === 'preview' ? '.markdown-preview-sizer > div:not(.mod-header):not(:empty)' : '.cm-content');
      const head = view && view.querySelector('.dr-note-head');
      if (!sizer || !text) return null;
      return { classes: Array.from(view.classList).filter((c) => c.startsWith('dr-')).sort(), most: getComputedStyle(sizer).maxWidth, align: getComputedStyle(text).textAlign, head: head ? getComputedStyle(head).textAlign : null };
    }, mode);
    const set = async (classes, mode, most) => {
      await openNote('Politics/Layout.md', `---\ncssclasses: [${classes.join(', ')}]\n---\n${'A line of the note that runs on and on. '.repeat(30)}\n`, mode);
      return readUntil(() => measure(mode), (m) => m && m.classes.length === classes.length && m.most === most && m.head);
    };
    expect(await set(['dr-wide'], 'preview', '100%')).toEqual({ classes: ['dr-wide'], most: '100%', align: 'start', head: 'start' });
    expect(await set(['dr-narrow'], 'preview', '512px')).toEqual({ classes: ['dr-narrow'], most: '512px', align: 'start', head: 'start' });
    expect(await set(['dr-narrow', 'dr-centred'], 'source', '512px')).toEqual({ classes: ['dr-centred', 'dr-narrow'], most: '512px', align: 'center', head: 'start' });
    await openNote('Politics/Layout.md', 'Centred\n', 'preview');
    await browser.executeObsidian(async ({ app }) => app.fileManager.processFrontMatter(app.vault.getAbstractFileByPath('Politics/Layout.md'), (fm) => { fm.cssclasses = ['dr-centred']; }));
    const centred = await readUntil(() => measure('preview'), (m) => m && m.classes.join() === 'dr-centred' && m.align === 'center');
    expect([centred.align, centred.head]).toEqual(['center', 'start']);
    await shot('note-layout-centred');
  });

  it('exports a folder as a website: a link to a note in it goes to its page and heading, one to a note outside or left out is its words, images copied once, each folder an index', async function () {
    await browser.executeObsidian(async ({ app }, pixel) => {
      const make = async (path, text) => (app.vault.getAbstractFileByPath(path) ? app.vault.modify(app.vault.getAbstractFileByPath(path), text) : app.vault.create(path, text));
      for (const dir of ['Site', 'Site/Sub']) if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);
      if (!app.vault.getAbstractFileByPath('Site/Dot.png')) await app.vault.createBinary('Site/Dot.png', Uint8Array.from(atob(pixel), (c) => c.charCodeAt(0)).buffer);
      await make('Site/A.md', 'To [[B#Two]], [[Home]] and [[Private]].\n\n![[Dot.png]]\n');
      await make('Site/Sub/B.md', '# One\n\n# Two\n\n![[Dot.png]]\n');
      await make('Site/Private.md', '---\npublish: false\n---\nsecret\n');
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath('Site/A.md'), { state: { mode: 'preview' } });
    }, PIXEL);
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:export-website'));
    const site = await readUntil(() => browser.executeObsidian(async ({ app }) => {
      const read = async (p) => { const f = app.vault.getAbstractFileByPath(p); return f ? new DOMParser().parseFromString(await app.vault.read(f), 'text/html') : null; };
      const [index, a, b, sub] = await Promise.all(['Site (web)/index.html', 'Site (web)/A.html', 'Site (web)/Sub/B.html', 'Site (web)/Sub/index.html'].map(read));
      if (!index || !a || !b || !sub) return null;
      const links = (doc, sel) => Array.from(doc.querySelectorAll(sel)).map((l) => [l.textContent, l.getAttribute('href')]);
      return {
        index: links(index, 'ul.site a'),
        sub: links(sub, 'ul.site a'),
        a: links(a, 'main > p a'),
        aWords: a.querySelector('main > p') && a.querySelector('main > p').textContent,
        images: [a.querySelector('main img') && a.querySelector('main img').getAttribute('src'), b.querySelector('main img') && b.querySelector('main img').getAttribute('src')],
        copied: !!app.vault.getAbstractFileByPath('Site (web)/images/Dot.png'),
        path: links(b, 'nav.path a'),
        heading: !!b.getElementById('two'),
        private: !!app.vault.getAbstractFileByPath('Site (web)/Private.html'),
      };
    }), (s) => s);
    expect(site).toEqual({
      index: [['Sub/', 'Sub/index.html'], ['A', 'A.html']],
      sub: [['B', 'B.html']],
      a: [['B > Two', 'Sub/B.html#two']],
      aWords: 'To B > Two, Home and Private.',
      images: ['images/Dot.png', '../images/Dot.png'],
      copied: true,
      path: [['Site/', '../index.html'], ['Sub/', 'index.html']],
      heading: true,
      private: false,
    });
  });

  it('joins cells of a table written in HTML by a command, and draws the Markdown in its cells in reading view', async function () {
    await openNote('Politics/Table.md', '<table>\n<tr><th>Name</th><th>Note</th><th>Link</th></tr>\n<tr><td>**Tea**</td><td>Green</td><td>[[Home]]</td></tr>\n</table>\n', 'source');
    await browser.executeObsidian(({ app }) => {
      const editor = app.workspace.activeLeaf.view.editor;
      editor.setCursor({ line: 2, ch: 20 });
      app.commands.executeCommandById('design-redux:join-cell-right');
    });
    const text = await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue()), (t) => t.includes('colspan'));
    expect(text).toContain('<td colspan="2">Green [[Home]]</td>');
    // The editor's own save written first: left pending, it would write the joined table back over the note below.
    await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.save());
    await openNote('Politics/Table.md', '<table>\n<tr><th>Name</th><th>Note</th><th>Link</th></tr>\n<tr><td>**Tea**</td><td>Green</td><td>[[Home]]</td></tr>\n</table>\n');
    const drawn = await readUntil(() => browser.execute(() => {
      const table = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view table');
      if (!table) return null;
      const cells = Array.from(table.querySelectorAll('td'));
      return { bold: cells[0].querySelector('strong') && cells[0].querySelector('strong').textContent, link: cells[2] && cells[2].querySelector('a.internal-link') && cells[2].querySelector('a.internal-link').textContent, plain: cells[1].textContent, paragraphs: table.querySelectorAll('p').length };
    }), (d) => d && d.bold && d.link);
    expect(drawn).toEqual({ bold: 'Tea', link: 'Home', plain: 'Green', paragraphs: 0 });
  });

  it('suggests tags as < and a letter are typed in the editor, Enter writing the one chosen; after < alone, Enter stays a new line', async function () {
    // A note of its own each time: a retry starts from nothing typed.
    await openNote(`Politics/Suggest ${Date.now()}.md`, 'Start\n', 'source');
    await browser.executeObsidian(({ app }) => { const e = app.workspace.activeLeaf.view.editor; e.focus(); e.setCursor({ line: 1, ch: 0 }); });
    await browser.keys(['<', 'm', 'a']);
    const offered = await readUntil(() => browser.execute(() => Array.from(document.querySelectorAll('.suggestion-container .suggestion-title')).map((t) => t.textContent)), (o) => o.length > 0);
    expect(offered[0]).toBe('<mark>');
    const value = () => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue());
    await browser.keys(['Enter']);
    expect(await readUntil(value, (t) => t.includes('</mark>'))).toBe('Start\n<mark></mark>');
    await readUntil(() => browser.execute(() => !document.querySelector('.suggestion-container')), (gone) => gone);
    await browser.keys(['h', 'i']);
    const written = await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue()), (t) => t.includes('</mark>'));
    expect(written).toBe('Start\n<mark>hi</mark>');
    await browser.executeObsidian(({ app }) => { const e = app.workspace.activeLeaf.view.editor; e.setValue('a <'); e.setCursor({ line: 0, ch: 3 }); });
    await browser.keys([' ', 'b', 'Enter']);
    expect(await readUntil(() => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue()), (t) => t.includes('\n'))).toBe('a < b\n');
  });

  it('writes a block tag clicked in the suggestions on lines of its own, out of a list, in live preview in a note opened where the editor had the focus, what is typed next inside it', async function () {
    // The editor in focus as the note opens: no change of focus tells the live preview so.
    await openNote(`Politics/Block ${Date.now()}.md`, 'x', 'source');
    await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.focus());
    await openNote(`Politics/Block ${Date.now()}.md`, '- item\n- \n- last', 'source');
    await browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.setCursor({ line: 1, ch: 2 }));
    await browser.keys(['<', 's', 'e', 'c']);
    await readUntil(() => browser.execute(() => document.querySelectorAll('.suggestion-container .suggestion-item').length), (n) => n === 1);
    await $('.suggestion-container .suggestion-item').click();
    await browser.keys(['h', 'i']);
    const value = () => browser.executeObsidian(({ app }) => app.workspace.activeLeaf.view.editor.getValue());
    expect(await readUntil(value, (t) => t.includes('hi'))).toBe('- item\n\n<section>\n\nhi\n\n</section>\n\n- last');
  });

  it('lays words over an image, inside its edges, as Add HTML… writes them', async function () {
    await openNote('Politics/Over.md', '<div style="position: relative; width: fit-content; line-height: 0">\n\n![[Dot.png|300]]\n\n<div style="position: absolute; left: 0; right: 0; bottom: 0; padding: 0.6em 1em; line-height: 1.4; color: white; background: rgb(0 0 0 / 50%)">Words over it</div>\n\n</div>\n');
    const r = await readUntil(() => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const img = root && root.querySelector('img');
      const words = root && Array.from(root.querySelectorAll('div[style]')).find((d) => d.textContent === 'Words over it');
      if (!img || !words || !img.complete || !img.getBoundingClientRect().height) return null;
      const [a, b] = [img.getBoundingClientRect(), words.getBoundingClientRect()];
      const near = (x, y) => Math.abs(x - y) <= 1;
      return { edges: [near(a.left, b.left), near(a.right, b.right), near(a.bottom, b.bottom), b.top > a.top], position: getComputedStyle(words).position };
    }), (x) => x);
    expect(r).toEqual({ edges: [true, true, true, true], position: 'absolute' });
  });

  it('puts words on a box over an image: the box round the words alone, inside the image\'s edges', async function () {
    await openNote('Politics/Over box.md', '<div style="position: relative; width: fit-content; line-height: 0">\n\n![[Dot.png|300]]\n\n<div style="position: absolute; left: 1em; bottom: 1em; max-width: calc(100% - 2em); padding: 0.4em 0.8em; line-height: 1.4; color: white; background: rgb(0 0 0 / 65%); border-radius: 6px">Words over it</div>\n\n</div>\n');
    const r = await readUntil(() => browser.execute(() => {
      const root = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view');
      const img = root && root.querySelector('img');
      const words = root && Array.from(root.querySelectorAll('div[style]')).find((d) => d.textContent === 'Words over it');
      if (!img || !words || !img.getBoundingClientRect().height) return null;
      const [a, b] = [img.getBoundingClientRect(), words.getBoundingClientRect()];
      return { inside: b.left > a.left && b.right < a.right && b.top > a.top && b.bottom < a.bottom, hugs: b.width < a.width - 32, radius: getComputedStyle(words).borderTopLeftRadius };
    }), (x) => x);
    expect(r).toEqual({ inside: true, hugs: true, radius: '6px' });
  });
});
