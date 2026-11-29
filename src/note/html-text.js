/* ------------------------------------------------------------------ */
/* The HTML a note holds, as text: the tags written, found and taken   */
/* off again (note-html.js draws and edits them)                       */
/* ------------------------------------------------------------------ */


export const SCRIPT_MARKS = {
  sup: { short: ['^', '^'], tags: ['<sup>', '</sup>'] },
  sub: { short: ['~', '~'], tags: ['<sub>', '</sub>'] },
};

/** The short spellings in a line of text: [{ kind, from, to, text }]. ~~struck~~ is not a subscript. */
export function findScripts(text) {
  const out = [];
  const re = /\^([^\s^][^^\n]*?)\^|(^|[^~])~([^\s~][^~\n]*?)~(?!~)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1] !== undefined) out.push({ kind: 'sup', from: m.index, to: m.index + m[0].length, text: m[1] });
    else out.push({ kind: 'sub', from: m.index + m[2].length, to: m.index + m[0].length, text: m[3] });
  }
  return out;
}

/** A selection with the marks put round it, or taken off if it has them (either spelling). */
export function toggleScript(selected, kind, syntax = 'short') {
  for (const [open, close] of Object.values(SCRIPT_MARKS[kind])) {
    if (selected.length >= open.length + close.length && selected.startsWith(open) && selected.endsWith(close)) return selected.slice(open.length, selected.length - close.length);
  }
  const [open, close] = SCRIPT_MARKS[kind][syntax === 'tags' ? 'tags' : 'short'];
  return `${open}${selected}${close}`;
}

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (t) => String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The selection folded under a summary (its first line, a heading's marks left off), or a disclosure opened back into its lines. */
export function toggleDetails(selected) {
  const m = /^\s*<details>\s*\n<summary>([\s\S]*?)<\/summary>\n?([\s\S]*?)\n?<\/details>\s*$/.exec(selected);
  if (m) return [unesc(m[1]), m[2].replace(/^\n+|\n+$/g, '')].filter((part, i) => i === 0 || part).join('\n');
  const lines = selected.replace(/\s+$/, '').split('\n');
  const summary = (lines[0] || '').replace(/^#{1,6}\s+/, '').trim() || 'More';
  const body = lines.slice(1).join('\n').replace(/^\n+|\n+$/g, '');
  // A blank line round the body: Markdown in it is still Markdown.
  return `<details>\n<summary>${esc(summary)}</summary>\n\n${body}\n\n</details>`;
}

/** A heading and the line under it as a heading group, or a group back into the two lines. Null when the first line is no heading. */
export function toggleHeadingGroup(text) {
  const m = /^<hgroup>\n<h([1-6])>([\s\S]*?)<\/h\1>\n<p>([\s\S]*?)<\/p>\n<\/hgroup>$/.exec(text.trim());
  if (m) return `${'#'.repeat(Number(m[1]))} ${unesc(m[2])}\n${unesc(m[3])}`;
  const [first, second = ''] = text.replace(/\s+$/, '').split('\n');
  const h = /^(#{1,6})\s+(.+)$/.exec(first || '');
  if (!h) return null;
  return `<hgroup>\n<h${h[1].length}>${esc(h[2].trim())}</h${h[1].length}>\n<p>${esc(second.trim())}</p>\n</hgroup>`;
}

const PROGRESS = /<progress\b[^>]*>/gi;
const attr = (tag, name) => { const m = new RegExp(`\\b${name}\\s*=\\s*["']?([\\d.]+)`, 'i').exec(tag); return m ? Number(m[1]) : null; };

/** A progress bar's tag: its value and its most. */
export function progressTag(value = 0, max = 10) {
  return `<progress value="${value}" max="${max}"></progress>`;
}

/** The progress bars in a text, in order: [{ from, to, value, max }]. */
export function progressBars(text) {
  return Array.from(text.matchAll(PROGRESS)).map((m) => ({ from: m.index, to: m.index + m[0].length, value: attr(m[0], 'value') || 0, max: attr(m[0], 'max') || 1 }));
}

/** A value kept within a bar, on its steps (whole numbers, or hundredths of a bar that is one or less). */
/** How far one step moves a bar that goes to `max`: one, or a hundredth of a bar that goes to 1 or less. */
export const progressStep = (max) => (max > 1 ? 1 : max / 100);

export function clampProgress(value, max) {
  const step = progressStep(max);
  return Number(Math.min(max, Math.max(0, Math.round(value / step) * step)).toFixed(6));
}

/** The text with its `index`th progress bar set to `value` (its own most kept). */
export function setProgress(text, index, value) {
  const bar = progressBars(text)[index];
  if (!bar) return text;
  const tag = text.slice(bar.from, bar.to);
  const v = clampProgress(value, bar.max);
  const next = /\bvalue\s*=/.test(tag) ? tag.replace(/\bvalue\s*=\s*["']?[\d.]*["']?/i, `value="${v}"`) : tag.replace(/^<progress\b/i, `<progress value="${v}"`);
  return text.slice(0, bar.from) + next + text.slice(bar.to);
}
