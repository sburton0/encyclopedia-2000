// The Wikipedia language (0.7): the status bar's EN menu, and the small label by an article's title when it's in another
// language than the one chosen. The same choice is in Options › Reading. It changes what comes from Wikipedia (search,
// Browse, random articles, Home, Media, the Timeline); menus and buttons stay in English, and an article already saved keeps its own language.
window.E2KParts = window.E2KParts || {};
E2KParts['language'] = (A) => {
  'use strict';
  const { $, h, store } = A;
  const { announce, applyPrefs, isOffline, reload } = A.fn;

  const btn = $('#lgbtn');
  let pop = null, shown = null;

  // ---------- the choice ----------
  // Called by applyPrefs (after a choice here, OK in Options, or a reset): the button, the title's label, and, if the
  // language changed, a page that depends on it.
  function applyLanguage() {
    const now = E2KLang.chosen();
    btn.querySelector('b').textContent = now.toUpperCase();
    btn.setAttribute('aria-label', `Wikipedia language: ${E2KLang.english(now)}`);
    markLanguage();
    const changed = shown !== null && shown !== now;
    shown = now;
    if (changed && /^(home$|search\/|explore$|gallery$|gallery\/video$|onthisday$)/.test(A.nav.stack[A.nav.idx] || '')) setTimeout(() => reload(), 0);
  }
  // The label by the title of the article on screen.
  function markLanguage() {
    const row = document.querySelector('#view .band.article .trow'), lang = document.querySelector('#view .content.article .text')?.lang;
    if (!row) return;
    row.querySelector('.lgtag')?.remove();
    if (!lang || lang === E2KLang.chosen()) return;
    row.append(h('span', { class: 'lgtag', lang, title: `This article is from the ${E2KLang.english(lang)} Wikipedia`, 'aria-label': `In ${E2KLang.english(lang)}`, role: 'note' }, E2KLang.nameOf(lang)));
  }
  function choose(lang) {
    close();
    if (lang === E2KLang.chosen()) return;
    store.set('wikiLang', lang);
    applyPrefs();
    announce(`Wikipedia language: ${E2KLang.english(lang)}.`);
  }

  // ---------- the status bar menu ----------
  function close() {
    if (!pop) return;
    const had = pop.contains(document.activeElement);
    pop.remove(); pop = null;
    btn.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
    if (had) btn.focus({ preventScroll: true });
  }
  function open() {
    if (pop) return close();
    A.fn.closeNet();
    A.closeReading();
    const now = E2KLang.chosen();
    // Offline mode reads the library, in the library's language, whatever is chosen here.
    const note = isOffline() && A.hasLib ? `You’re in Offline mode, which searches your offline library, in ${E2KLang.english(A.libLang)}.` : 'Articles, search, and pictures. Menus stay in English.';
    pop = h('div', { class: 'readpop lgpop', role: 'menu', 'aria-label': 'Wikipedia language', 'aria-describedby': 'lg-note', onmousedown: (e) => e.stopPropagation() },
      h('div', { class: 'hd', 'aria-hidden': 'true' }, 'Wikipedia language'),
      E2KLang.codes.map((c) => h('div', { class: 'it mi' + (c === now ? ' on' : ''), role: 'menuitemradio', 'aria-checked': String(c === now), tabindex: -1, 'data-lang': c,
        'aria-label': c === 'en' ? 'English' : `${E2KLang.nameOf(c)}, ${E2KLang.english(c)}`, onclick: () => choose(c) },
      h('i', { class: 'rb' }), h('b', { lang: c }, E2KLang.nameOf(c)), h('span', { class: 'c' }, c.toUpperCase()))),
      h('hr'),
      h('p', { class: 'auto', id: 'lg-note' }, note));
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); } else A.menuKeys(pop, e);
    });
    document.body.append(pop);
    btn.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    pop.querySelector('.it.on')?.focus({ preventScroll: true });
    const r = btn.getBoundingClientRect(), pr = pop.getBoundingClientRect();
    pop.style.left = Math.max(6, Math.min(innerWidth - pr.width - 6, r.right - pr.width)) + 'px';
    pop.style.top = (r.top - pr.height - 4) + 'px';
  }
  btn.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); open(); });
  btn.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); open(); } });
  document.addEventListener('mousedown', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  addEventListener('resize', close);
  applyLanguage();

  return { applyLanguage, markLanguage, openLanguage: open, closeLanguage: close };
};
