/* ------------------------------------------------------------------ */
/* Files: made, moved, put back; and a folder's own note               */
/*                                                                     */
/* A folder note is the note inside a folder that has the folder's    */
/* name. It is left out of the folder's list, and when the folder is   */
/* renamed its note is renamed with it.                                */
/* ------------------------------------------------------------------ */

import { Notice, TFile, TFolder, normalizePath } from 'obsidian';
import { offerUndo } from './notes.js';

/** A name someone typed, made one name in its folder: no slash, backslash or colon, and not only dots (".." would lead out of the folder). Empty when nothing is left. */
export function cleanName(name) {
  const clean = String(name || '').replace(/[\\/:]/g, ' ').trim();
  return /^\.*$/.test(clean) ? '' : clean;
}

/**
 * Runs a change to the vault. When it fails: the console says what could not be done, the
 * person is told `notice` (when there is one), and `failed` comes back in place of the result.
 */
async function attempt(what, notice, failed, change) {
  try {
    return await change();
  } catch (err) {
    console.error(`Design Redux: could not ${what}`, err);
    if (notice) new Notice(notice);
    return failed;
  }
}

export class Files {
  constructor(plugin) {
    this.plugin = plugin;
  }

  get app() {
    return this.plugin.app;
  }

  /** A path in a folder (or a folder's path) that nothing has yet: "Untitled.md", "Untitled 1.md", … */
  freePath(folder, base, ext) {
    const at = typeof folder === 'string' ? folder : folder ? folder.path : '';
    const dir = !at || at === '/' ? '' : `${at}/`;
    const name = cleanName(base) || 'Untitled';
    const make = (n) => normalizePath(`${dir}${n ? `${name} ${n}` : name}${ext ? `.${ext}` : ''}`);
    let n = 0;
    while (this.app.vault.getAbstractFileByPath(make(n))) n++;
    return make(n);
  }

  /** A new, empty note in a folder, opened to be named. */
  newNote(folder, name) {
    return attempt('create the note', 'Could not create the note.', null, async () => {
      const file = await this.app.vault.create(this.freePath(folder, name || 'Untitled', 'md'), '');
      await this.app.workspace.getLeaf(false).openFile(file, name ? { active: true } : { active: true, eState: { rename: 'all' } });
      return file;
    });
  }

  newFolder(folder, name) {
    return attempt('create the folder', 'Could not create the folder.', null, () => this.app.vault.createFolder(this.freePath(folder, name || 'Untitled', '')));
  }

  /** A folder's own note, or null. */
  folderNote(folder) {
    if (!folder || folder.path === '/') return null;
    return this.app.vault.getFileByPath(`${folder.path}/${folder.name}.md`);
  }

  isFolderNote(file) {
    return file instanceof TFile && !!file.parent && this.folderNote(file.parent) === file;
  }

  /** After a folder was renamed: its note, still under the old name, takes the new one. */
  async followFolderRename(folder, oldPath) {
    if (!(folder instanceof TFolder)) return;
    const oldName = oldPath.split('/').pop();
    if (oldName === folder.name) return;
    const note = this.app.vault.getFileByPath(`${folder.path}/${oldName}.md`);
    const target = normalizePath(`${folder.path}/${folder.name}.md`);
    if (!note || this.app.vault.getAbstractFileByPath(target)) return;
    await attempt('rename the folder note', null, undefined, () => this.app.fileManager.renameFile(note, target));
  }

  /**
   * Moves a file or folder into a folder, under a free name there. Returns
   * the path it came from, or false when it did not move. `announce` offers
   * to put it back.
   */
  async move(file, folderPath, opts = {}) {
    const dir = !folderPath || folderPath === '/' ? '' : folderPath;
    const current = file.parent ? file.parent.path : '/';
    if (current === (dir || '/')) return false;
    const isFolder = file instanceof TFolder;
    if (isFolder && (dir === file.path || dir.startsWith(`${file.path}/`))) return false;
    const from = file.path;
    const target = this.freePath(dir, isFolder ? file.name : file.basename, isFolder ? '' : file.extension);
    const moved = await attempt('move the file', `Could not move “${file.name}”.`, false, async () => {
      await this.app.fileManager.renameFile(file, target);
      return true;
    });
    if (!moved) return false;
    if (opts.announce) {
      const name = file instanceof TFile ? file.basename : file.name;
      offerUndo(this.plugin, `Moved “${name}” to ${dir ? dir.split('/').pop() : 'the vault'}.`, () => this.putBack(file, from));
    }
    return from;
  }

  /** Puts a moved file back where it was, if it is still there to move and the place is still free. */
  async putBack(entry, oldPath) {
    if (this.app.vault.getAbstractFileByPath(entry.path) !== entry) {
      new Notice(`“${entry.name}” isn’t there any more, so it can’t go back.`);
      return false;
    }
    if (this.app.vault.getAbstractFileByPath(oldPath)) {
      new Notice(`Something else is at ${oldPath} now.`);
      return false;
    }
    return attempt('put the file back', null, false, async () => {
      await this.app.fileManager.renameFile(entry, oldPath);
      return true;
    });
  }

  /** Renames a file or folder in place. Returns whether it did. */
  async rename(entry, name) {
    const clean = cleanName(name);
    if (!clean) return false;
    const dir = entry.parent && entry.parent.path !== '/' ? `${entry.parent.path}/` : '';
    const target = normalizePath(`${dir}${clean}${entry instanceof TFile ? `.${entry.extension}` : ''}`);
    if (target === entry.path) return false;
    if (this.app.vault.getAbstractFileByPath(target)) {
      new Notice(`There is already a “${clean}” here.`);
      return false;
    }
    return attempt('rename', `Could not rename “${entry.name}”.`, false, async () => {
      await this.app.fileManager.renameFile(entry, target);
      return true;
    });
  }

  /** Sends a file or folder to the bin the person chose in Obsidian's settings. */
  trash(entry) {
    return attempt('delete', `Could not delete “${entry.name}”.`, false, async () => {
      if (typeof this.app.fileManager.trashFile === 'function') await this.app.fileManager.trashFile(entry);
      else await this.app.vault.trash(entry, true);
      return true;
    });
  }
}
