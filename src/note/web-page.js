/* ------------------------------------------------------------------ */
/* A note as a web page: one .html file any browser opens              */
/*                                                                     */
/* The note drawn as reading view draws it (an element holding         */
/* Markdown drawn whole), then made to stand alone: its images put in  */
/* the page or beside it, a link to a heading made a link in the page, */
/* a link to another note the words or the page the site has for it,   */
/* Obsidian's controls left out. A plain reading style goes with it,   */
/* light or dark as the reader's system is. web-site.js makes a        */
/* folder's pages from the same.                                       */
/* ------------------------------------------------------------------ */

import { Component, MarkdownRenderer } from 'obsidian';
import { blocksOf } from './html-blocks.js';
import { drawBlock } from './html-draw.js';

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const MIME = { jpg: 'jpeg', svg: 'svg+xml' };

/** A note's text without its properties. */
export function noteBody(text) {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '');
}

/** A heading's words as the id a link to it takes: lower case, words joined by a dash. */
export const slug = (text) => String(text).trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-') || 'section';

/** A file's bytes as a data: address, for a page that carries its images. */
export async function dataUrl(app, file) {
  const bytes = new Uint8Array(await app.vault.readBinary(file));
  let raw = '';
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:image/${MIME[file.extension] || file.extension};base64,${btoa(raw)}`;
}

/** The note's body drawn as reading view draws it, into `host`: Markdown by Obsidian, an element holding Markdown whole. */
async function drawNote(app, file, host) {
  const text = noteBody(await app.vault.cachedRead(file));
  const lines = text.split('\n');
  const doc = host.ownerDocument;
  const component = new Component();
  component.load();
  try {
    const put = async (from, to) => {
      const part = lines.slice(from, to).join('\n');
      if (!part.trim()) return;
      const box = doc.createElement('div');
      await MarkdownRenderer.render(app, part, box, file.path, component);
      host.append(...Array.from(box.childNodes));
    };
    let at = 0;
    for (const block of blocksOf(text)) {
      await put(at, block.from);
      host.append(...(await drawBlock(app, lines, block, file.path, component, doc)));
      at = block.to + 1;
    }
    await put(at, lines.length);
    // Embedded notes and images are put in after the text: a moment for them.
    await new Promise((r) => setTimeout(r, 100));
  } finally {
    component.unload();
  }
}

/**
 * Makes the drawn note stand alone. `opts.linkTo(file, heading)` is the address of another note's page, or null
 * for its words alone; `opts.imageSrc(file)` the address an image is given.
 */
async function standAlone(app, file, host, opts) {
  const doc = host.ownerDocument;
  host.querySelectorAll('.frontmatter, .frontmatter-container, .metadata-container, button, .copy-code-button, .collapse-indicator, .heading-collapse-indicator, .list-collapse-indicator, .edit-block-button, .markdown-embed-link, .dr-sr').forEach((n) => n.remove());
  host.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => { if (!h.id) h.id = slug(h.textContent); });
  host.querySelectorAll('input[type="checkbox"]').forEach((box) => box.setAttribute('disabled', ''));
  for (const embed of Array.from(host.querySelectorAll('.internal-embed'))) {
    const target = app.metadataCache.getFirstLinkpathDest((embed.getAttribute('src') || '').split('#')[0], file.path);
    if (!target || !IMAGE.has(target.extension)) continue;
    const img = doc.createElement('img');
    img.src = await opts.imageSrc(target);
    img.alt = embed.getAttribute('alt') && embed.getAttribute('alt') !== embed.getAttribute('src') ? embed.getAttribute('alt') : target.basename;
    if (embed.getAttribute('width')) img.setAttribute('width', embed.getAttribute('width'));
    embed.replaceWith(img);
  }
  // An image in the note by a vault address (app://…): carried along as well.
  for (const img of Array.from(host.querySelectorAll('img'))) {
    if (!/^app:|^capacitor:/.test(img.getAttribute('src') || '')) continue;
    const name = decodeURIComponent(img.getAttribute('src').split('?')[0].split('/').pop());
    const target = app.vault.getFiles().find((f) => f.name === name);
    if (target) img.src = await opts.imageSrc(target);
    else img.remove();
  }
  host.querySelectorAll('a.internal-link').forEach((a) => {
    const [path, heading] = (a.getAttribute('data-href') || a.getAttribute('href') || '').split('#');
    const target = path ? app.metadataCache.getFirstLinkpathDest(path, file.path) : file;
    const href = target === file ? (heading ? `#${slug(heading)}` : null) : target && opts.linkTo(target, heading);
    if (!href) return void a.replaceWith(doc.createTextNode(a.textContent));
    a.setAttribute('href', href);
    ['data-href', 'target', 'rel', 'data-tooltip-position'].forEach((n) => a.removeAttribute(n));
  });
  host.querySelectorAll('a.tag').forEach((a) => a.replaceWith(Object.assign(doc.createElement('span'), { className: 'tag', textContent: a.textContent })));
  host.querySelectorAll('[contenteditable], [tabindex], [draggable]').forEach((n) => ['contenteditable', 'tabindex', 'draggable'].forEach((k) => n.removeAttribute(k)));
}

