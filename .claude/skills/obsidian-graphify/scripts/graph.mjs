// What build-graph.mjs and link-plugin.mjs share: graphify's ids, a node-link graph that
// merges as it grows, and graphify's clustering with no model.
// (extract-live.js has its own copy of id, node and link: it runs inside Obsidian, alone.)

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const args = process.argv.slice(2);
export const opt = (n, d = null) => { const i = args.indexOf(n); return i === -1 ? d : args[i + 1]; };
export const flag = (n) => args.includes(n);

// graphify's own id rule, so a live node and its typed declaration are one node.
export const id = (...parts) => parts.join('_').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export function createGraph() {
  const nodes = new Map();
  const links = [];
  const seen = new Set();
  const key = (s, relation, t) => `${s}|${relation}|${t}`;
  // A node is made once; a later call adds to its metadata.
  const node = (nid, label, kind, source_file, metadata = {}) => {
    if (!nodes.has(nid)) nodes.set(nid, { id: nid, label, file_type: 'code', source_file, source_location: kind, type: kind, metadata: { kind, ...metadata } });
    else Object.assign(nodes.get(nid).metadata, metadata);
    return nid;
  };
  // One link per source, relation and target; true when it is new. `extra` holds the rest of
  // the link: source_location (where it was found; graphify prints it as at=file:location).
  const link = (source, target, relation, source_file, confidence = 'EXTRACTED', extra = {}) => {
    if (source === target || seen.has(key(source, relation, target))) return false;
    seen.add(key(source, relation, target));
    links.push({ source, target, relation, confidence, source_file, weight: 1, ...extra });
    return true;
  };
  // Another graph's nodes (metadata merged) and links (deduplicated, with what else they hold).
  const absorb = (g) => {
    for (const n of g.nodes) nodes.has(n.id) ? Object.assign(nodes.get(n.id).metadata ??= {}, n.metadata ?? {}) : nodes.set(n.id, { ...n });
    for (const { source, target, relation, source_file, confidence, weight, ...extra } of g.links ?? g.edges ?? [])
      link(source, target, relation, source_file, confidence, extra);
  };
  // Another graph's nodes (the first of an id kept as is) and links (as they are).
  const add = (g) => {
    for (const n of g.nodes) if (!nodes.has(n.id)) nodes.set(n.id, n);
    for (const e of g.links ?? g.edges ?? []) { links.push(e); seen.add(key(e.source, e.relation, e.target)); }
  };
  const toJSON = (graph) => ({ directed: true, multigraph: false, graph, nodes: [...nodes.values()], links, hyperedges: [] });
  return { nodes, links, node, link, absorb, add, toJSON };
}

export const hasGraphify = () => spawnSync('graphify', ['--version']).status === 0;

// graphify cluster-only on <dir>/graph.json, with no model. The build is from scratch, so the
// last clustering goes first (graphify refuses a graph that lost nodes); a first pass can leave
// "Community N" placeholders, and the second names each after its hub. Above 5,000 nodes,
// no graph.html (vis-network can't draw it). Returns a line to print.
export function cluster(dir, nodeCount) {
  const flags = ['cluster-only', dir, '--graph', path.join(dir, 'graph.json'), ...(nodeCount > 5000 ? ['--no-viz'] : [])];
  fs.rmSync(path.join(dir, 'graphify-out'), { recursive: true, force: true });
  let r;
  for (let pass = 0; pass < 2; pass++) r = spawnSync('graphify', flags, { encoding: 'utf8', env: { ...process.env, GRAPHIFY_BACKEND: 'none' } });
  return r.status === 0 ? `clustered ${r.stdout.trim().split('\n').slice(-2).join(' ')}` : `cluster-only failed: ${r.stderr.trim().split('\n').slice(-3).join(' ')}`;
}
