/* ------------------------------------------------------------------ */
/* A folder as a website: its notes as pages, its folders as indexes   */
/*                                                                     */
/* Written beside the folder, in "<name> (web)", the folders kept:     */
/* each note a page (web-page.js) with the path over it, each folder   */
/* an index.html listing its folders (ending in a slash) and notes as  */
/* the library does. A link to a note in the site goes to its page,    */
/* to its heading; one to a note outside it is its words. Images are   */
/* copied into images/. A note whose publish property is false is      */
/* left out, and a link to it is its words. Opening index.html in a    */
/* browser shows the site; any web host serves it as it is.            */
/* ------------------------------------------------------------------ */

import { Notice, TFile, TFolder } from 'obsidian';
import { byName } from '../core/text.js';
import { Feature } from '../core/feature.js';
import { confirm } from '../ui/sheet.js';
import { PAGE_STYLE, slug, webPage } from './web-page.js';

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The address of `to` from a page in folder `from` (both paths in the site, '' its top). */
export function relativeUrl(from, to) {
  const a = from ? from.split('/') : [];
  const b = to.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return [...Array(a.length - same).fill('..'), ...b.slice(same)].map((p) => (p === '..' ? p : encodeURIComponent(p))).join('/');
}

/** What a folder holds for its site: { notes, folders }, by name, a note whose publish is false left out. */
export function siteOf(app, folder) {
  const notes = [];
  const folders = [];
  const walk = (f) => {
    folders.push(f);
    f.children.slice().sort((x, y) => byName(x.name, y.name)).forEach((c) => {
      if (c instanceof TFolder) walk(c);
      else if (c instanceof TFile && c.extension === 'md') {
        const fm = (app.metadataCache.getFileCache(c) || {}).frontmatter || {};
        if (fm.publish !== false && String(fm.publish).toLowerCase() !== 'false') notes.push(c);
      }
    });
  };
  walk(folder);
  return { notes, folders };
}

/** The path over a page in folder `dir`: the site's top and each folder down to `down` a link to its index, as the library's path. */
function pathNav(doc, dir, top, down = dir) {
  const nav = doc.createElement('nav');
  nav.className = 'path';
  const parts = down ? down.split('/') : [];
  [top, ...parts].forEach((name, i) => {
    const a = nav.appendChild(doc.createElement('a'));
    a.textContent = `${name}/`;
    a.href = relativeUrl(dir, [...parts.slice(0, i), 'index.html'].join('/'));
  });
  return nav;
}

/** A folder's index page: its folders, then its notes, as a list of links. */
function indexPage(title, dir, top, folders, notes) {
  const doc = activeDocument.implementation.createHTMLDocument(title);
  const main = doc.body.appendChild(doc.createElement('main'));
  if (dir) main.appendChild(pathNav(doc, dir, top, dir.split('/').slice(0, -1).join('/')));
  main.appendChild(doc.createElement('h1')).textContent = title;
  main.lastChild.className = 'title';
  const ul = main.appendChild(doc.createElement('ul'));
  ul.className = 'site';
  folders.forEach((f) => { const a = ul.appendChild(doc.createElement('li')).appendChild(doc.createElement('a')); a.textContent = `${f.name}/`; a.href = relativeUrl(dir, `${f.dir}/index.html`); });
  notes.forEach((n) => { const a = ul.appendChild(doc.createElement('li')).appendChild(doc.createElement('a')); a.textContent = n.basename; a.href = relativeUrl(dir, n.page); });
  return [
    '<!doctype html>', '<html lang="en">', '<head>', '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="generator" content="Design Redux">',
    `<title>${esc(title)}</title>`, `<style>${PAGE_STYLE}ul.site { list-style: none; padding: 0; } ul.site li { padding: 0.2em 0; }</style>`, '</head>',
    `<body>${new activeDocument.defaultView.XMLSerializer().serializeToString(main).replace(/^<main xmlns="[^"]*"/, '<main')}</body>`, '</html>', '',
  ].join('\n');
}

export class WebSite extends Feature {
  /** Writes a file of the site, made or replaced; `data` text, or bytes for an image. */
  async put(path, data) {
    const vault = this.app.vault;
    const dir = path.split('/').slice(0, -1).join('/');
    if (dir && !vault.getAbstractFileByPath(dir)) await vault.createFolder(dir).catch(() => null);
    const there = vault.getAbstractFileByPath(path);
    const text = typeof data === 'string';
    if (!there) return text ? vault.create(path, data) : vault.createBinary(path, data);
    return text ? vault.modify(there, data) : vault.modifyBinary(there, data);
  }

  /** The folder as a website, written beside it. */
  async exportSite(folder) {
    const top = folder.isRoot() ? this.app.vault.getName() : folder.name;
    const out = `${folder.parent && !folder.parent.isRoot() ? `${folder.parent.path}/` : ''}${top} (web)`;
    const there = this.app.vault.getAbstractFileByPath(out);
    if (there) {
      const index = this.app.vault.getAbstractFileByPath(`${out}/index.html`);
      const ours = index instanceof TFile && (await this.app.vault.read(index)).includes('content="Design Redux"');
      if (!ours && !(await confirm(this.app, { title: `Write into ${out}?`, text: 'A folder of that name is there, not made by an export. Its files of the same names are replaced.', action: 'Write' }))) return;
    }
    const { notes, folders } = siteOf(this.app, folder);
    if (!notes.length) return void new Notice(`${top} has no notes to put in a website.`);
    const inSite = (p) => (p === folder.path ? '' : folder.isRoot() ? p : p.slice(folder.path.length + 1));
    const pageOf = new Map(notes.map((n) => [n, `${inSite(n.parent.path) ? `${inSite(n.parent.path)}/` : ''}${n.basename}.html`]));
    const images = new Map();
    new Notice(`Exporting ${top}…`);
    for (const note of notes) {
      const dir = inSite(note.parent.path);
      const page = await webPage(this.app, note, {
        before: (doc, main) => main.appendChild(pathNav(doc, dir, top)),
        linkTo: (target, heading) => (pageOf.has(target) ? relativeUrl(dir, pageOf.get(target)) + (heading ? `#${slug(heading)}` : '') : null),
        imageSrc: async (image) => {
          if (!images.has(image)) {
            const taken = new Set(images.values());
            let name = image.name;
            for (let i = 2; taken.has(`images/${name}`); i++) name = `${image.basename}-${i}.${image.extension}`;
            images.set(image, `images/${name}`);
            await this.put(`${out}/images/${name}`, await this.app.vault.readBinary(image));
          }
          return relativeUrl(dir, images.get(image));
        },
      });
      await this.put(`${out}/${pageOf.get(note)}`, page);
    }
    for (const f of folders) {
      const dir = inSite(f.path);
      const kids = folders.filter((c) => c.parent === f && notes.some((n) => n.path.startsWith(`${c.path}/`))).map((c) => ({ name: c.name, dir: inSite(c.path) }));
      const own = notes.filter((n) => n.parent === f).map((n) => ({ basename: n.basename, page: pageOf.get(n) }));
      if (f !== folder && !kids.length && !own.length) continue;
      await this.put(`${out}/${dir ? `${dir}/` : ''}index.html`, indexPage(f === folder ? top : f.name, dir, top, kids, own));
    }
    new Notice(`Exported ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} to ${out}: open index.html.`);
  }

  actions() {
    return [
      { id: 'export-website', name: 'Export this folder as a website', on: 'folder', menu: false, run: (ctx) => this.exportSite(ctx.folder) },
    ];
  }
}
