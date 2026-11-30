// A test Obsidian to try things in directly, for Claude: an MCP server (stdio) over a sandboxed
// Obsidian running in the Linux VM (tools/vm.mjs) on its own virtual screen, never the author's.
// It opens a copy of tests/obsidian/vault with the plugin as built here; the author's vault and
// Obsidian settings are never touched. Lima forwards its debugging port to this Mac's localhost.
//
//   start        the VM up, the plugin built and copied in, Obsidian started (or found running)
//   reload       the plugin built again, copied in and reloaded in the running Obsidian
//   eval         JavaScript run in Obsidian's window (`app` is there); its value returned as compact JSON
//   screenshot   the window, or the element a selector names, as an image 700px wide
//   keys         keys pressed in the window, as typing would (text, Enter, Mod+z…); `read` returns a value after
//   click        the element a selector names clicked at its middle; `read` returns a value after
//   note         a note made with text and opened in a mode, focused, the cursor put, in one call
//   dom          what is drawn under a selector as a short text outline, cheaper than a picture
//   logs         what the console said since the last call, debug lines left out but with `all`
//
// Each reply costs the agent tokens: values are compact and cut, and an action returns what it is checked by.
//   stop         Obsidian stopped (the VM stops itself an hour after its last use)
//
// As a command, for a session that has not loaded the server: node tools/obsidian-mcp.mjs <tool> ['<json args>']
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inVm, ready, sync } from './vm.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9339;
const SHOTS = path.join(root, '.claude-cache', 'shots');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- The Obsidian in the VM ---- */

async function reachable() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch (err) {
    return false;
  }
}

// Started detached, so the VM's shell returns: a virtual screen, then the launcher, which copies the vault, installs
// the plugin from the repo's copy in the VM and puts it in again when its files change.
const LAUNCH = `cd ~/repo
pgrep -x Xvfb >/dev/null || (setsid nohup Xvfb :99 -screen 0 1280x1024x24 +extension GLX -noreset >/tmp/xvfb.log 2>&1 </dev/null &)
sleep 1
# Its process group's leader in a file: a search of command lines would find this script's own.
if ! { test -f /tmp/obsidian.pid && kill -0 "$(cat /tmp/obsidian.pid)" 2>/dev/null; }; then
  DISPLAY=:99 setsid nohup npx --no-install obsidian-launcher watch --copy -c .obsidian-cache -i latest -p . tests/obsidian/vault -- --remote-debugging-port=${PORT} >/tmp/obsidian.log 2>&1 </dev/null &
  echo $! >/tmp/obsidian.pid
fi
sudo shutdown -c >/dev/null 2>&1; sudo shutdown -h +60 >/dev/null 2>&1; true`;

let lastKept = 0;
/** The VM kept up for another hour, at most once in ten minutes. */
function keepUp() {
  if (Date.now() - lastKept < 600000) return;
  lastKept = Date.now();
  inVm('sudo shutdown -c >/dev/null 2>&1; sudo shutdown -h +60 >/dev/null 2>&1; true');
}

/** The plugin built here and copied into the VM. */
function build() {
  const r = spawnSync(process.execPath, ['build.mjs'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`build failed: ${(r.stdout + r.stderr).trim().split('\n').slice(-3).join(' / ')}`);
  if (!sync()) throw new Error('could not copy the repo into the VM (see the vm: lines)');
}

/* ---- Chrome's debugging protocol, over the socket Node has ---- */

let socket = null;
let next = 1;
const pending = new Map();
const logs = [];

async function connect() {
  if (socket && socket.readyState === 1) return socket;
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page' && /obsidian/.test(t.url)) || targets.find((t) => t.type === 'page');
  if (!page) throw new Error('Obsidian has no window yet');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('could not reach Obsidian\'s window')); });
  socket.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      logs.push(`exception: ${(d.exception && d.exception.description) || d.text}`);
    }
  };
  socket.onclose = () => { socket = null; };
  await send('Runtime.enable');
  return socket;
}

async function send(method, params = {}) {
  const ws = socket && socket.readyState === 1 ? socket : await connect();
  const id = next++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => pending.has(id) && (pending.delete(id), reject(new Error(`${method} took over 60s`))), 60000);
  });
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/** Runs `code` in Obsidian's window: an expression, or statements that `return` a value. */
async function evaluate(code) {
  let body = `return (${code});`;
  try {
    new AsyncFunction(body); // eslint-disable-line no-new
  } catch (err) {
    body = code;
  }
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}

/* ---- The tools ---- */

