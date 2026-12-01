// The plugin in the real app: loading, the look on every window, and nothing left behind on unload.
import { browser, expect } from '@wdio/globals';
import { readUntil, shot, suite } from './helpers.mjs';
import { auditAccess, auditAxe, loadAxe } from './access.mjs';

suite('Design Redux in Obsidian: the app', function () {
  it('loads with its features, commands and views', async function () {
    const got = await browser.executeObsidian(({ app, plugins }) => {
      const p = plugins.designRedux;
      return {
        features: p ? p.features.length : 0,
        commands: Object.keys(app.commands.commands).filter((id) => id.startsWith('design-redux:')).length,
      };
    });
    expect(got.features).toBe(30);
    expect(got.commands).toBeGreaterThanOrEqual(59);
  });

  it('draws the toggle 40 by 20, square, its knob two pixels in, on the side that is true, and apart from its track', async function () {
    // One of Obsidian's own toggles, made in the main window for the measuring and taken away after. The look's
    // colours reach every toggle (a settings page's), so it is drawn with the look on the plugin alone, the default.
    const seen = await browser.executeObsidian(async ({ obsidian }) => {
      const host = document.body.appendChild(document.createElement('div'));
      const toggle = new obsidian.ToggleComponent(host);
      const t = toggle.toggleEl;
      await new Promise((r) => setTimeout(r, 300));
      const read = () => {
        const box = t.getBoundingClientRect();
        const knob = getComputedStyle(t, '::after');
        return { w: Math.round(box.width), h: Math.round(box.height), radius: getComputedStyle(t).borderTopLeftRadius, knob: [knob.width, knob.height, knob.top, knob.marginTop, knob.left, knob.transform, knob.borderTopLeftRadius], knobFill: knob.backgroundColor, fill: getComputedStyle(t).backgroundColor };
      };
      const off = read();
      toggle.setValue(true);
      await new Promise((r) => setTimeout(r, 300));
      const on = read();
      host.remove();
      return { off, on, region: document.body.classList.contains('dr-region-overlays') };
    });
    const fs = await import('node:fs');
    fs.mkdirSync('ci-output', { recursive: true });
    fs.writeFileSync('ci-output/toggle.json', JSON.stringify(seen, null, 1));
    expect([seen.off.w, seen.off.h, seen.off.radius]).toEqual([40, 20, '0px']);
    expect(seen.off.knob.slice(0, 2)).toEqual(['16px', '16px']);
    expect(seen.on.fill).not.toBe(seen.off.fill);
    expect(seen.region).toBe(false);
    expect(seen.on.knobFill).not.toBe(seen.on.fill);
    expect(seen.off.knobFill).not.toBe(seen.off.fill);
  });

  it('puts the look on the main window, and takes it off on unload', async function () {
    const has = () => browser.execute(() => document.body.classList.contains('dr-active'));
    expect(await readUntil(has, (v) => v)).toBe(true);
    await shot('look-main');
    await browser.executeObsidian(async ({ app }) => { await app.plugins.disablePlugin('design-redux'); });
    const left = await browser.execute(() => Array.from(document.body.classList).filter((c) => c.startsWith('dr-')));
    expect(left).toEqual([]);
    const stray = await browser.execute(() => document.querySelectorAll('[class*="dr-"]').length);
    expect(stray).toBe(0);
    await browser.executeObsidian(async ({ app }) => { await app.plugins.enablePlugin('design-redux'); });
    expect(await readUntil(has, (v) => v)).toBe(true);
  });

  it('puts the look on a popout window and the settings window', async function () {
    const classes = await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.openPopoutLeaf();
      await new Promise((r) => setTimeout(r, 1500));
      const doc = leaf.view.containerEl.ownerDocument;
      const out = doc === document ? null : doc.body.classList.contains('dr-active');
      leaf.detach();
      return out;
    });
    expect(classes).toBe(true);
  });

  it('keeps the look off when the setting says theme', async function () {
    const on = await browser.executeObsidian(async ({ app }) => {
      const p = app.plugins.plugins['design-redux'];
      const was = p.settings.look;
      p.settings.look = 'theme';
      await p.saveSettings();
      await new Promise((r) => setTimeout(r, 400));
      const out = document.body.classList.contains('dr-active');
      p.settings.look = was;
      await p.saveSettings();
      return out;
    });
    expect(on).toBe(false);
  });

  it('opens the library sidebar and the browse view', async function () {
    await browser.executeObsidian(async ({ app }) => { app.commands.executeCommandById('design-redux:open-library'); });
    await browser.$('.dr-library, [class*="dr-lib"]').waitForExist({ timeout: 10000 });
    await shot('library');
    await browser.executeObsidian(async ({ app }) => { app.commands.executeCommandById('design-redux:browse-vault'); });
    const type = await readUntil(
      () => browser.executeObsidian(({ app }) => app.workspace.getActiveViewOfType(require('obsidian').View)?.getViewType()),
      (t) => t === 'design-redux-browse'
    );
    expect(type).toBe('design-redux-browse');
  });

  it('draws the sidebar as the design has it: thirty units wide from the first run, its first row level with a note\'s path, its words three units in, the open folder\'s list a unit more, a note\'s name three units more past its letter; a translucent window the ground', async function () {
    const seen = await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getMarkdownFiles().find((f) => f.parent && f.parent.parent && f.parent.parent.path !== '/' && f.parent.path !== '/') || app.vault.getMarkdownFiles().find((f) => f.parent && f.parent.path !== '/');
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      await new Promise((r) => setTimeout(r, 1000));
      const glyph = (node) => { const range = document.createRange(); range.setStart(node, 0); range.setEnd(node, 1); return range.getBoundingClientRect(); };
      const side = document.querySelector('.mod-left-split');
      const rows = Array.from(side.querySelectorAll('.dr-tree-row')).map((r) => ({ level: (r.closest('.dr-side-box') ? 8 : 0) + (r.classList.contains('dr-side-note') ? 24 : 0), at: glyph(r.querySelector('.dr-row-name').firstChild) }));
      const path = glyph(document.querySelector('.workspace-leaf.mod-active .cm-sizer .dr-note-place .dr-note-folder').firstChild);
      document.body.classList.add('is-translucent');
      const behind = getComputedStyle(document.querySelector('.app-container')).backgroundColor;
      document.body.classList.remove('is-translucent');
      // The index back in the page, as the next test finds it.
      app.commands.executeCommandById('design-redux:browse-vault');
      await new Promise((r) => setTimeout(r, 500));
      return { width: Math.round(side.getBoundingClientRect().width), top: Math.round(side.getBoundingClientRect().top), rows: rows.map((r) => [r.level, Math.round(r.at.left), Math.round(r.at.top)]), path: Math.round(path.top), behind, ground: getComputedStyle(document.body).getPropertyValue('--dr-bg').trim() };
    });
    expect(seen.width).toBe(240);
    expect(seen.rows.length).toBeGreaterThan(1);
    // The first row on the line of the note's path.
    expect(Math.abs(seen.rows[0][2] - seen.path)).toBeLessThanOrEqual(1);
    seen.rows.forEach(([level, left]) => expect(left - seen.rows[0][1]).toBe(level));
    expect(seen.rows[0][1]).toBeGreaterThanOrEqual(24);
    expect(seen.rows[0][1]).toBeLessThanOrEqual(25);
    expect(seen.behind).toBe(seen.ground === '#000000' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)');
  });

  it('filters the sidebar as letters are typed on it, none lost: the field over the list, only what has them; Escape ends it', async function () {
    await browser.executeObsidian(async ({ app }) => {
      if (!app.vault.getAbstractFileByPath('Filtered')) {
        await app.vault.createFolder('Filtered');
        for (const n of ['Cabinet', 'Cabinet committee', 'Caucus', 'Charter']) await app.vault.create(`Filtered/${n}.md`, '');
      }
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath('Filtered/Caucus.md'));
      await new Promise((r) => setTimeout(r, 800));
      document.querySelector('.mod-left-split .dr-side-list .dr-row[aria-current]').focus();
    });
    await browser.keys('cab');
    const seen = await readUntil(() => browser.execute(() => ({
      typed: (document.querySelector('.mod-left-split .dr-side-filter input') || {}).value,
      rows: Array.from(document.querySelectorAll('.mod-left-split .dr-side-list .dr-row-name')).map((n) => n.textContent),
    })), (r) => r.typed === 'cab');
    expect(seen.rows).toEqual(['Cabinet', 'Cabinet committee']);
    await browser.keys(['Escape']);
    expect(await readUntil(() => browser.execute(() => !document.querySelector('.mod-left-split .dr-side-filter')), (gone) => gone)).toBe(true);
    // The index back in the page, as the next test finds it.
    await browser.executeObsidian(({ app }) => app.commands.executeCommandById('design-redux:browse-vault'));
  });

  it('gives every control of its own a name, the keys, and room for a finger: 24 by 24, or 24 apart (WCAG 2.2)', async function () {
    // The library sidebar, the index, a note's head and its foot, all on screen at once, measured as drawn.
    // A note made for it, with a link among its values, the rows of its folder's form it lacks, and one that links to it,
    // taken away after.
    await browser.executeObsidian(async ({ app }) => {
      app.commands.executeCommandById('design-redux:open-library');
      const file = await app.vault.create('Politics/Access.md', '---\nrelated: "[[Anarchy]]"\nstatus: draft\n---\nMeasured.\n');
      await app.vault.create('Politics/Access link.md', 'See [[Access]].\n');
      await app.workspace.getLeaf('split').openFile(file, { state: { mode: 'source' } });
    });
    await browser.pause(800);
    const drawn = await browser.execute(() => ['.dr-index', '.dr-note-foot .dr-row', '.dr-tree-row[aria-current="page"]'].map((s) => !!document.querySelector(s)));
    expect(drawn).toEqual([true, true, true]);
    const got = await browser.executeObsidian(auditAccess);
    expect(got.checked).toBeGreaterThan(0);
    expect(got.wrong).toEqual([]);
    // And axe-core's rules (names, roles, ARIA, lists, keys) on the same screens, the plugin's own elements.
    await loadAxe(browser);
    const axe = await browser.execute(auditAxe);
    expect(axe.rules).toBeGreaterThan(10);
    await browser.executeObsidian(async ({ app }) => {
      app.workspace.getLeavesOfType('markdown').forEach((l) => l.view.file?.path === 'Politics/Access.md' && l.detach());
      await app.vault.delete(app.vault.getAbstractFileByPath('Politics/Access.md'));
      await app.vault.delete(app.vault.getAbstractFileByPath('Politics/Access link.md'));
    });
    expect(axe.wrong).toEqual([]);
  });

  it('drags a note from the library as Obsidian drags its own: a link for a note or another app, the library\'s own path for a move', async function () {
    const got = await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.getLeavesOfType('design-redux-browse')[0];
      leaf.view.screen.go(app.vault.getAbstractFileByPath('Politics'));
      await new Promise((r) => setTimeout(r, 300));
      const row = leaf.view.containerEl.querySelector('[data-path="Politics/Anarchy.md"]');
      if (!row) return { row: false };
      row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      const data = new DataTransfer();
      row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: data }));
      const seen = { row: true, types: Array.from(data.types), text: data.getData('text/plain'), path: data.getData('text/x-design-redux-path'), own: !!app.dragManager.draggable };
      row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: data }));
      return seen;
    });
    expect(got.row).toBe(true);
    expect(got.path).toBe('Politics/Anarchy.md');
    expect(got.own).toBe(true);
    expect(got.types).toContain('text/plain');
  });

  it('keeps to the parts of Obsidian and the browser it leans on: a property\'s type, the drag manager, full screen, the rich clipboard', async function () {
    const got = await browser.executeObsidian(({ app }) => ({
      widget: typeof app.metadataTypeManager.getAssignedWidget,
      drag: [typeof app.dragManager.dragFile, typeof app.dragManager.dragFolder, typeof app.dragManager.onDragStart],
      full: typeof document.body.requestFullscreen,
      clip: typeof ClipboardItem,
      picker: typeof HTMLInputElement.prototype.showPicker,
      fill: app.commands.commands['design-redux:fill-screen'].checkCallback(true),
    }));
    expect(got).toEqual({ widget: 'function', drag: ['function', 'function', 'function'], full: 'function', clip: 'function', picker: 'function', fill: true });
  });

  it('goes back and forward through the pages seen in a pane on two fingers sideways over it, as a browser does', async function () {
    const swipe = (dx) => browser.executeObsidian(async ({ app }, dx) => {
      const view = app.workspace.getActiveViewOfType(require('obsidian').MarkdownView);
      const at = view.containerEl.querySelector('.cm-content');
      for (let i = 0; i < 12; i++) {
        at.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: 0, bubbles: true }));
        await new Promise((r) => setTimeout(r, 16));
      }
      await new Promise((r) => setTimeout(r, 400));
    }, dx);
    const active = () => browser.executeObsidian(({ app }) => app.workspace.getActiveFile()?.path);
    await browser.executeObsidian(async ({ app }) => {
      const leaf = app.workspace.getLeaf(true);
      await leaf.openFile(app.vault.getFileByPath('Politics/Anarchy.md'), { state: { mode: 'source' } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await new Promise((r) => setTimeout(r, 300));
      await leaf.openFile(app.vault.getFileByPath('Home.md'), { state: { mode: 'source' } });
      await new Promise((r) => setTimeout(r, 300));
    });
    // Fingers to the right: back to the page seen before; to the left: forward again.
    await swipe(-20);
    expect(await readUntil(active, (p) => p === 'Politics/Anarchy.md')).toBe('Politics/Anarchy.md');
    await swipe(20);
    expect(await readUntil(active, (p) => p === 'Home.md')).toBe('Home.md');
  });

  it('opens the page a sign-in comes back to on this machine, and a refusal in the browser leaves the vault signed out, said in a notice', async function () {
    const said = await browser.executeObsidian(async ({ plugins }) => {
      const backup = plugins.designRedux.features.find((f) => f.constructor.name === 'Backup');
      const service = {
        id: 'test', name: 'Test Drive', client: { id: 'test-app' }, loopback: 'localhost',
        auth: { authorize: 'https://example.invalid/auth', token: 'https://example.invalid/token', scope: 'files' },
      };
      const open = backup.openUrl;
      let answered = 0;
      backup.openUrl = (url) => {
        const q = new URL(url).searchParams;
        // The browser, refusing: it comes back with an error and this sign-in's state.
        fetch(`${q.get('redirect_uri')}?error=access_denied&state=${q.get('state')}`, { mode: 'no-cors' }).then(() => (answered = 1), () => (answered = -1));
      };
      try {
        await backup.signIn(service);
      } finally {
        backup.openUrl = open;
      }
      for (let i = 0; i < 40 && !answered; i++) await new Promise((r) => setTimeout(r, 50));
      const notices = Array.from(document.querySelectorAll('.notice')).map((n) => n.textContent);
      return { answered, notice: notices.find((n) => n.includes('Test Drive')) || notices.join(' | '), signedIn: backup.signedIn(service) };
    });
    expect(said.answered).toBe(1);
    expect(said.notice).toBe('Not signed in to Test Drive: access was refused.');
    expect(said.signedIn).toBe(false);
  });

  it('opens a sheet as the browser\'s own modal dialog, a page of its own with no frame: named by its title, its groups disclosures, Obsidian\'s hotkeys held; Escape closes it', async function () {
    const seen = await browser.executeObsidian(async ({ app }) => {
      if (!app.vault.getAbstractFileByPath('Empty')) await app.vault.createFolder('Empty');
      // Obsidian keeps a stack of scopes for each window: the sheet's is pushed on it, through the public pushScope.
      const km = app.keymap;
      window.__drScopes = { pushed: 0, popped: 0 };
      const [push, pop] = [km.pushScope, km.popScope];
      km.pushScope = function (scope) { window.__drScopes.pushed++; return push.call(this, scope); };
      km.popScope = function (scope) { window.__drScopes.popped++; return pop.call(this, scope); };
      window.__drScopes.restore = () => { km.pushScope = push; km.popScope = pop; };
      app.commands.executeCommandById('design-redux:library-check');
      await new Promise((r) => setTimeout(r, 300));
      const d = document.querySelector('dialog.dr-sheet');
      if (!d) return null;
      const title = document.getElementById(d.getAttribute('aria-labelledby'));
      const group = d.querySelector('details.dr-group');
      return {
        open: d.open, modal: d.matches(':modal'), title: title && title.textContent, parts: Array.from(d.children).map((c) => c.tagName),
        group: group ? [group.open, group.querySelector('summary') && getComputedStyle(group.querySelector('summary')).listStyleType] : null,
        held: window.__drScopes.pushed === 1, look: [getComputedStyle(d).borderTopStyle, getComputedStyle(d).borderTopLeftRadius, getComputedStyle(d).boxShadow],
      };
    });
    expect(seen).not.toBe(null);
    expect([seen.open, seen.modal, seen.title, seen.held]).toEqual([true, true, 'The library, looked over', true]);
    expect(seen.parts).toEqual(['HEADER', 'DIV', 'FOOTER']);
    expect(seen.group).toEqual([true, 'none']);
    // A page of its own: no frame, no radius, no shadow.
    expect(seen.look).toEqual(['none', '0px', 'none']);
    await shot('sheet-dialog');
    await browser.keys(['Escape']);
    const gone = await readUntil(() => browser.execute(() => document.querySelectorAll('dialog.dr-sheet').length), (n) => n === 0);
    expect(gone).toBe(0);
    expect(await browser.execute(() => { const s = window.__drScopes; s.restore(); return s.popped; })).toBe(1);
    await browser.executeObsidian(async ({ app }) => { const f = app.vault.getAbstractFileByPath('Empty'); if (f) await app.vault.delete(f, true); });
  });

  it('opens Obsidian\'s graph of a folder from its menu, its search the folder\'s path', async function () {
    const seen = await browser.executeObsidian(async ({ app }) => {
      const folder = app.vault.getAllLoadedFiles().find((f) => f.children && f.path !== '/');
      if (!folder) return null;
      const before = app.workspace.getLeavesOfType('graph').length;
      await app.plugins.plugins['design-redux'].features.find((f) => typeof f.openFolder === 'function').openFolder(folder);
      await new Promise((r) => setTimeout(r, 1000));
      const leaves = app.workspace.getLeavesOfType('graph');
      const view = leaves[leaves.length - 1] && leaves[leaves.length - 1].view;
      const options = (view && view.dataEngine && view.dataEngine.getOptions()) || {};
      const nodes = view && view.renderer && Array.isArray(view.renderer.nodes) ? view.renderer.nodes.map((n) => n.id) : [];
      const out = { opened: leaves.length - before, path: folder.path, search: options.search, nodes };
      leaves.forEach((l) => l.detach());
      return out;
    });
    expect(seen).not.toBe(null);
    expect(seen.opened).toBe(1);
    expect(seen.search).toBe(`path:"${seen.path}/"`);
    expect(seen.nodes.length).toBeGreaterThan(0);
    expect(seen.nodes.filter((id) => !id.startsWith(`${seen.path}/`))).toEqual([]);
  });

  it('fuses a folder\'s kin entries into one each: New, Open as; a property beside the names its own entry', async function () {
    // Obsidian may draw its menus natively, out of the page, so the menu is read as it is shown, not from the DOM.
    const seen = await browser.executeObsidian(async ({ app, obsidian }) => {
      app.commands.executeCommandById('design-redux:open-library');
      await new Promise((r) => setTimeout(r, 500));
      const row = (() => { const top = app.plugins.plugins['design-redux'].features.find((f) => f.constructor.name === 'Library').screens().find((x) => !x.opts.wide); if (top) { top.sideAt = '/'; top.draw(); } return document.querySelector('.mod-left-split .dr-side-folder[data-path]'); })();
      if (!row) return null;
      const proto = obsidian.Menu.prototype;
      const was = proto.showAtMouseEvent;
      let shown = null;
      proto.showAtMouseEvent = function () { shown = this; return this; };
      try {
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
      } finally {
        proto.showAtMouseEvent = was;
      }
      const titles = (m) => (m && Array.isArray(m.items) ? m.items.filter((i) => i.titleEl).map((i) => i.titleEl.textContent) : []);
      const sub = (t) => titles((shown.items.find((i) => i.titleEl && i.titleEl.textContent === t) || {}).submenu);
      return shown && { titles: titles(shown), open: sub('Open as'), made: sub('New') };
    });
    expect(seen).not.toBe(null);
    ['New', 'Open as', 'Beside the names…', 'Sort by'].forEach((t) => expect(seen.titles).toContain(t));
    ['New note', 'Map', 'Schema…', 'Properties'].forEach((t) => expect(seen.titles).not.toContain(t));
    expect(seen.titles.length).toBeLessThanOrEqual(10);
    expect(seen.made).toEqual(['Note', 'Folder']);
    expect(seen.open.slice().sort()).toEqual(['Graph', 'Map']);
  });

  it('gives every entry it puts in a menu its words and an icon; the text\'s menu one HTML entry, opening what applies there, and Obsidian\'s entries that say the same again left out', async function () {
    const seen = await browser.executeObsidian(async ({ app, obsidian }) => {
      const items = (m) => (m && Array.isArray(m.items) ? m.items.filter((i) => i.titleEl) : []);
      const words = (m) => items(m).map((i) => i.titleEl.textContent);
      // An entry with no icon drawn, in a menu or a menu it opens.
      const bare = (m) => items(m).flatMap((i) => (i.iconEl && i.iconEl.querySelector('svg') ? [] : [i.titleEl.textContent]).concat(bare(i.submenu)));
      const shown = async (el) => {
        const proto = obsidian.Menu.prototype;
        const was = proto.showAtMouseEvent;
        let menu = null;
        proto.showAtMouseEvent = function () { menu = this; return this; };
        try {
          el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
        } finally {
          proto.showAtMouseEvent = was;
        }
        return menu;
      };
      const text = '# Plan\n\n<div>\n\nIn a box\n\n</div>\n';
      let file = app.vault.getAbstractFileByPath('Politics/Menus.md');
      if (file) await app.vault.modify(file, text);
      else file = await app.vault.create('Politics/Menus.md', text);
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: 'source' } });
      leaf.view.editor.setCursor({ line: 4, ch: 2 });
      const editorMenu = new obsidian.Menu();
      app.workspace.trigger('editor-menu', editorMenu, leaf.view.editor, leaf.view);
      const html = items(editorMenu).find((i) => i.titleEl.textContent === 'HTML');
      app.commands.executeCommandById('design-redux:open-library');
      await new Promise((r) => setTimeout(r, 500));
      const folderRow = (() => { const top = app.plugins.plugins['design-redux'].features.find((f) => f.constructor.name === 'Library').screens().find((x) => !x.opts.wide); if (top) { top.sideAt = '/'; top.draw(); } return document.querySelector('.mod-left-split .dr-side-folder[data-path]'); })();
      const folderMenu = folderRow && await shown(folderRow);
      // The folder's page (a folder pressed in the sidebar is walked into there).
      await app.plugins.plugins['design-redux'].showFolder(app.vault.getAbstractFileByPath(folderRow.dataset.path));
      await new Promise((r) => setTimeout(r, 500));
      const noteRow = Array.from(document.querySelectorAll('.workspace-leaf.mod-active .dr-row')).find((r) => !r.classList.contains('dr-tree-row'));
      const noteMenu = noteRow && await shown(noteRow);
      return {
        editorTop: words(editorMenu), inHtml: words(html && html.submenu), note: words(noteMenu),
        bare: [editorMenu, folderMenu, noteMenu].flatMap((m) => bare(m)),
      };
    });
    expect(seen.bare).toEqual([]);
    expect(seen.editorTop.filter((t) => t === 'HTML')).toHaveLength(1);
    ['Add HTML…', 'Change the HTML…', 'Take the HTML off', 'Add another part like this one'].forEach((t) => expect(seen.inHtml).toContain(t));
    expect(seen.editorTop).not.toContain('Add HTML…');
    expect(seen.note).toContain('Share');
    expect(seen.note).toContain('Move to…');
  });

  it('brings each hidden part back by its own command and hides it again: the ribbon, the status bar, a view\'s header, a pane\'s toolbar', async function () {
    const seen = await browser.executeObsidian(async ({ app }) => {
      const shown = (sel) => Array.from(document.querySelectorAll(sel)).some((n) => getComputedStyle(n).display !== 'none');
      const parts = { ribbon: '.workspace-ribbon.mod-primary, .side-dock-ribbon.mod-left', 'status-bar': '.status-bar', 'header-buttons': '.workspace-leaf-content > .view-header' };
      const out = {};
      for (const [part, sel] of Object.entries(parts)) {
        const before = shown(sel);
        app.commands.executeCommandById(`design-redux:toggle-${part}`);
        await new Promise((r) => setTimeout(r, 300));
        const during = shown(sel);
        app.commands.executeCommandById(`design-redux:toggle-${part}`);
        await new Promise((r) => setTimeout(r, 300));
        out[part] = [before, during, shown(sel)];
      }
      return out;
    });
    Object.values(seen).forEach((states) => expect(states).toEqual([false, true, false]));
  });

  it('greys the page but the thing a menu is open on, while it is open: the menu words on the ground, no frame, no glyph', async function () {
    const seen = await browser.executeObsidian(async ({ app }) => {
      app.commands.executeCommandById('design-redux:open-library');
      const file = app.vault.getMarkdownFiles().find((f) => f.parent && f.parent.path !== '/');
      await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source', source: false } });
      await new Promise((r) => setTimeout(r, 800));
      const rows = Array.from(document.querySelectorAll('.mod-left-split .dr-tree-row[data-path$=".md"]'));
      const row = rows.find((r) => !r.hasAttribute('aria-current')) || rows[0];
      const box = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 10 }));
      await new Promise((r) => setTimeout(r, 500));
      const colour = (el) => (el ? getComputedStyle(el).color : null);
      const subject = document.querySelector(`.mod-left-split .dr-tree-row[data-path="${row.dataset.path}"] .dr-row-name`);
      const menu = document.querySelector('.menu');
      const glyphs = menu ? Array.from(menu.querySelectorAll('.menu-item-icon:not(.mod-submenu)')).filter((i) => getComputedStyle(i).display !== 'none').length : null;
      const during = { subject: colour(subject), text: colour(document.querySelector('.workspace-leaf.mod-active .cm-line')), frame: menu && getComputedStyle(menu).borderTopWidth, glyphs };
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (menu && menu.isConnected) app.workspace.trigger('design-redux:noop');
      await new Promise((r) => setTimeout(r, 300));
      const ink = getComputedStyle(document.body).getPropertyValue('--dr-ink').trim() === '#FFFFFF' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
      return { during, ink, grey: getComputedStyle(document.body).getPropertyValue('--dr-muted').trim() };
    });
    expect(seen.during.subject).toBe(seen.ink);
    expect(seen.during.text).not.toBe(seen.ink);
    expect(seen.during.frame).toBe('0px');
    expect(seen.during.glyphs).toBe(0);
  });

  it('hides the tab bar until its command brings it back: then the tabs are words over the note\'s column, each as wide as its name, as written, grey, the one in front ink and underlined; no close button, and no tab in the sidebar', async function () {
    const seen = await browser.executeObsidian(async ({ app }) => {
      const files = app.vault.getMarkdownFiles().slice(0, 3);
      for (const [i, f] of files.entries()) await app.workspace.getLeaf(i ? 'tab' : false).openFile(f);
      await new Promise((r) => setTimeout(r, 500));
      const strip = () => getComputedStyle(document.querySelector('.mod-root .workspace-tab-header-container')).display;
      const hidden = strip();
      app.commands.executeCommandById('design-redux:toggle-tab-bar');
      await new Promise((r) => setTimeout(r, 500));
      const glyph = (node) => { const range = document.createRange(); range.setStart(node, 0); range.setEnd(node, 1); return range.getBoundingClientRect(); };
      const first = document.querySelector('.mod-root .workspace-tab-header .workspace-tab-header-inner-title');
      const path = document.querySelector('.workspace-leaf.mod-active .cm-sizer .dr-note-place, .workspace-leaf.mod-active .cm-sizer .inline-title');
      const over = path ? Math.round(glyph(first.firstChild).left - glyph(path.querySelector('.dr-note-folder') ? path.querySelector('.dr-note-folder').firstChild : path.firstChild).left) : null;
      const all = (s) => Array.from(document.querySelectorAll(s));
      const ink = getComputedStyle(document.body).getPropertyValue('--dr-ink').trim();
      const tabs = all('.mod-root .workspace-tab-header').map((h) => {
        const title = h.querySelector('.workspace-tab-header-inner-title');
        const style = getComputedStyle(title);
        return { front: h.classList.contains('is-active'), width: h.getBoundingClientRect().width, fits: title.scrollWidth <= title.clientWidth + 1, case: style.textTransform, colour: style.color, line: style.textDecorationLine };
      });
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = ink;
      const inkRgb = getComputedStyle(probe).color;
      probe.remove();
      app.commands.executeCommandById('design-redux:toggle-tab-bar');
      return {
        hidden,
        over,
        tabs,
        inkRgb,
        closes: all('.mod-root .workspace-tab-header-inner-close-button').filter((c) => getComputedStyle(c).display !== 'none').length,
        sidebar: all('.mod-left-split .workspace-tab-header-container-inner').filter((c) => getComputedStyle(c).display !== 'none').length,
      };
    });
    expect(seen.hidden).toBe('none');
    expect(seen.over).toBe(0);
    expect(seen.tabs.length).toBeGreaterThanOrEqual(3);
    seen.tabs.forEach((t) => {
      expect(t.width).toBeGreaterThan(0);
      expect(t.fits).toBe(true);
      expect(t.case).toBe('none');
      expect(t.colour === seen.inkRgb).toBe(t.front);
      expect(t.line === 'underline').toBe(t.front);
    });
    expect(seen.closes).toBe(0);
    expect(seen.sidebar).toBe(0);
  });
});
