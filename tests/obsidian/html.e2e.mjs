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
});
