// The routines of a change, each one call that prints a line or a few.
//
//   node tools/work.mjs check [--obsidian] [--screenshots]
//       build (with its layer checks), the specimen and the suites; with the flags, the
//       real-Obsidian tests and the screenshots too. Prints `pass: …` or
//       `failed: <step>: <test> — <its first error line>`; the whole output in
//       ci-output/check.txt.
//   node tools/work.mjs push
//       only when the author asked for a push: check, fetch, rebase on origin/main, push,
//       then wait for CI and print its summary (tools/ci.mjs --wait). A push releases.
//   node tools/work.mjs remote
//       the real-Obsidian tests run on GitHub, off the author's screen: the commit pushed to
//       the branch test-run (never main, so nothing is released), CI waited for and its
//       summary printed. Needs the changes committed.
//   node tools/work.mjs digest [--staged | <commit>]
//       what changed, without the diff: each file's lines added and removed, and the
//       functions and constants the change touched (tools/symbols.mjs). With no argument,
//       the working tree against HEAD.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { symbolsIn } from './symbols.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cut = (s, n = 200) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const sh = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}` };
};
const git = (...args) => sh('git', args);

/** The failures in a step's output, one line each: the test, then its first error line. */
function failures(out) {
  const lines = out.split('\n');
  const found = [];
  lines.forEach((l, i) => {
    const t = /^\s*(?:not ok|✖)\s+(.+)/.exec(l);
    if (!t) return;
    const why = lines.slice(i + 1, i + 4).map((x) => x.trim()).find((x) => x && !/^at /.test(x));
    found.push(cut(why ? `${t[1]} — ${why}` : t[1]));
  });
  if (found.length) return found;
  const last = lines.map((l) => l.trim()).filter(Boolean);
  return [cut(last.find((l) => /error|refuse|fail/i.test(l)) || last.at(-1) || 'no output')];
}

function check(flags) {
  const node = process.execPath;
  const steps = [
    ['build', node, ['build.mjs']],
    ['specimen', node, ['tools/specimen.mjs']],
    ['suites', node, ['tests/run.js']],
  ];
  if (flags.includes('--obsidian')) steps.push(['obsidian', node, ['tools/ci.mjs', 'e2e']]);
  if (flags.includes('--screenshots')) steps.push(['screenshots', node, ['tests/screenshots.js']]);
  const started = Date.now();
  const log = [];
  const said = [];
  for (const [name, cmd, args] of steps) {
    const r = sh(cmd, args);
    log.push(`== ${name}\n${r.out}`);
    if (!r.ok) {
      fs.mkdirSync(path.join(root, 'ci-output'), { recursive: true });
      fs.writeFileSync(path.join(root, 'ci-output', 'check.txt'), log.join('\n'));
      const f = name === 'suites' ? failures(r.out.split('\n').filter((l) => !/^(pass|FAIL)\s/.test(l)).join('\n')) : failures(r.out);
      console.log(`failed: ${name}: ${f.slice(0, 5).join('\n  ')}${f.length > 5 ? `\n  and ${f.length - 5} more` : ''}\nmore: ci-output/check.txt`);
      return false;
    }
    const last = r.out.trim().split('\n').filter(Boolean).at(-1) || '';
    if (name === 'suites') said.push(last.replace(/ in [\d.]+s$/, ''));
    if (name === 'obsidian') said.push(r.out.trim().split('\n').find((l) => l.startsWith('obsidian:')).replace(/ in \d+s$/, ''));
    if (name === 'screenshots') said.push('screenshots match');
  }
  fs.writeFileSync(path.join(root, 'ci-output', 'check.txt'), log.join('\n'));
  console.log(`pass: built, ${said.join(', ')} (${Math.round((Date.now() - started) / 1000)}s)`);
  return true;
}

function push() {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD').out.trim();
  if (branch !== 'main') return console.log(`not pushed: on ${branch}, not main`);
  if (git('status', '--porcelain').out.trim()) return console.log('not pushed: uncommitted changes');
  const fetched = git('fetch', '-q', 'origin');
  if (!fetched.ok) return console.log(`not pushed: fetch failed: ${cut(fetched.out.trim())}`);
  const rebased = git('rebase', '-q', 'origin/main');
  if (!rebased.ok) {
    git('rebase', '--abort');
    return console.log(`not pushed: the rebase on origin/main conflicts (aborted): ${cut(rebased.out.trim())}`);
  }
  if (!check([])) return console.log('not pushed');
  const pushed = git('push', '-q', 'origin', 'main');
  if (!pushed.ok) return console.log(`not pushed: ${cut(pushed.out.trim())}`);
  const ci = spawnSync(process.execPath, ['tools/ci.mjs', '--wait'], { cwd: root, stdio: 'inherit' });
  process.exitCode = ci.status ?? 1;
}

