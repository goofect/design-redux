#!/usr/bin/env node
// Serves a plugin's graph, joined to Obsidian's, over MCP (graphify-mcp, stdio), and keeps
// it current: rebuilt at start when the code changed since the last build, and again a few
// seconds after files change while it runs. graphify-mcp reloads the file when it changes.
//
//   node serve.mjs [--plugin <folder, default: here>] [--obsidian obsidian-graph/graph.json]
//
// In a project's .mcp.json:  { "mcpServers": { "graph": { "command": "node",
//   "args": ["<skill>/scripts/serve.mjs"] } } }
//
// The steps, none needing a model: graphify's code graph of the plugin (incremental), joined
// to Obsidian's graph by link-plugin.mjs, then moved into place whole (so the server never
// reads half a file) at <plugin>/.claude-cache/graph/graph.json. Not clustered: clustering
// merges methods that share a name across classes, and these questions don't need communities.
// Without obsidian-graph/graph.json, it builds Obsidian's app-code and typings part once from
// the installed app (build-graph.mjs); the live part needs the CI run (ci/extract.e2e.mjs).
// stdout is the MCP channel: everything else goes to stderr.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { opt } from './graph.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const plugin = path.resolve(opt('--plugin', '.'));
const obsidian = path.resolve(plugin, opt('--obsidian', 'obsidian-graph/graph.json'));
const cache = path.join(plugin, '.claude-cache', 'graph');
const served = path.join(cache, 'graph.json');
const stamp = path.join(cache, 'built-from');
const log = (s) => process.stderr.write(`graph: ${s}\n`);
const quiet = { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', env: { ...process.env, GRAPHIFY_BACKEND: 'none' } };
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, quiet);
  if (r.status !== 0) throw new Error(`${path.basename(args[0] ?? cmd)}: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`);
};

// What the code is now: the commit and the uncommitted changes.
const state = () => {
  const git = (...a) => spawnSync('git', ['-C', plugin, ...a], { encoding: 'utf8' }).stdout ?? '';
  return crypto.createHash('sha1').update(git('rev-parse', 'HEAD') + git('status', '--porcelain') + git('diff')).digest('hex');
};

function build() {
  const started = Date.now();
  const now = state();
  if (!fs.existsSync(obsidian)) {
    run(process.execPath, [path.join(here, 'build-graph.mjs'), '--dts', path.join(plugin, 'node_modules/obsidian'), '--out', path.dirname(obsidian), '--no-cluster']);
    if (!fs.existsSync(obsidian)) throw new Error('no Obsidian graph: run the skill once');
  }
  run('graphify', ['update', plugin, '--no-cluster']);
  const tmp = fs.mkdtempSync(path.join(cache, 'build-'));
  try {
    run(process.execPath, [path.join(here, 'link-plugin.mjs'), '--plugin', plugin, '--obsidian', obsidian, '--out', tmp, '--no-cluster']);
    const nodes = JSON.parse(fs.readFileSync(path.join(tmp, 'graph.json'), 'utf8')).nodes.length;
    fs.renameSync(path.join(tmp, 'graph.json'), served);
    fs.writeFileSync(stamp, now);
    log(`${nodes} nodes in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// One build at a time; changes during a build make one more.
let building = false;
let again = false;
async function rebuild() {
  if (building) { again = true; return; }
  building = true;
  try {
    do {
      again = false;
      await new Promise((r) => setImmediate(r));
      try { build(); } catch (e) { log(`not rebuilt: ${e.message}`); }
    } while (again);
  } finally { building = false; }
}

fs.mkdirSync(cache, { recursive: true });
for (const f of fs.readdirSync(cache)) if (f.startsWith('build-')) fs.rmSync(path.join(cache, f), { recursive: true, force: true });
if (!fs.existsSync(served)) fs.writeFileSync(served, JSON.stringify({ directed: true, multigraph: false, graph: {}, nodes: [], links: [] }));

const server = spawn('graphify-mcp', [served], { stdio: 'inherit' });
server.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));

const current = () => fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === state();
if (!current()) setTimeout(rebuild, 0);

// Source changes, not what builds and tests write.
const ignored = /(^|\/)(\.git|node_modules|graphify-out|obsidian-graph|\.claude-cache|\.obsidian-cache|\.dev-vault|logs|ci-output)(\/|$)|^(main\.js|styles\.css)$|^tests\/_/;
let timer = null;
try {
  fs.watch(plugin, { recursive: true }, (_, file) => {
    if (!file || ignored.test(String(file).replace(/\\/g, '/'))) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!current()) rebuild(); }, 3000);
  });
} catch (e) { log(`not watching (${e.message}): rebuilt at each start only`); }
