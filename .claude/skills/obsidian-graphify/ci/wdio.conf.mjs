// A real Obsidian for the extractor. OBSIDIAN_APP / OBSIDIAN_INSTALLER pick versions
// (latest, earliest, latest-beta with an Insiders account, or 1.x.y); OBSIDIAN_CACHE is
// the download folder; OBSIDIAN_GRAPH_OUT the output folder (default obsidian-graph).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const vault = path.join(os.tmpdir(), 'obsidian-graph-vault');

// A one-page PDF, its offsets counted, so the PDF view has a document to open.
function pdf() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>', '<< /Length 0 >>\nstream\n\nendstream'];
  let body = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const offset = body.length; body += `${i + 1} 0 obj\n${o}\nendobj\n`; return offset; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

// A tenth of a second of silence, so the audio view and embed have a file.
function wav(samples = 800) {
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  return b;
}

export const config = {
  runner: 'local',
  framework: 'mocha',
  specs: [path.join(here, 'extract.e2e.mjs')],
  maxInstances: 1,
  capabilities: [{
    browserName: 'obsidian',
    browserVersion: process.env.OBSIDIAN_APP || 'latest',
    'goog:chromeOptions': { args: ['--disable-dev-shm-usage'] },
    'wdio:obsidianOptions': {
      installerVersion: process.env.OBSIDIAN_INSTALLER || 'latest', vault,
      plugins: [path.join(here, 'probe-plugin')],               // one use of each registration API
    },
  }],
  services: ['obsidian'],
  reporters: ['obsidian'],
  cacheDir: path.resolve(process.env.OBSIDIAN_CACHE || '.obsidian-cache'),
  mochaOpts: { ui: 'bdd', timeout: 600000 },
  logLevel: 'warn',
  // A small vault with every kind of file, so every view and parser has something to hold.
  onPrepare() {
    fs.rmSync(vault, { recursive: true, force: true });
    fs.mkdirSync(path.join(vault, 'notes'), { recursive: true });
    for (let i = 1; i <= 20; i++)
      fs.writeFileSync(path.join(vault, 'notes', `Note ${i}.md`), `---\ntags: [t${i % 4}]\nstatus: draft\n---\n# Note ${i}\n\n- [ ] a task\n\nLinks to [[Note ${(i % 20) + 1}]] and ![[Board.canvas]].\n`);
    fs.writeFileSync(path.join(vault, 'Board.canvas'), JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: 'Hi', x: 0, y: 0, width: 200, height: 60 }], edges: [] }));
    fs.writeFileSync(path.join(vault, 'Notes.base'), 'views:\n  - type: table\n    name: All\n');
    // Every kind of Markdown, so each syntax's tokens, widgets and renderers exist.
    fs.writeFileSync(path.join(vault, 'Syntax.md'), [
      '---', 'aliases: [Every syntax]', 'tags: [t1/nested]', 'count: 3', 'done: false', 'when: 2026-01-01', '---',
      '# Heading 1', '## Heading 2', '', '**bold** *italic* ==highlight== ~~struck~~ `code` %%comment%% <kbd>K</kbd>', '',
      '> [!note] A callout', '> With text.', '', '> [!warning]- Folded', '> Hidden.', '', '> A quote', '',
      '| a | b |', '| - | - |', '| 1 | 2 |', '', 'Inline $e^x$ and', '', '$$', '\\int_0^1 x\\,dx', '$$', '',
      '```mermaid', 'graph TD; A-->B', '```', '', '```js', 'const x = 1;', '```', '',
      'A footnote[^1] and an inline one^[here].', '', '[^1]: The note.', '',
      '- [ ] open', '- [x] done', '- [/] other', '1. one', '   - nested', '', '---', '',
      '[[Note 1#Heading]] [[Note 2#^block|alias]] [link](https://example.com) #t2 https://example.com', '',
      '![[image.png]]', '![[doc.pdf]]', '![[sound.wav]]', '![[Note 3]]', '', 'A block ^block1', '',
      '<details><summary>HTML</summary>inside</details>', '',
    ].join('\n'));
    fs.writeFileSync(path.join(vault, 'image.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'));
    fs.writeFileSync(path.join(vault, 'doc.pdf'), pdf());
    fs.writeFileSync(path.join(vault, 'sound.wav'), wav());
    fs.mkdirSync(path.join(vault, 'Templates'), { recursive: true });
    fs.writeFileSync(path.join(vault, 'Templates', 'Template.md'), '# {{title}}\n\n{{date}}\n');
    fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
    fs.writeFileSync(path.join(vault, '.obsidian', 'templates.json'), JSON.stringify({ folder: 'Templates' }));
    // Obsidian's own menus, not the system's (macOS's default), so a menu is in the DOM.
    fs.writeFileSync(path.join(vault, '.obsidian', 'app.json'), JSON.stringify({ nativeMenus: false }));
  },
};
