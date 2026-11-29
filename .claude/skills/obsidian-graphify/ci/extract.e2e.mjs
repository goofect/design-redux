// Starts a real Obsidian (wdio-obsidian-service), makes every component it can exist, runs
// scripts/extract-live.js inside it, and writes the live components as graphify JSON to
// <OBSIDIAN_GRAPH_OUT or obsidian-graph>/live.json. browser and expect are WebdriverIO's globals.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.env.OBSIDIAN_GRAPH_OUT || 'obsidian-graph');
const source = fs.readFileSync(path.join(here, '..', 'scripts', 'extract-live.js'), 'utf8');

// Each step runs inside Obsidian, so it is sent as its own source: no closures.

// Every core plugin on (this is a throwaway vault), so each one's commands, views and events
// exist. Returns the ones on by default.
async function enableCorePlugins({ app }) {
  const all = app.internalPlugins?.plugins ?? {};
  const before = Object.keys(all).filter((id) => all[id].enabled);
  for (const p of Object.values(all))
    if (!p.enabled && typeof p.enable === 'function') { try { await p.enable(true); } catch { /* one that needs an account */ } }
  return before;
}

// Each kind of file opened, and every view that needs none, then a note in front.
async function openEveryView({ app }) {
  const settle = () => new Promise((r) => setTimeout(r, 150));
  const files = app.vault.getFiles();
  for (const ext of ['md', 'canvas', 'base']) {
    const file = files.find((f) => f.extension === ext);
    if (file) { try { await app.workspace.getLeaf('tab').openFile(file); } catch { /* skip */ } await settle(); }
  }
  const byFile = new Set(Object.values(app.viewRegistry.typeByExtension ?? {}));
  for (const type of Object.keys(app.viewRegistry.viewByType ?? {})) {
    if (byFile.has(type) || type === 'empty' || app.workspace.getLeavesOfType(type).length) continue;
    try { await app.workspace.getLeaf('tab').setViewState({ type, active: false }); } catch { /* skip */ }
    await settle();
  }
  const md = files.find((f) => f.extension === 'md');
  if (md) await app.workspace.getLeaf('tab').openFile(md);
  await settle();
}

// Settings open and every tab visited, so each tab's components exist for the census.
async function visitSettings({ app }) {
  const settle = () => new Promise((r) => setTimeout(r, 100));
  if (typeof app.setting?.open !== 'function') return;
  app.setting.open();
  await settle();
  for (const tab of [...(app.setting.settingTabs ?? []), ...(app.setting.pluginTabs ?? [])])
    if (tab?.id) { try { app.setting.openTabById(tab.id); } catch { /* skip */ } await settle(); }
}

// The extractor, as an async function's body. Returned as text: WebDriver's own
// serialisation drops some values of a graph this size.
function extract({ app, obsidian }, src, options) {
  return (async () => JSON.stringify(await new (async () => {}).constructor('app', 'obsidian', 'options', src)(app, obsidian, options)))();
}

describe('Obsidian components', function () {
  it('extracts the live app', async function () {
    await browser.setTimeout({ script: 600000 });         // the census scans the heap once per root class
    await browser.executeObsidian(({ app }) => new Promise((r) => app.workspace.onLayoutReady(r)));
    await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.metadataCache.inProgressTaskCount === 0), { timeout: 60000 });
    const defaultEnabled = await browser.executeObsidian(enableCorePlugins);
    await browser.executeObsidian(openEveryView);
    await browser.executeObsidian(visitSettings);
    const options = { depth: Number(process.env.OBSIDIAN_GRAPH_DEPTH || 2), defaultEnabled };
    const graph = JSON.parse(await browser.executeObsidian(extract, source, options));
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'live.json'), JSON.stringify(graph, null, 1));
    console.log(`live.json: ${graph.nodes.length} nodes, ${graph.links.length} links`, JSON.stringify(graph.inventory.census), JSON.stringify(graph.inventory.counts));
    expect(graph.nodes.length).toBeGreaterThan(500);
  });
});