async function start() {
  if (!ready()) throw new Error('the VM is not ready (see the vm: lines)');
  build();
  if (!(await reachable())) {
    const r = inVm(LAUNCH);
    if (r.status !== 0) throw new Error(`could not start Obsidian: ${r.stderr.trim()}`);
  }
  for (let i = 0; i < 120 && !(await reachable()); i++) await wait(1000);
  if (!(await reachable())) throw new Error(`Obsidian did not start: ${inVm('tail -5 /tmp/obsidian.log').stdout.trim()}`);
  for (let i = 0; i < 60; i++) {
    try {
      if (await evaluate("!!(window.app && app.workspace.layoutReady && app.plugins.plugins['design-redux'])")) break;
    } catch (err) { /* the window still loading */ }
    await wait(1000);
  }
  lastKept = Date.now();
  const about = await evaluate("({ obsidian: (navigator.userAgent.match(/obsidian\\/([\\d.]+)/) || [])[1], plugin: !!app.plugins.plugins['design-redux'], vault: app.vault.getName(), notes: app.vault.getMarkdownFiles().length })");
  return `Obsidian ${about.obsidian} running in the VM, off the author's screen; plugin ${about.plugin ? 'loaded' : 'NOT loaded'}; vault ${about.vault} (${about.notes} notes, a copy of tests/obsidian/vault)`;
}

async function reload() {
  build();
  await wait(1500); // the launcher puts the new files in
  await evaluate("(async () => { await app.plugins.disablePlugin('design-redux'); await app.plugins.enablePlugin('design-redux'); })()");
  return 'plugin rebuilt and reloaded';
}

