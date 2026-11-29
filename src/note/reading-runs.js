/* ------------------------------------------------------------------ */
/* Runs of a note's lines that reading view draws in one block         */
/*                                                                     */
/* Reading view renders a note block by block, and again only the      */
/* blocks whose text changed. Where Markdown splits what is one thing  */
/* (a list written as text, an HTML element holding Markdown) into     */
/* several blocks, the block where it starts draws it whole and the    */
/* rest are left empty; a block further down that finds the whole      */
/* drawn from other text has every reading view drawn again.           */
/* ------------------------------------------------------------------ */

// What each run drawn whole was drawn from, by note and first line.
const drawn = new Map();

/**
 * Whether the block of reading view at line `lineStart` of the note `path` draws the run of lines from `from`
 * (`text` its text): it does where the run starts in it. A block further down asks `stale()` when the run was
 * drawn from other text.
 */
export function drawsRun(path, from, text, lineStart, stale) {
  const key = `${path}\n${from}`;
  if (from < lineStart) {
    if (drawn.has(key) && drawn.get(key) !== text) stale();
    return false;
  }
  drawn.set(key, text);
  return true;
}

/** Every reading view drawn again. */
export function redrawReading(app) {
  app.workspace.getLeavesOfType('markdown').forEach((leaf) => {
    const preview = leaf.view && leaf.view.previewMode;
    if (preview && typeof preview.rerender === 'function') preview.rerender(true);
  });
}

let redrawn = 0;

/** Every reading view drawn again, once however many ask, and not more than once a second. */
export function redrawSoon(app) {
  const now = Date.now();
  if (now - redrawn < 1000) return;
  redrawn = now;
  setTimeout(() => redrawReading(app), 0);
}
