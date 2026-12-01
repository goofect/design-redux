/* ------------------------------------------------------------------ */
/* Appearance: the look's switch, and where it reaches                 */
/*                                                                     */
/* The look is a handful of classes on a window's body: `dr-active`    */
/* (the master switch) and `dr-region-<name>` for each region it       */
/* covers. Every window gets them — the main one, a popout, the        */
/* settings window — and every one loses them when the plugin unloads. */
/* The plugin's own regions are always covered; Obsidian's only with   */
/* the look on the whole window. With look set to 'theme' the switch   */
/* itself is off and the window is the person's theme, untouched.      */
/* The parts of Obsidian the look hides (the ribbon, the tab bar, the  */
/* status bar, the header buttons, the panes' toolbars) each come back */
/* on their own, by a command: `dr-show-<part>` on the body.           */
/* ------------------------------------------------------------------ */

import { Feature } from './feature.js';
import { OBSIDIAN_REGIONS, REGIONS } from './settings.js';

export const LOOK_CLASS = 'dr-active';
export const regionClass = (name) => `dr-region-${name}`;

/** The parts of Obsidian the look hides that come back each on its own: its key, the command's id and name. */
export const PARTS = [
  ['ribbon', 'toggle-ribbon', 'Toggle ribbon'],
  ['tabs', 'toggle-tab-bar', 'Toggle tab bar'],
  ['status', 'toggle-status-bar', 'Toggle status bar'],
  ['header', 'toggle-header-buttons', 'Toggle header buttons'],
  ['toolbars', 'toggle-pane-toolbars', 'Toggle pane toolbars'],
];
const partClass = (part) => `dr-show-${part}`;
// The plugin's words in the person's monospace font, where they chose it.
const MONO_CLASS = 'dr-mono';

/** The classes a body should carry for these settings. */
export function lookClasses(settings) {
  if (settings.look === 'theme') return [];
  const whole = settings.lookScope === 'window';
  const shown = PARTS.map(([part]) => part).filter((part) => (settings.lookShown || []).includes(part)).map(partClass);
  const mono = settings.font === 'monospace' ? [MONO_CLASS] : [];
  return [LOOK_CLASS].concat(REGIONS.filter((r) => whole || !OBSIDIAN_REGIONS.includes(r)).map(regionClass), shown, mono);
}

export class Appearance extends Feature {
  constructor(plugin) {
    super(plugin);
    this.docs = new Set();
  }

  enable() {
    this.eachWindow((doc) => this.dress(doc), (doc) => this.undress(doc));
  }

  disable() {
    Array.from(this.docs).forEach((doc) => this.undress(doc));
  }

  sync() {
    Array.from(this.docs).forEach((doc) => this.dress(doc));
  }

  /** Puts the look's classes on a window's body (and takes off any that no longer apply). */
  dress(doc) {
    if (!doc || !doc.body) return;
    this.docs.add(doc);
    const want = lookClasses(this.settings);
    allClasses().forEach((cls) => doc.body.classList.toggle(cls, want.includes(cls)));
  }

  undress(doc) {
    if (!doc || !doc.body) return;
    doc.body.classList.remove(...allClasses());
    this.docs.delete(doc);
  }

  /** Brings a hidden part back, or hides it again. */
  async togglePart(part) {
    const shown = new Set(this.settings.lookShown || []);
    if (shown.has(part)) shown.delete(part);
    else shown.add(part);
    this.settings.lookShown = PARTS.map(([p]) => p).filter((p) => shown.has(p));
    await this.plugin.saveSettings();
  }

  actions() {
    const look = () => this.settings.look !== 'theme';
    return [
      { id: 'toggle-look', name: 'Toggle the look', run: async () => { this.settings.look = look() ? 'theme' : 'redux'; await this.plugin.saveSettings(); } },
      ...PARTS.map(([part, id, name]) => ({ id, name, when: look, run: () => this.togglePart(part) })),
    ];
  }
}

const allClasses = () => [LOOK_CLASS, MONO_CLASS].concat(REGIONS.map(regionClass), PARTS.map(([part]) => partClass(part)));
Appearance.title = 'Look';
Appearance.section = 'Look';