async function screenshot({ selector, width = 700 } = {}) {
  let clip;
  if (selector) {
    const r = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; })()`);
    if (!r || !r.width) throw new Error(`nothing drawn for ${selector}`);
    clip = Object.assign(r, { scale: 1 });
  }
  const { data } = await send('Page.captureScreenshot', Object.assign({ format: 'png' }, clip ? { clip } : {}));
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `vm-${Date.now()}.png`);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  // Shrunk: a picture costs by its pixels, and 700 wide reads text.
  try { execFileSync('sips', ['-Z', String(Math.max(200, Math.min(1280, width))), file], { stdio: 'ignore' }); } catch (err) { /* left full size */ }
  return { file, data: fs.readFileSync(file).toString('base64') };
}

const KEYS = { Enter: [13, '\r'], Escape: [27], Tab: [9, '\t'], Backspace: [8], Delete: [46], ArrowLeft: [37], ArrowUp: [38], ArrowRight: [39], ArrowDown: [40], Home: [36], End: [35], PageUp: [33], PageDown: [34], Space: [32, ' '] };
const MODS = { Alt: 1, Ctrl: 2, Mod: 2, Meta: 4, Shift: 8 };

/** Presses keys: each a character, a named key (Enter, Escape, ArrowDown…) or a chord (Mod+z, Shift+Tab). `text` types its characters. */
async function keys({ keys: list = [], text = '' } = {}) {
  const all = Array.from(text).concat(list);
  for (const k of all) {
    const parts = k.length > 1 ? k.split('+') : [k];
    const name = parts.pop() || '+';
    const modifiers = parts.reduce((m, p) => m | (MODS[p] || 0), 0);
    const named = KEYS[name];
    const char = named ? named[1] : name.length === 1 ? name : undefined;
    const code = named ? named[0] : char ? char.toUpperCase().charCodeAt(0) : 0;
    const typed = modifiers & ~8 ? undefined : char;
    await send('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', key: name === 'Space' ? ' ' : name, text: typed, unmodifiedText: typed, windowsVirtualKeyCode: code, modifiers });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name === 'Space' ? ' ' : name, windowsVirtualKeyCode: code, modifiers });
  }
  await wait(150);
  return `pressed ${all.length} keys`;
}

/** What `read` (code, as eval takes it) gives once an action is done, after its words; none without it. */
async function after(done, read, max) {
  if (!read) return done;
  return `${done}; then: ${shown(await evaluate(read), max)}`;
}

async function click({ selector }) {
  const at = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  if (!at) throw new Error(`nothing matches ${selector}`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
  await wait(150);
  return `clicked ${selector} at ${Math.round(at.x)},${Math.round(at.y)}`;
}

/** A note made (or remade) with `text`, opened in the active tab in `mode`, the editor focused and the cursor put. */
async function note({ path: file = 'Try.md', text: body = '', mode = 'live', line, ch = 0 }) {
  if (!['live', 'source', 'reading'].includes(mode)) throw new Error('mode is live, source or reading');
  const code = `(async () => {
    const [file, body, mode, line, ch] = ${JSON.stringify([file, body, mode, line ?? null, ch])};
    const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
    if (dir && !app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);
    let f = app.vault.getAbstractFileByPath(file);
    if (f) await app.vault.modify(f, body); else f = await app.vault.create(file, body);
    const leaf = app.workspace.getLeaf(false);
    await leaf.openFile(f, { active: true, state: { mode: mode === 'reading' ? 'preview' : 'source', source: mode === 'source' } });
    if (mode === 'reading') return file + ' open in reading view';
    const ed = leaf.view.editor;
    ed.focus();
    const at = line === null ? { line: ed.lastLine(), ch: ed.getLine(ed.lastLine()).length } : { line, ch };
    ed.setCursor(at);
    return file + ' open in ' + (mode === 'live' ? 'live preview' : 'source mode') + ', cursor ' + at.line + ':' + at.ch + ', focused';
  })()`;
  return evaluate(code);
}

// In the window: what is drawn under a selector as an indented outline, tag and two classes a line, a leaf's words
// after it, alike leaves in a row counted, what is not drawn left out.
const OUTLINE = `(sel, depth, most) => {
  const root = document.querySelector(sel);
  if (!root) return null;
  const lines = [];
  const name = (el) => el.tagName.toLowerCase() + Array.from(el.classList).slice(0, 2).map((c) => '.' + c).join('') + (el.open === true ? '[open]' : '');
  const words = (el) => { const t = (el.textContent || '').replace(/\\s+/g, ' ').trim(); return ' "' + (t.length > 50 ? t.slice(0, 50) + '…' : t) + '"'; };
  const shown = (el) => el.tagName !== 'BR' && !el.classList.contains('cm-widgetBuffer') && el.getClientRects().length > 0;
  const walk = (el, d) => {
    const kids = Array.from(el.children).filter(shown);
    const pad = '  '.repeat(d);
    if (d >= depth || !kids.length) return void lines.push(pad + name(el) + words(el));
    // Its own words beside its elements (a link's item with words after it), shown too.
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    lines.push(pad + name(el) + (own ? words(el) : ''));
    for (let i = 0; i < kids.length;) {
      let j = i + 1;
      const leaf = (k) => d + 1 >= depth || !Array.from(k.children).some(shown);
      if (leaf(kids[i])) while (j < kids.length && leaf(kids[j]) && name(kids[j]) + words(kids[j]) === name(kids[i]) + words(kids[i])) j++;
      if (j - i > 1) lines.push(pad + '  ' + name(kids[i]) + words(kids[i]) + ' ×' + (j - i));
      else walk(kids[i], d + 1);
      i = j;
    }
  };
  walk(root, 0);
  return lines.length > most ? lines.slice(0, most).concat('… ' + (lines.length - most) + ' more lines: a narrower selector or less depth') : lines;
}`;

async function dom({ selector = '.workspace-leaf.mod-active .view-content', depth = 4, lines = 80 }) {
  const out = await evaluate(`(${OUTLINE})(${JSON.stringify(selector)}, ${Number(depth)}, ${Number(lines)})`);
  if (!out) throw new Error(`nothing matches ${selector}`);
  return out.join('\n');
}

function stop() {
  if (socket) socket.close();
  inVm('test -f /tmp/obsidian.pid && kill -- -"$(cat /tmp/obsidian.pid)" 2>/dev/null; rm -f /tmp/obsidian.pid; pkill -x Xvfb; sudo shutdown -c >/dev/null 2>&1; sudo shutdown -h +15 >/dev/null 2>&1; true');
  return 'Obsidian stopped; the VM stops itself in 15 minutes';
}

const text = (s) => ({ content: [{ type: 'text', text: s }] });
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters; ask for less, or pass max)` : s);
/** A value as compact JSON (no indent: it costs by the character), a string as itself, cut at `max`. */
const shown = (v, max = 4000) => cut(typeof v === 'string' ? v : JSON.stringify(v) ?? 'undefined', max);

/** The console since the last call: debug lines left out but with `all`, a line said again counted, the last 60 lines. */
function saidSince(all) {
  const lines = logs.splice(0).filter((l) => all || !/^debug: |^log: %cObsidian Developer Console/.test(l));
  const out = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (last && last.line === l) last.n++;
    else out.push({ line: l, n: 1 });
  }
  const kept = out.slice(-60).map((o) => (o.n > 1 ? `${o.line} (×${o.n})` : o.line));
  return (out.length > 60 ? `… ${out.length - 60} earlier lines left out\n` : '') + (cut(kept.join('\n'), 4000) || 'nothing');
}

const READ = { type: 'string', description: 'Optional JS, as eval takes it, run once done; its value is returned with the reply (one call instead of two)' };
const MAX = { type: 'integer', description: 'Most characters returned (default 4000)' };

