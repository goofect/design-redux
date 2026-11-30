// Uses each of a plugin's registration APIs once, in the throwaway vault ci/wdio.conf.mjs
// makes, so the graph shows where in Obsidian each one lands: a view, an extension, a code
// block processor, a post-processor, an editor extension and suggest, a command, a ribbon
// action, a status bar item, a settings tab, a hover source, a URI action, a property type.
const { Plugin, ItemView, PluginSettingTab, Setting, EditorSuggest } = require('obsidian');
const { ViewPlugin } = require('@codemirror/view');

const VIEW = 'graphify-probe-view';

class ProbeView extends ItemView {
  getViewType() { return VIEW; }
  getDisplayText() { return 'Probe'; }
  async onOpen() { this.contentEl.createDiv({ cls: 'graphify-probe', text: 'probe' }); }
}

class ProbeSuggest extends EditorSuggest {
  onTrigger(cursor, editor) {
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    return before.endsWith(';;') ? { start: { line: cursor.line, ch: cursor.ch - 2 }, end: cursor, query: '' } : null;
  }
  getSuggestions() { return ['probe']; }
  renderSuggestion(value, el) { el.setText(value); }
  selectSuggestion() {}
}

class ProbeTab extends PluginSettingTab {
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl).setName('Probe').setDesc('A setting').addToggle((t) => t.setValue(false));
  }
}

module.exports = class GraphifyProbe extends Plugin {
  async onload() {
    this.registerView(VIEW, (leaf) => new ProbeView(leaf));
    this.registerExtensions(['probe'], VIEW);
    this.registerMarkdownCodeBlockProcessor('graphify-probe', (src, el) => el.createDiv({ text: src }));
    this.registerMarkdownPostProcessor(() => {});
    this.registerEditorExtension(ViewPlugin.define(() => ({ update() {} })));
    this.registerEditorSuggest(new ProbeSuggest(this.app));
    this.registerHoverLinkSource('graphify-probe', { display: 'Graphify probe', defaultMod: true });
    this.registerObsidianProtocolHandler('graphify-probe', () => {});
    this.addCommand({ id: 'open', name: 'Open the probe view', callback: () => this.app.workspace.getLeaf('tab').setViewState({ type: VIEW }) });
    this.addRibbonIcon('dice', 'Graphify probe', () => {});
    this.addStatusBarItem().setText('probe');
    this.addSettingTab(new ProbeTab(this.app, this));
    this.registerEvent(this.app.workspace.on('file-menu', (menu) => menu.addItem((i) => i.setTitle('Probe item').setIcon('dice').setSection('action'))));
    const types = this.app.metadataTypeManager;                // internal: a property's type
    if (typeof types?.setType === 'function') types.setType('probe', 'text');
  }
};
