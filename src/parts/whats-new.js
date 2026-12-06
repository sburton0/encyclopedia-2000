// What's new: moved out of app.js, which gives it its helpers (see "parts" there).
window.E2KParts = window.E2KParts || {};
E2KParts['whats-new'] = (A) => {
  'use strict';
  const { h, store } = A;
  const { setIdle, dialog } = A.fn;

  // Shown once after updating to a release with new features (0.6, 0.6.3, and so on), and any time from Help › What's New.
  // New installs skip it, and bug-fix releases don't change it.
  const WHATS_NEW = {
    version: '0.6.3',
    name: '0.6.3 Beta',
    // Three features, each with a close-up picture (whatsnew/, 480×300, shown at half size so they're sharp on
    // high-DPI screens; made from the real app, see mockups/reading/), then the rest in a short list.
    // "[Aa Reading]" in a line is drawn as the status bar's button looks.
    pictures: [
      ['whatsnew/dark.jpg', 'An article on a dark page, with a diagram on its light card', 'Dark and sepia pages', 'Read in light, sepia, or dark. The rest of the window keeps your theme.'],
      ['whatsnew/reading.jpg', 'The Reading options menu', 'Reading options', 'Click [Aa Reading] in the status bar to change the page, font, or text size.'],
      ['whatsnew/font.jpg', 'An article in Atkinson Hyperlegible', 'An easy-to-read font', 'Atkinson Hyperlegible joins Georgia and Segoe UI, with clear, distinct letters.'],
    ],
    also: ['Dark and sepia pages print on white, as before.', `The same choices are in ${A.MAC ? 'Settings' : 'Tools › Options'} › Reading, with Automatic, which follows your computer’s dark mode.`],
  };
  const RELEASES_URL = 'https://github.com/sburton0/encyclopedia-2000/releases/latest';
  // The version's release: '0.6.3-beta' is 0.6.3, and '0.6.0-beta' is 0.6 (as WHATS_NEW.version writes it).
  const releaseOf = (v) => (v || '').split('-')[0].replace(/\.0$/, '');
  // (A screen reader reads just "Reading": the Aa and the triangle are only how it looks.)
  const statusChip = () => h('span', { class: 'sbchip' }, h('span', { class: 'aa', 'aria-hidden': 'true' }, 'A', h('i', {}, 'a')), 'Reading', h('span', { class: 'caret', 'aria-hidden': 'true' }, '▴'));
  const line = (t) => t.split('[Aa Reading]').flatMap((part, i) => (i ? [statusChip(), part] : [part]));
  function whatsNew() {
    if (document.querySelector('.dialog.whatsnew')) return;
    dialog('What’s New', `What’s new in version ${WHATS_NEW.name}`, [
      h('div', { class: 'wnpics' }, WHATS_NEW.pictures.map(([src, alt, name, text]) =>
        h('figure', {}, h('img', { src, alt }), h('figcaption', {}, h('b', {}, name), h('span', {}, ...line(text)))))),
      h('div', { class: 'wnalso' }, h('b', {}, 'Also new'), h('ul', {}, WHATS_NEW.also.map((t) => h('li', {}, t)))),
    ], [['See All Changes…', () => { window.e2k.openExternal(RELEASES_URL); setIdle('Opened in your web browser'); }], ['Close', null, true]]);
    document.querySelector('.overlay:last-child .dialog').classList.add('whatsnew');
  }
  async function maybeWhatsNew() {
    const { version } = await window.e2k.appInfo().catch(() => ({}));
    if (releaseOf(version) !== WHATS_NEW.version || store.get('whatsNewSeen', '') === WHATS_NEW.version) return;
    store.set('whatsNewSeen', WHATS_NEW.version);
    if (!A.firstRun) setTimeout(whatsNew, 1200);
  }

  return { whatsNew, maybeWhatsNew, releaseOf };
};