const TOOLS = [
  { name: 'start', description: 'Start the test Obsidian in the Linux VM (off the author\'s screen) with a fresh copy of the test vault and the plugin as built now. Call first; safe to call again.', inputSchema: { type: 'object', properties: {} }, run: async () => text(await start()) },
  { name: 'reload', description: 'Build the plugin again, copy it into the VM and reload it in the running test Obsidian. Call after changing src/ or styles/.', inputSchema: { type: 'object', properties: {} }, run: async () => text(await reload()) },
  {
    name: 'eval',
    description: 'Run JavaScript in the test Obsidian\'s window and return its value as compact JSON (cut at 4000 characters): an expression, or statements with return. Return only what is needed. `app` is Obsidian\'s App; the plugin is app.plugins.plugins["design-redux"]; await works.',
    inputSchema: { type: 'object', properties: { code: { type: 'string' }, max: MAX }, required: ['code'] },
    run: async ({ code, max }) => text(shown(await evaluate(code), max)),
  },
  {
    name: 'screenshot',
    description: 'A picture of the test Obsidian\'s window, or of the element a CSS selector names (cheaper); shrunk to 700px wide or `width`, saved in .claude-cache/shots. Prefer eval for what can be measured.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string' }, width: { type: 'integer', description: 'Longest side in pixels (default 700)' } } },
    run: async (a) => { const s = await screenshot(a); return { content: [{ type: 'image', data: s.data, mimeType: 'image/png' }, { type: 'text', text: s.file }] }; },
  },
  {
    name: 'keys',
    description: 'Press keys in the test Obsidian as typing would: `text` types characters; `keys` is a list of characters, named keys (Enter, Escape, Tab, Backspace, ArrowDown…) or chords (Mod+z, Shift+Tab). Focus an editor first (eval editor.focus()).',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, read: READ, max: MAX } },
    run: async (a) => text(await after(await keys(a), a.read, a.max)),
  },
  {
    name: 'note',
    description: 'Make (or remake) a note with `text` and open it in the active tab in one call: live preview (default), source or reading; the editor focused and the cursor at line:ch (0-based; default the end).',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, path: { type: 'string', description: 'Default Try.md' }, mode: { type: 'string', enum: ['live', 'source', 'reading'] }, line: { type: 'integer' }, ch: { type: 'integer' }, read: READ, max: MAX } },
    run: async (a) => text(await after(await note(a), a.read, a.max)),
  },
  {
    name: 'dom',
    description: 'What is drawn under a selector (default the active note) as a short text outline: tag and two classes a line, a leaf\'s words, alike leaves counted (×3), what is hidden left out. Cheaper than a screenshot for checking what is drawn.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string' }, depth: { type: 'integer', description: 'Levels below the selector (default 4)' }, lines: { type: 'integer', description: 'Most lines (default 80)' } } },
    run: async (a) => text(await dom(a)),
  },
  { name: 'click', description: 'Click the element a CSS selector names, at its middle, as a mouse would.', inputSchema: { type: 'object', properties: { selector: { type: 'string' }, read: READ, max: MAX }, required: ['selector'] }, run: async (a) => text(await after(await click(a), a.read, a.max)) },
  { name: 'logs', description: 'What the test Obsidian\'s console said (logs, warnings, errors, exceptions) since the last call: debug lines left out, repeats counted, the last 60 lines.', inputSchema: { type: 'object', properties: { all: { type: 'boolean', description: 'Debug lines too' } } }, run: async (a) => { await connect(); return text(saidSince(a.all)); } },
  { name: 'stop', description: 'Stop the test Obsidian; the VM stops itself 15 minutes later.', inputSchema: { type: 'object', properties: {} }, run: async () => text(stop()) },
];

async function call(name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  if (name !== 'start' && name !== 'stop') keepUp();
  return tool.run(args || {});
}

function serve() {
  const out = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  const handle = async (req) => {
    const { id, method, params: p = {} } = req;
    if (id === undefined) return;
    if (method === 'initialize') return out({ id, result: { protocolVersion: p.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'obsidian-vm', version: '1.0.0' } } });
    if (method === 'ping') return out({ id, result: {} });
    if (method === 'tools/list') return out({ id, result: { tools: TOOLS.map(({ run, ...t }) => t) } });
    if (method === 'tools/call') {
      try {
        return out({ id, result: await call(p.name, p.arguments) });
      } catch (err) {
        return out({ id, result: { content: [{ type: 'text', text: err.message }], isError: true } });
      }
    }
    out({ id, error: { code: -32601, message: `no method ${method}` } });
  };
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let at;
    while ((at = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, at).trim();
      buf = buf.slice(at + 1);
      if (line) {
        let req;
        try { req = JSON.parse(line); } catch (err) { out({ id: null, error: { code: -32700, message: 'parse error' } }); continue; }
        handle(req);
      }
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [name, json] = process.argv.slice(2);
  if (!name) serve();
  else {
    call(name, json ? JSON.parse(json) : {}).then((r) => {
      r.content.filter((c) => c.type === 'text').forEach((c) => console.log(c.text));
      if (socket) socket.close();
      process.exit(r.isError ? 1 : 0);
    }, (err) => { console.error(err.message); process.exit(1); });
  }
}