/** The commit tested on GitHub: pushed to test-run, which CI tests in full but never releases from. */
function remote() {
  if (git('status', '--porcelain', '--untracked-files=no').out.trim()) return console.log('not run: uncommitted changes; commit them first');
  const pushed = git('push', '-q', '-f', 'origin', 'HEAD:refs/heads/test-run');
  if (!pushed.ok) return console.log(`not run: ${cut(pushed.out.trim())}`);
  const ci = spawnSync(process.execPath, ['tools/ci.mjs', '--wait'], { cwd: root, stdio: 'inherit' });
  process.exitCode = ci.status ?? 1;
}

/** Changed line ranges per file from a zero-context diff: { file: { old: [[a, b]], new: [[c, d]] } }. */
function hunks(diff) {
  const files = {};
  let cur = null;
  for (const l of diff.split('\n')) {
    const f = /^\+\+\+ (?:b\/(.+)|\/dev\/null)$/.exec(l);
    const o = /^--- (?:a\/(.+)|\/dev\/null)$/.exec(l);
    if (o) cur = { from: o[1] || null, old: [], new: [] };
    else if (f && cur) files[f[1] || cur.from] = Object.assign(cur, { to: f[1] || null });
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (h && cur) {
      const [a, b, c, d] = [h[1], h[2] ?? 1, h[3], h[4] ?? 1].map(Number);
      if (b) cur.old.push([a, a + b - 1]);
      if (d) cur.new.push([c, c + d - 1]);
      else cur.new.push([c, c]); // a deletion: the symbol it sat in
    }
  }
  return files;
}

function touched(text, ranges) {
  if (!text || !ranges.length) return [];
  const syms = symbolsIn(text);
  // The innermost symbol holding each change: a class member before its class.
  return [...new Set(ranges.flatMap(([a, b]) => {
    const hit = syms.filter((s) => s.start <= b && s.end >= a);
    return hit.filter((s) => !hit.some((t) => t !== s && t.name.startsWith(`${s.name}.`))).map((s) => s.name);
  }))];
}

function digest(args) {
  let oldRef = 'HEAD';
  let newRef = null; // the working tree
  let range = ['HEAD'];
  if (args[0] === '--staged') {
    newRef = '';
    range = ['--cached', 'HEAD'];
  } else if (args[0]) {
    oldRef = `${args[0]}^`;
    newRef = args[0];
    range = [oldRef, newRef];
  }
  const show = (ref, file) => {
    if (!file) return '';
    if (ref === null) return fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), 'utf8') : '';
    const r = git('show', `${ref}:${file}`);
    return r.ok ? r.out : '';
  };
  const stat = git('diff', '--numstat', '-M', ...range);
  if (!stat.ok) return console.log(cut(stat.out.trim()));
  const byFile = hunks(git('diff', '-U0', '-M', '--no-color', ...range).out);
  const rows = stat.out.trim().split('\n').filter(Boolean).map((l) => {
    const [add, del, ...rest] = l.split('\t');
    const name = rest.join('\t');
    const h = Object.values(byFile).find((x) => x.to === name.replace(/.*=> /, '').replace(/[{}]/g, '') || x.from === name) || null;
    const file = h ? h.to || h.from : name;
    let names = [];
    if (h && /\.m?js$/.test(file)) {
      const now = touched(show(newRef, h.to), h.new);
      const was = touched(show(oldRef, h.from), h.old).filter((n) => !now.includes(n) && !symbolsIn(show(newRef, h.to)).some((s) => s.name === n));
      names = now.concat(was.map((n) => `${n} (removed)`));
      if (names.length > 8) names = [...names.slice(0, 8), `${names.length - 8} more`];
    }
    const what = !h ? '' : !h.from ? ' (new)' : !h.to ? ' (deleted)' : '';
    return `${name}${what} +${add} -${del}${names.length ? `: ${names.join(', ')}` : ''}`;
  });
  const untracked = args.length ? [] : git('ls-files', '--others', '--exclude-standard').out.trim().split('\n').filter(Boolean);
  untracked.forEach((f) => rows.push(`${f} (untracked)`));
  console.log(rows.length ? rows.join('\n') : 'no changes');
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'check') process.exitCode = check(rest) ? 0 : 1;
else if (cmd === 'push') push();
else if (cmd === 'remote') remote();
else if (cmd === 'digest') digest(rest);
else console.log('node tools/work.mjs check [--obsidian] [--screenshots] | push | digest [--staged | <commit>]');