/** The reading style a page goes with: the note's text, plainly set, light or dark as the reader's system is. */
export const PAGE_STYLE = `
:root { color-scheme: light dark; --ink: #000; --ground: #fff; --grey: #6e6e6e; --faint: rgb(128 128 128 / 15%); }
@media (prefers-color-scheme: dark) { :root { --ink: #fff; --ground: #000; --grey: #8e8e8e; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--ground); color: var(--ink); font: 16px/1.6 -apple-system, system-ui, "Segoe UI", sans-serif; }
main { max-width: 42em; margin: 0 auto; padding: 4em 1.5em; }
nav.site, .path { font: 13px/1.6 ui-monospace, Menlo, monospace; text-transform: uppercase; letter-spacing: 0.06em; color: var(--grey); }
nav.site a, .path a { color: inherit; }
nav.site ul { list-style: none; padding: 0; }
a { color: inherit; text-underline-offset: 0.2em; }
a:hover { text-decoration-thickness: 2px; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.6em 0 0.6em; }
h1.title { margin-top: 0; }
img, video, iframe { max-width: 100%; }
pre, code { font-family: ui-monospace, Menlo, monospace; font-size: 0.9em; }
pre { overflow-x: auto; padding: 1em; background: var(--faint); }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 1px solid var(--ink); }
table { border-collapse: collapse; }
th, td { border: 1px solid var(--grey); padding: 0.3em 0.6em; vertical-align: top; }
hr { border: 0; border-top: 1px solid var(--grey); }
mark { color: inherit; background: rgb(255 200 0 / 40%); }
.tag { color: var(--grey); }
summary { cursor: pointer; }
@media print { main { padding: 0; max-width: none; } a { text-decoration: none; } }
`;

/**
 * A note as a whole web page, its text ready to write to a .html file. `opts`: `linkTo(file, heading)` (default:
 * none, a link to another note left as its words), `imageSrc(file)` (default: the image in the page),
 * `before(doc, main)` to put something above the note (a site's way back), `style` the page's style.
 */
export async function webPage(app, file, opts = {}) {
  const page = activeDocument.implementation.createHTMLDocument(file.basename);
  const main = page.body.appendChild(page.createElement('main'));
  if (opts.before) opts.before(page, main);
  main.appendChild(page.createElement('h1')).textContent = file.basename;
  main.lastChild.className = 'title';
  // Drawn in the window (Obsidian's renderer wants its document), then taken into the page.
  const host = activeDocument.createElement('div');
  await drawNote(app, file, host);
  await standAlone(app, file, host, { linkTo: opts.linkTo || (() => null), imageSrc: opts.imageSrc || ((f) => dataUrl(app, f)) });
  main.append(...Array.from(host.childNodes).map((n) => page.importNode(n, true)));
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="generator" content="Design Redux">',
    `<title>${esc(file.basename)}</title>`,
    `<style>${opts.style || PAGE_STYLE}</style>`,
    '</head>',
    `<body>${new activeDocument.defaultView.XMLSerializer().serializeToString(main).replace(/^<main xmlns="[^"]*"/, '<main')}</body>`,
    '</html>',
    '',
  ].join('\n');
}
