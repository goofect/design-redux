/* ------------------------------------------------------------------ */
/* What an editor's state says of it: the note it holds, and whether   */
/* it is in live preview (Obsidian's own fields)                       */
/* ------------------------------------------------------------------ */

import { editorInfoField, editorLivePreviewField } from 'obsidian';

/** Whether an editor shows live preview (taken to, where Obsidian doesn't say). */
export const isLive = (state) => !editorLivePreviewField || state.field(editorLivePreviewField, false) !== false;

/** The note an editor holds, or null. */
export function fileOfState(state) {
  const info = editorInfoField ? state.field(editorInfoField, false) : null;
  return (info && info.file) || null;
}
