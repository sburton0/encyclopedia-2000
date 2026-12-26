// Reading options (0.6.3): the status bar's Aa Reading menu (page color, font, text size), and dark pages' colors.
// The same choices are in Options › Reading (src/options.js), which also offers Automatic for the page.
window.E2KParts = window.E2KParts || {};
E2KParts['reading'] = (A) => {
  'use strict';
  const { $, h, store } = A;
  const { announce, setFontScale, applyPrefs } = A.fn;

  const PAGES = [['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']];
  const FONTS = [['serif', 'Classic serif', 'Georgia'], ['sans', 'Clean sans-serif', 'Segoe UI'], ['hyper', 'Easy to read', 'Atkinson Hyperlegible: clear, distinct letters']];
  const PAGE_NAMES = { light: 'Light', sepia: 'Sepia', dark: 'Dark', auto: 'Automatic' };

  // ---------- dark pages: Wikipedia's own colors ----------
  // Light backgrounds that come with an article (table cells, infobox headers, highlights) become a dark color of the
  // same hue; colors that mean something keep theirs. Then each piece of text with a color of its own is checked against
  // what's really behind it, and given a light or a dark color if it would be hard to read. Worked out once per article,
  // the first time it's shown dark; the colors are kept in --dk-bg and --dk-fg, which reading.css uses only while the
  // page is dark.
  const parse = (c) => { const m = /rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/.exec(c); return m && { r: m[1] / 255, g: m[2] / 255, b: m[3] / 255, a: m[4] == null ? 1 : +m[4] }; };
  const lum = ({ r, g, b }) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Contrast as WCAG measures it (4.5:1 is the usual minimum for text).
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const relLum = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const contrast = (a, b) => { const x = relLum(a), y = relLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  function hsl({ r, g, b }) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return { h: 0, s: 0, l };
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: hh * 60, s, l };
  }
  function rgbOf(h, s, l) {
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return { r: f(0), g: f(8), b: f(4) };
  }
  const css = ({ r, g, b }) => `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
  const darkBg = (c) => { const { h: hh, s, l } = hsl(c); return rgbOf(hh, s * 0.55, 0.1 + (1 - l) * 0.55); };
  const lightFg = (c) => { const { h: hh, s } = hsl(c); return rgbOf(hh, s * 0.6, 0.84); };
  const DARK_TEXT = { r: 17 / 255, g: 17 / 255, b: 17 / 255 };
  const DARK_LINK = { r: 11 / 255, g: 58 / 255, b: 140 / 255 };
  function adaptColors(text) {
    if (!text || text.dataset.dkDone || document.documentElement.dataset.page !== 'dark') return 0;
    text.dataset.dkDone = '1';
    const page = parse(getComputedStyle(text.closest('.content') || document.body).backgroundColor) || { r: 0.1, g: 0.12, b: 0.15 };
    const behind = new Map();   // element → the color it shows behind its text, once it's decided
    const backOf = (el) => { for (let e = el; e && e !== text; e = e.parentElement) if (behind.has(e)) return behind.get(e); return page; };
    let n = 0;
    // Only what can carry a color of its own: an inline style or bgcolor, or anything in a table or a styled box.
    for (const el of text.querySelectorAll('[style], [bgcolor], table *, [class*="box"], [class*="highlight"]')) {
      if (el.tagName === 'IMG' || el.closest('.mwe-math-element')) continue;
      const cs = getComputedStyle(el);
      const bg = parse(cs.backgroundColor), fg = parse(cs.color);
      const marks = [];
      if (bg && bg.a > 0.5) {
        const { s, l } = hsl(bg);
        // A color that means something stays as it is: a strong color (a Tube line's Yellow, a party's color), or a
        // swatch, which Wikipedia marks so Windows' contrast themes keep its color too (forced-color-adjust: none, as in
        // Web colors and map keys). Pale tints, even in empty cells, are only decoration, and become dark.
        // (Our own boxes, such as pictures' frames and header cells, are dark already in reading.css.)
        const swatch = cs.forcedColorAdjust === 'none' || /forced-color-adjust\s*:\s*none/.test(el.getAttribute('style') || '');
        if (lum(bg) > 0.45 && !swatch && !(s >= 0.25 && l < 0.78)) {
          const d = darkBg(bg);
          el.style.setProperty('--dk-bg', css(d)); marks.push('bg'); n++;
          behind.set(el, d);
        } else {
          if (lum(bg) > 0.45) marks.push('keep');
          behind.set(el, bg);
        }
      }
      // Text with a color of its own (or on a color of its own): readable against what's behind it, or changed.
      if (fg && (marks.length || el.hasAttribute('style') || el.hasAttribute('color') || lum(fg) < 0.55)) {
        const back = backOf(el);
        if (contrast(fg, back) < 4.5) {
          const light = lightFg(fg);
          const dark = el.closest('a') ? DARK_LINK : DARK_TEXT;
          const pick = contrast(light, back) >= contrast(dark, back) ? light : dark;
          el.style.setProperty('--dk-fg', css(pick)); marks.push('fg');
        }
      }
      if (marks.length) el.dataset.dk = marks.join(' ');
    }
    return n;
  }
  const adaptShown = () => document.querySelectorAll('#view .text').forEach((t) => adaptColors(t));

  // ---------- the page color ----------
  // 'auto' follows the computer's dark mode, and changes with it.
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const pageColor = () => { const p = store.get('readingPage', 'light'); return p === 'auto' ? (dark.matches ? 'dark' : 'light') : PAGE_NAMES[p] ? p : 'light'; };
  function applyPage() {
    document.documentElement.dataset.page = pageColor();
    adaptShown();
  }
  dark.addEventListener('change', () => { if (store.get('readingPage', 'light') === 'auto') applyPage(); });
  applyPage();

  // ---------- the status bar menu ----------
  const btn = $('#rdbtn');
  let pop = null;
  function close() {
    if (!pop) return;
    const had = pop.contains(document.activeElement);
    pop.remove(); pop = null;
    btn.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
    if (had) btn.focus({ preventScroll: true });
  }
  function setPage(p) {
    store.set('readingPage', p);
    applyPage();
    announce(`${PAGE_NAMES[p]} page.`);
    draw();
  }
  function setFont(f) {
    store.set('articleFont', f);
    applyPrefs();
    announce(`${FONTS.find(([k]) => k === f)[1]} font.`);
    draw();
  }
  function setSize(s) {
    setFontScale(s);
    const now = store.get('fontScale', 1);
    announce(`Text size ${Math.round(now * 100)} percent${now >= 1.5 ? ', the largest' : now <= 0.8 ? ', the smallest' : ''}.`);
    draw();
  }
  // Redraws the open menu in place (after a choice), keeping the focus on the same item.
  function draw() {
    if (!pop) return;
    const at = [...pop.querySelectorAll('.mi')].indexOf(document.activeElement);
    const next = build();
    pop.replaceChildren(...next.childNodes);
    if (at >= 0) {
      pop.querySelectorAll('.mi')[at]?.focus({ preventScroll: true });
    }
    place();
  }
  // Just above the button, inside the window.
  function place() {
    const r = btn.getBoundingClientRect(), pr = pop.getBoundingClientRect();
    pop.style.left = Math.max(6, Math.min(innerWidth - pr.width - 6, r.right - pr.width)) + 'px';
    pop.style.top = (r.top - pr.height - 4) + 'px';
  }
  function build() {
    const page = store.get('readingPage', 'light'), shown = pageColor(), font = store.get('articleFont', 'serif'), size = store.get('fontScale', 1);
    const radio = (on, cls, label, onpick, kids) => h('div', { class: 'mi ' + cls + (on ? ' on' : ''), role: 'menuitemradio', 'aria-checked': String(on), 'aria-label': label, tabindex: -1, onclick: onpick }, kids);
    // At a limit a size button is greyed out but stays in the menu (read as unavailable), so the keyboard focus can stay on it.
    const sizeBtn = (cls, label, title, s, off) => h('button', { class: 'mi ' + cls, role: 'menuitem', tabindex: -1, title, 'aria-label': title, 'aria-disabled': String(off), onclick: () => { if (!off) setSize(s); } }, label);
    return h('div', {},
      h('div', { class: 'hd', 'aria-hidden': 'true' }, 'Reading options'),
      h('div', { class: 'grp', role: 'group', 'aria-label': 'Page', ...(page === 'auto' ? { 'aria-describedby': 'rd-auto' } : {}) }, h('div', { class: 'lbl', 'aria-hidden': 'true' }, 'Page'),
        h('div', { class: 'sw' }, PAGES.map(([k, n]) => radio(page !== 'auto' && k === page, k, `${n} page`, () => setPage(k), [h('span', { class: 'chip', 'aria-hidden': 'true' }, 'Aa'), n]))),
        page === 'auto' ? h('p', { class: 'auto', id: 'rd-auto' }, `Automatic (in Options): ${PAGE_NAMES[shown].toLowerCase()} now, following your computer’s setting. Pick one to choose it yourself.`) : null),
      h('hr'),
      h('div', { class: 'grp', role: 'group', 'aria-label': 'Font' }, h('div', { class: 'lbl', 'aria-hidden': 'true' }, 'Font'),
        FONTS.map(([k, n, s]) => radio(k === font, 'it f-' + k, `${n}, ${s}`, () => setFont(k), [h('i', { class: 'rb' }), h('span', {}, h('b', {}, n), h('span', { class: 's' }, s))]))),
      h('hr'),
      h('div', { class: 'grp', role: 'group', 'aria-label': 'Text size' }, h('div', { class: 'lbl', 'aria-hidden': 'true' }, 'Text size'),
        h('div', { class: 'size' },
          sizeBtn('sm', 'A−', `Smaller text (${A.keyText('Ctrl+-')})`, size - 0.1, size <= 0.8),
          h('output', { 'aria-hidden': 'true' }, Math.round(size * 100) + '%'),
          sizeBtn('', 'A+', `Larger text (${A.keyText('Ctrl+=')})`, size + 0.1, size >= 1.5),
          sizeBtn('reset', 'Reset', 'Normal text size', 1, size === 1))),
      h('hr'),
      h('div', { class: 'lnk mi', role: 'menuitem', tabindex: -1, onclick: () => { close(); E2KOptions.open(A.E2K, 'Reading'); } }, 'More reading options…', h('span', { class: 'k', 'aria-hidden': 'true' }, A.MAC ? 'Settings' : 'Tools › Options')));
  }
  function open() {
    if (pop) return close();
    A.fn.closeNet();
    A.closeLanguage?.();
    pop = h('div', { class: 'readpop', role: 'menu', 'aria-label': 'Reading options', onmousedown: (e) => e.stopPropagation() });
    pop.replaceChildren(...build().childNodes);
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); return; }
      // Up and Down go through every item; Left and Right also go along the swatches and the size buttons.
      const list = [...pop.querySelectorAll('.mi')], i = list.indexOf(document.activeElement);
      const to = (j) => list[(j + list.length) % list.length]?.focus();
      if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && document.activeElement?.closest('.sw, .size'))) to(i + 1);
      else if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && document.activeElement?.closest('.sw, .size'))) to(i < 0 ? -1 : i - 1);
      else if (e.key === 'Home') to(0);
      else if (e.key === 'End') to(-1);
      else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) list[i].click();
      else return;
      e.preventDefault(); e.stopPropagation();
    });
    document.body.append(pop);
    btn.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    (pop.querySelector('.sw .mi.on') || pop.querySelector('.mi'))?.focus({ preventScroll: true });
    place();
  }
  btn.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); open(); });
  btn.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); open(); } });
  document.addEventListener('mousedown', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  addEventListener('resize', close);

  return { adaptColors, applyPage, pageColor, openReading: open, closeReading: close, refreshReading: draw };
};
