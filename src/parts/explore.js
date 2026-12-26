// Explore: moved out of app.js, which gives it its helpers (see "parts" there).
window.E2KParts = window.E2KParts || {};
E2KParts['explore'] = (A) => {
  'use strict';
  const { h } = A;
  const { bg, setStatus, setIdle, go, reload, openArticle, linkFrom, mount, live, shell, bandBtn, railLink, recentTitles, runCmd } = A.fn;

  // The cards on screen, kept so that coming back to Browse (Back, the location bar, a redraw such as a new theme) shows
  // the same eight articles where they were. Shuffle, or opening Browse afresh (the toolbar, Home), picks new ones.
  // (Choosing another Wikipedia language picks new ones too.)
  let kept = null, keptLang = '', shuffling = false;
  const shuffle = () => { shuffling = true; reload(); };
  const hasPic = (s) => !!s.thumbnail?.source;

  async function viewExplore(token) {
    const pg = shell({
      title: 'Browse the encyclopedia', desc: 'Eight articles chosen at random. Shuffle for more.',
      wide: true, tools: [bandBtn('Shuffle', shuffle, 'shuffle')],
    });
    pg.railIn.append(
      railLink('Today’s featured article', () => runCmd('featured')),
      railLink('Random article', () => go('random')),
      railLink('Picture of the Day', () => go('gallery')),
      railLink('On this day', () => go('onthisday')));
    const recent = recentTitles();
    if (recent.length) pg.railIn.append(h('hr'), h('h4', {}, 'Recently viewed'), ...recent.map((t) => railLink(E2KLang.show(t), () => openArticle(t, linkFrom()), 'sub')));
    const lang = E2KLang.chosen();
    const reuse = kept && keptLang === lang && A.E2K.cameBack() && !shuffling;
    shuffling = false;
    const grid = h('div', { class: 'cards' }, reuse ? [] : Array.from({ length: 8 }, () => h('div', { class: 'card ghost' })));
    pg.text.append(grid);
    const card = (c) => {
      const p = h('p', { class: c.extract ? '' : 'wait' }, c.extract || '');
      c.p = p;
      return h('button', { class: 'card', onclick: () => openArticle(c.ref) },
        h('div', { class: 'ph', style: bg(c.thumb) }),
        h('div', { class: 'b' }, h('b', {}, c.t), c.desc ? h('span', {}, c.desc) : null, p));
    };
    if (reuse) {
      grid.append(...kept.map(card));
      if (!mount(pg.root, token)) return;
      return fillText(kept.filter((c) => !c.extract));   // text that hadn't arrived when Browse was left
    }
    if (!mount(pg.root, token)) return;
    setStatus('Picking articles…', true);
    // Random articles in batches of thirty, in one request each (Wikipedia refuses bursts of single random requests),
    // until there are eight with a picture: Browse shows only articles with one. A batch with no pictures at all means
    // a text-only offline library; then the cards go without, rather than none. Offline, they come from the library.
    const picks = [], seen = new Set();
    for (let tries = 0; tries < 3 && picks.filter(hasPic).length < 8; tries++) {
      let batch = [];
      try { batch = await Wiki.randomMany(tries ? 30 : 20, lang); } catch {}
      if (!live(token)) return;
      for (const s of batch) {
        const t = s.titles?.normalized || s.title;
        if (t && !seen.has(t)) { seen.add(t); picks.push(s); }
      }
      if (!batch.some(hasPic)) break;
    }
    let chosen = picks.filter(hasPic).slice(0, 8);
    if (chosen.length < 8) chosen = chosen.concat(picks.filter((s) => !hasPic(s)).sort((a, b) => !!(b.extract || b.description) - !!(a.extract || a.description)).slice(0, 8 - chosen.length));
    if (!chosen.length) throw new Error('No articles returned');
    const cards = chosen.map((s) => ({ t: s.titles?.normalized || s.title, ref: s.ref || s.titles?.normalized || s.title, desc: s.description || '', extract: s.extract || '', thumb: s.thumbnail?.source || '' }));
    const ghosts = [...grid.children];
    cards.forEach((c, i) => ghosts[i].replaceWith(card(c)));
    ghosts.slice(cards.length).forEach((g) => g.remove());
    kept = cards; keptLang = lang;
    setIdle();
    // The cards show at once; their opening text follows in one more request (and is kept with them).
    await fillText(cards.filter((c) => !c.extract));
  }
  async function fillText(waiting) {
    if (!waiting.length) return;
    const text = await Wiki.openings(waiting.map((c) => c.ref));
    for (const c of waiting) { c.extract = text[c.ref] || ''; c.p.textContent = c.extract; c.p.classList.remove('wait'); }
  }

  return { viewExplore };
};
