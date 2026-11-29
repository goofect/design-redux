// The bans in AGENTS.md that a machine can hold, as Claude Code hooks.
// `start`: where things stand, at a session's start (from git alone, no network).
// `pre`: before an edit or a command. `post`: after an edit, the same line
// checks as tests/test_design.js and tests/test_tokens.js, on that file only.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const input = process.argv[2] === 'start' ? {} : JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const tool = input.tool_input || {};
const file = tool.file_path || tool.notebook_path || '';
const rel = file ? path.relative(root, path.resolve(root, file)).split(path.sep).join('/') : '';
const out = (o) => process.stdout.write(JSON.stringify(o));
const decide = (permissionDecision, permissionDecisionReason) =>
  out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } });

if (process.argv[2] === 'start') {
  const git = (...a) => spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' }).stdout.trim();
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const [behind, ahead] = git('rev-list', '--left-right', '--count', 'origin/main...HEAD').split(/\s+/).map(Number);
  const dirty = git('status', '--porcelain').split('\n').filter(Boolean).length;
  const ci = git('show', 'origin/ci-results:summary.txt').split('\n')[0] || 'none read';
  process.stdout.write([
    `branch ${branch}: ${ahead || 0} commits not pushed, ${behind || 0} on origin not here (as of the last fetch)${dirty ? `, ${dirty} files changed` : ''}`,
    `last commit: ${git('log', '-1', '--format=%h %s').slice(0, 120)}`,
    `last CI: ${ci}`,
  ].join('\n') + '\n');
} else if (process.argv[2] === 'pre') {
  if (input.tool_name === 'Bash') {
    if (/(^|[;&|]\s*)git\s+push\b|work\.mjs\s+push\b|npm\s+run\s+push\b/.test(tool.command || '')) decide('ask', 'A push to main releases. Push only when the author asked.');
  } else if (input.tool_name === 'Read') {
    // A whole module read to find one function: its outline first, then that symbol or a line range.
    const long = /^src\/.*\.js$/.test(rel) && tool.offset == null && tool.limit == null && fs.existsSync(file) && fs.readFileSync(file, 'utf8').split('\n').length > 80;
    if (long) decide('deny', `Not the whole of ${rel}: the symbols server's outline lists its functions with their lines; then read_symbol, or Read with offset and limit.`);
  } else if (/^docs\//.test(rel)) {
    decide('deny', 'No docs folder: AGENTS.md is the only design document.');
  } else if (/^(manifest|versions)\.json$/.test(rel)) {
    decide('ask', 'Never edit versions by hand; the release sets them.');
  } else if (rel === 'README.md') {
    decide('ask', 'README.md is updated only when the author asks.');
  }
} else if (process.argv[2] === 'post' && rel && !rel.startsWith('..') && fs.existsSync(file)) {
  const wrong = [];
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  if (/^src\/.*\.js$/.test(rel)) {
    lines.forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      const say = (what) => wrong.push(`${rel}:${i + 1} ${what}`);
      if (/\.(innerHTML|outerHTML)\b|insertAdjacentHTML/.test(line)) say('sets HTML');
      if (/\(\?<[=!]/.test(line)) say('regex lookbehind');
      if (/\.cssText|setAttribute\(\s*['"]style['"]/.test(line)) say('sets an inline style');
      if (/this\.scope\s*=/.test(line)) say('a scope field');
    });
    if (lines.length > 400) wrong.push(`${rel} is ${lines.length} lines (over 400)`);
  }
  if (/^styles\/.*\.css$/.test(rel)) {
    lines.forEach((line, i) => { if (/!important/.test(line)) wrong.push(`${rel}:${i + 1} !important`); });
  }
  if (wrong.length) out({ decision: 'block', reason: `Breaks a ban in AGENTS.md:\n${wrong.join('\n')}` });
}
