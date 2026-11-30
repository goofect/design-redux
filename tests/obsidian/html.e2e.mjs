// HTML in a note past adding it, in the real app: a note as a web page, and the parts that draw or write back.
import { browser, expect } from '@wdio/globals';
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
      return readUntil(() => measure(mode), (m) => m && m.classes.length === classes.length && m.most === most);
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
    await browser.executeObsidian(async ({ app }) => {
      const view = app.workspace.activeLeaf.view;
      view.editor.setValue(view.editor.getValue().replace('<td colspan="2">Green [[Home]]</td>', '<td>Green</td><td>[[Home]]</td>'));
      await view.save();
      await app.workspace.activeLeaf.setViewState({ type: 'markdown', state: { file: 'Politics/Table.md', mode: 'preview' } });
    });
    const drawn = await readUntil(() => browser.execute(() => {
      const table = document.querySelector('.workspace-leaf.mod-active .markdown-reading-view table');
      if (!table) return null;
      const cells = Array.from(table.querySelectorAll('td'));
      return { bold: cells[0].querySelector('strong') && cells[0].querySelector('strong').textContent, link: cells[2] && cells[2].querySelector('a.internal-link') && cells[2].querySelector('a.internal-link').textContent, plain: cells[1].textContent, paragraphs: table.querySelectorAll('p').length };
    }), (d) => d && d.bold && d.link);
    expect(drawn).toEqual({ bold: 'Tea', link: 'Home', plain: 'Green', paragraphs: 0 });
  });
});
