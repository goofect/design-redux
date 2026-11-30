/*
 * HTML in a note, past adding it: the element round the cursor found, taken
 * off and changed, its values selected; and the parts built on it.
 */
const assert = require('assert');
const { load, world, suite, settle, front } = require('./harness.js');
const { editor } = require('./editor.js');

const dr = load();
const check = suite('html');
const feature = (w, name) => w.plugin.features.find((f) => f.constructor.name === name);

(async () => {
  await check('the element round a place in the text is the innermost written there; code and a label are passed over', () => {
    const text = 'A <span style="color: red">red <b>bold</b></span> word `<i>not</i>`';
    const at = (i) => { const el = dr.htmlAt(text, i); return el && el.name; };
    assert.strictEqual(at(text.indexOf('red <')), 'span');
    assert.strictEqual(at(text.indexOf('bold')), 'b');
    assert.strictEqual(at(text.indexOf('not')), null);
    assert.strictEqual(at(0), null);
    const fold = '<details>\n<summary>Proof</summary>\n\nBy cases.\n\n</details>';
    assert.strictEqual(dr.htmlAt(fold, fold.indexOf('Proof')).name, 'details');
    assert.strictEqual(dr.htmlAt('<br> and <img src="x.png">', 1).name, 'br');
  });

  await check('taken off, an element keeps its words: a block its Markdown, a label a line of its own, an annotation dropped', () => {
    const off = (text, word) => dr.takeOff(text, dr.htmlAt(text, text.indexOf(word))).text;
    assert.strictEqual(off('Say <span style="color: red">it **loud**</span> now', 'loud'), 'Say it **loud** now');
    assert.strictEqual(off('Top\n\n<div style="columns: 2">\n\n- one\n- two\n\n</div>\n\nEnd', 'one'), 'Top\n\n- one\n- two\n\nEnd');
    assert.strictEqual(off('<details>\n<summary>Proof</summary>\n\nBy cases.\n\n</details>', 'cases'), 'Proof\n\nBy cases.');
    assert.strictEqual(off('<fieldset>\n<legend>Title</legend>\n\nText\n\n</fieldset>', 'Text'), 'Title\n\nText');
    assert.strictEqual(off('<figure>\n\n![[A.png]]\n\n<figcaption>A view</figcaption>\n\n</figure>', 'A.png'), '![[A.png]]\n\nA view');
    assert.strictEqual(off('<ruby>Words<rt>Said</rt></ruby>', 'Words'), 'Words');
    assert.strictEqual(off('Line<br>next', 'br') , 'Linenext');
  });

  await check('an element\'s values are a style\'s values one by one, then the other attributes\' whole', () => {
    const text = '<div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 1em" title="Grid">';
    const el = { from: 0, openTo: text.length };
    assert.deepStrictEqual(dr.htmlValues(text, el).map(([a, b]) => text.slice(a, b)), ['grid', 'repeat(3, 1fr)', '1em', 'Grid']);
    const bar = '<progress value=3 max="10"></progress>';
    assert.deepStrictEqual(dr.htmlValues(bar, { from: 0, openTo: bar.indexOf('>') + 1 }).map(([a, b]) => bar.slice(a, b)), ['3', '10']);
  });

  await check('in the editor: the HTML round the cursor taken off, changed for another part round the same words, its values selected in turn; offered only in HTML', async () => {
    const w = await world({ 'A.md': 'x' });
    const html = feature(w, 'NoteHtml');
    const act = (id) => html.actions().find((a) => a.id === id);
    const plain = editor('No HTML here', { line: 0, ch: 3 });
    assert.strictEqual(act('take-html-off').when({ editor: plain }), false);

    const box = editor('Top\n\n<div style="border: 1px solid; padding: 1em">\n\nIn a box\n\n</div>\n\nEnd', { line: 4, ch: 2 });
    assert.strictEqual(act('change-html').when({ editor: box }), true);
    act('select-html-value').run({ editor: box });
    assert.strictEqual(box.getSelection(), '1px solid');
    act('select-html-value').run({ editor: box });
    assert.strictEqual(box.getSelection(), '1em');
    act('select-html-value').run({ editor: box });
    assert.strictEqual(box.getSelection(), '1px solid');

    box.setCursor({ line: 4, ch: 2 });
    const done = act('change-html').run({ editor: box });
    await settle();
    const m = front();
    assert.ok(m.getItems().every((p) => dr.isBlockHtml(p.markup)), 'a block is offered blocks');
    m.pick(m.getItems().find((p) => p.name === 'Text on a shaded ground'));
    await done;
    assert.strictEqual(box.getValue(), 'Top\n\n<div style="background: rgb(128 128 128 / 15%); padding: 1em">\n\nIn a box\n\n</div>\n\nEnd');
    assert.strictEqual(box.getSelection(), 'rgb(128 128 128 / 15%)');

    box.setCursor({ line: 4, ch: 2 });
    act('take-html-off').run({ editor: box });
    assert.strictEqual(box.getValue(), 'Top\n\nIn a box\n\nEnd');
    assert.strictEqual(box.getSelection(), 'In a box');
  });

  check.done();
})();
