// A screenshot of the Obsidian tests made cheap to look at: cropped to the pane in front
// (from the rect shot() writes beside it) and shrunk, with macOS's own sips.
//
//   node tools/shot.mjs <name> [--size 800] [--full]
//       <name> is all or part of a shot's name (numbered-reading); prints the path of
//       .claude-cache/shots/<name>.png, the one copy to read. ci-output's own images
//       stay unread.
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const value = (f, d) => (args.includes(f) ? Number(args[args.indexOf(f) + 1]) : d);
const name = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--size');
const size = value('--size', 800);
const from = path.resolve('ci-output');
const to = path.resolve('.claude-cache/shots');

const shots = fs.existsSync(from) ? fs.readdirSync(from).filter((f) => f.endsWith('.png')) : [];
const found = name ? shots.filter((f) => f.includes(name)) : [];
if (found.length !== 1) {
  console.log(found.length ? `more than one shot: ${found.join(', ')}` : `no shot${name ? ` like ${name}` : ''}; there are: ${shots.map((f) => f.replace(/^[\d.]+-|\.png$/g, '')).join(', ') || 'none (npm run test:obsidian)'}`);
  process.exit(1);
}
const png = path.join(from, found[0]);
const out = path.join(to, found[0].replace(/^[\d.]+-/, ''));
fs.mkdirSync(to, { recursive: true });
fs.copyFileSync(png, out);
const sips = (...a) => execFileSync('sips', [...a, out], { stdio: 'ignore' });
const rect = path.join(from, found[0].replace(/\.png$/, '.json'));
if (!flag('--full') && fs.existsSync(rect)) {
  const r = JSON.parse(fs.readFileSync(rect, 'utf8'));
  if (r.width > 0 && r.height > 0) sips('-c', String(r.height), String(r.width), '--cropOffset', String(r.y), String(r.x));
}
sips('-Z', String(size));
console.log(path.relative(process.cwd(), out));
