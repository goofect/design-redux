// What a person needs of the plugin's own controls, measured on screen (WCAG 2.2, what a machine can check):
// every control has a name (4.1.2), a control drawn as a button can be reached by the keys (2.1.1), and every
// control is at least 24 by 24, or far enough from the others that a 24 circle round it touches none (2.5.8).
// Text and colour are held elsewhere: the palette's contrast by tests/contrast.js, the focus outline by the tokens.

/** Runs inside Obsidian: the plugin's visible controls that fall short, each with what it lacks. */
export function auditAccess() {
  const CONTROL = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="treeitem"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"], [tabindex]:not([tabindex="-1"])';
  // The plugin's own: under an element with a dr- class of its own drawing, not one the look puts on Obsidian's.
  const owned = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if ([...n.classList].some((c) => c.startsWith('dr-') && !c.startsWith('dr-region-') && c !== 'dr-active')) return true;
    }
    return false;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden], [inert], [aria-hidden="true"]');
  };
  const nameOf = (el) => {
    const by = el.getAttribute('aria-labelledby');
    const labelled = by ? by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent || '').join(' ') : '';
    const label = el.labels && [...el.labels].map((l) => l.textContent).join(' ');
    return (el.getAttribute('aria-label') || labelled || label || el.getAttribute('title') || el.getAttribute('placeholder') || el.textContent || el.value || '').trim();
  };
  const native = (el) => /^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName);
  const what = (el) => `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''} "${nameOf(el).slice(0, 30)}" (${[...el.classList].join('.')})`;
  // A link inside a sentence of the person's text sizes with the text, and 2.5.8 leaves it out.
  const inline = (el) => el.tagName === 'A' && getComputedStyle(el).display === 'inline' && (el.parentElement?.textContent || '').trim() !== el.textContent.trim();

  const controls = [...document.querySelectorAll(CONTROL)].filter((el) => owned(el) && shown(el));
  const boxes = controls.map((el) => el.getBoundingClientRect());
  const wrong = [];
  controls.forEach((el, i) => {
    if (!nameOf(el)) wrong.push(`${what(el)} has no name`);
    if (!native(el) && el.getAttribute('role') !== 'treeitem' && !(el.tabIndex >= 0)) wrong.push(`${what(el)} is a control the keys can't reach`);
    const r = boxes[i];
    if ((r.width >= 24 && r.height >= 24) || inline(el)) return;
    // Undersized: a 24 circle on its centre must meet no other control, nor another undersized one's circle.
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const near = boxes.findIndex((o, j) => {
      if (j === i || controls[j].contains(el) || el.contains(controls[j])) return false;
      const dx = Math.max(o.left - cx, 0, cx - o.right);
      const dy = Math.max(o.top - cy, 0, cy - o.bottom);
      if (Math.hypot(dx, dy) < 12) return true;
      const small = o.width < 24 || o.height < 24;
      return small && Math.hypot(o.left + o.width / 2 - cx, o.top + o.height / 2 - cy) < 24;
    });
    if (near >= 0) wrong.push(`${what(el)} is ${Math.round(r.width)}×${Math.round(r.height)}, within 24 of ${what(controls[near])}`);
  });
  return { checked: controls.length, wrong };
}

/** Runs inside Obsidian, after axe-core is loaded into it (`loadAxe`): axe's findings on the plugin's own elements.
 * Contrast is left to tests/contrast.js, which measures the palette itself; findings on Obsidian's own DOM
 * (its landmarks, its page heading) are Obsidian's. */
export async function auditAxe() {
  const owned = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if ([...n.classList].some((c) => c.startsWith('dr-') && !c.startsWith('dr-region-') && c !== 'dr-active')) return true;
    }
    return false;
  };
  const got = await window.axe.run(document, { rules: { 'color-contrast': { enabled: false } }, resultTypes: ['violations'] });
  const wrong = [];
  got.violations.forEach((v) => v.nodes.forEach((n) => {
    const el = document.querySelector(n.target.join(' '));
    if (el && owned(el)) wrong.push(`${v.id} (${v.impact}): ${n.target.join(' ')}: ${n.failureSummary.replace(/\s+/g, ' ').slice(0, 160)}`);
  }));
  return { rules: got.passes.length + got.violations.length, wrong };
}

/** Loads axe-core into the app's window once. */
export async function loadAxe(browser) {
  const { createRequire } = await import('node:module');
  const fs = await import('node:fs');
  const source = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  await browser.execute((src) => {
    if (window.axe) return;
    const s = document.createElement('script');
    s.textContent = src;
    document.head.appendChild(s);
    s.remove();
  }, source);
}
