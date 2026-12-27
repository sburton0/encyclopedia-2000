// The first offline library, step by step: language, how much, where, and the download. It opens in place of the Offline
// Library window (library-ui.js) while there's no library, and comes back to the download if it's closed meanwhile.
// With a library, that window's "Guide me step by step…" opens it: then it says which library the new one replaces.
window.E2KLibrarySetup = (() => {
  const STEPS = ['Language', 'Articles', 'Folder', 'Download'];

  function open(api, st, { openFile = false } = {}) {
    const { h, svg } = api, L = window.e2k.library;
    const { size, showPath, set, show, able, ALL, packFor, hasTest, langOptions, problem, progress, meter, askCancel, openLibFile, begin } = E2KLibrary.kit;
    const had = st.current, was = had && st.packs.find((p) => p.id === had.pack);   // the library there already, if any
    const sel = { lang: E2KLang.chosen(), kind: was && was.kind !== 'test' ? was.kind : 'top', pics: was ? was.pics : true };
    // The one chosen is the one there, with nothing newer to download.
    const mine = () => !!st.current && packFor(st, sel)?.id === st.current.pack && !st.update;
    let step = 0, fill = () => {}, primary = null, busy = false;
    let catalogErr = '', err = '';   // Kiwix couldn't be reached; anything else that went wrong on this step

    const art = svg('svg', { viewBox: '0 0 230 600', preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': 'true' });
    E2KThemes.railArt(art);
    const list = h('ol', { class: 'steps' }), page = h('div', { class: 'pg' }), foot = h('div', { class: 'df' });
    const box = h('div', { class: 'dialog wz', role: 'dialog', 'aria-label': 'Offline Library' },
      h('div', { class: 'dt' }, h('img', { src: 'icon-small.svg', alt: '' }), 'Offline Library'),
      h('div', { class: 'main' }, h('div', { class: 'side' }, art, list), page, foot));
    const ov = h('div', { class: 'overlay' }, box);
    const close = () => ov.remove();

    const button = (text, onclick, cls = '') => h('button', { class: 'go' + (cls ? ' ' + cls : ''), onclick }, text);
    const link = (text, onclick) => h('button', { class: 'lnkb', onclick }, text);
    const kiwix = () => h('p', { class: 'soft foot' }, 'Library files come from ', h('b', {}, 'Kiwix'), ', a nonprofit. ', link('♥ Support Kiwix', () => window.e2k.openExternal('https://donate.kiwix.org/')));
    const label = () => progress(st)?.label || st.current?.label || packFor(st, sel)?.label || '';

    // Each page: its contents, its buttons, and fill(), which updates it in place.
    const PAGES = {
      1() {
        const lang = h('select', { id: 'wz-lang', onchange: () => { sel.lang = lang.value; if (sel.kind === 'test' && !hasTest(st, sel.lang)) sel.kind = 'top'; load(); } }, langOptions(h, sel.lang));
        const bad = h('p', { class: 'why', role: 'alert' });
        fill = () => { set(bad, err); show(bad, !!err); };
        primary = button('Next ›', () => go(2), 'primary');
        return [[h('h2', {}, had ? 'Choose another library' : 'Take Wikipedia offline'),
          h('p', {}, had ? `You have ${had.label}. A new library replaces it once it has downloaded.` : 'Download a library to this computer, and you can read, search, and explore without the internet.'),
          h('label', { class: 'lab', for: 'wz-lang' }, 'Which language would you like?'), lang, bad,
          h('p', { class: 'soft foot' }, 'Already have a library file from Kiwix? ', link('Use my file…', () => useFile()))],
        [Object.assign(button('‹ Back'), { disabled: true }), primary, button('Cancel', close)]];
      },
      2() {
        const opt = (kind, name) => {
          const input = h('input', { type: 'radio', name: 'wzkind', value: kind, onchange: () => { sel.kind = kind; fill(); } }), d = h('span'), z = h('span', { class: 'z' });
          return { kind, input, d, z, row: h('label', { class: 'o' }, input, h('span', {}, h('b', {}, name), d), z) };
        };
        const opts = [opt('top', 'Essentials (recommended)'), opt('all', 'Everything'), ...(hasTest(st, sel.lang) ? [opt('test', 'Test')] : [])];
        const pics = h('input', { type: 'checkbox', checked: sel.pics, onchange: () => { sel.pics = pics.checked; fill(); } }), without = h('span', { class: 'soft' });
        const bad = h('p', { class: 'why', role: 'alert' }), msg = h('span'), note = h('p', { class: 'soft foot' });
        bad.append(msg, ' ', link('Try again', () => load()));
        primary = button('Next ›', () => go(3), 'primary');
        fill = () => {
          for (const o of opts) {
            const p = packFor(st, sel, { kind: o.kind });
            o.input.checked = sel.kind === o.kind;
            o.row.classList.toggle('on', sel.kind === o.kind);
            set(o.d, o.kind === 'top' ? 'The most important articles. Enough for most people.' : o.kind === 'all' ? `All ${ALL[sel.lang]} articles. A long download.` : 'A small library for testing.');
            set(o.z, p?.size ? size(p.size) : '');
          }
          const bare = packFor(st, sel, { pics: false });
          set(without, sel.kind !== 'test' && bare?.size ? `(${size(bare.size)} without them)` : '');
          able(pics, sel.kind !== 'test');
          const ready = !!packFor(st, sel)?.url;
          set(msg, ready ? '' : catalogErr); show(bad, !ready && !!catalogErr); show(note, ready || !catalogErr);
          set(note, mine() ? `${st.current.label} is the library you have now. Choose another to go on.` : 'You can change to a different library at any time.');
          able(primary, ready && !mine());
        };
        return [[h('h2', {}, 'How much would you like?'), h('div', { role: 'radiogroup', 'aria-label': 'How much would you like?' }, opts.map((o) => o.row)),
          h('label', { class: 'im' }, pics, h('span', {}, 'Include images ', without)), bad, note],
        [button('‹ Back', () => go(1)), primary, button('Cancel', close)]];
      },
      3() {
        const code = h('code'), room = h('p', { class: 'soft' }), bad = h('p', { class: 'why', role: 'alert' }), portable = h('p', { class: 'soft' }, 'This portable copy can’t save to its own folder, so the library goes on this computer.');
        const name = h('b'), gb = h('b');
        // (Change… would move the library that's there. The Offline Library window does that.)
        const old = had ? [h('span', {}, 'Replaces'), h('b', {}, `${had.label} (${size(had.size)})`)] : [];
        const change = button('Change…', async () => { const r = await L.chooseDir(); err = r.error || ''; update(r); });
        primary = button('Download', start, 'primary');
        fill = () => {
          const p = packFor(st, sel), no = err || (p ? problem(st, p) : '');
          showPath(code, st.dir, st.home);
          set(room, st.free ? `${size(st.free)} free. ${had ? 'It goes in the folder your library is in now.' : 'This folder is fine for most people.'}` : ''); show(room, !no && !st.portableFallback);
          show(portable, !no && !!st.portableFallback);
          set(bad, no); show(bad, !!no);
          set(name, p ? p.label + (p.pics && p.kind !== 'test' ? ', with images' : '') : ''); set(gb, p?.size ? size(p.size) : '');
          able(primary, !!p?.url && !busy && !(p && problem(st, p)));
        };
        return [[h('h2', {}, 'Where should it go?'), h('div', { class: 'fr' }, code, had ? null : change), room, portable, bad,
          h('div', { class: 'sum' }, h('span', {}, 'Library'), name, h('span', {}, 'Size'), gb, old),
          h('p', { class: 'soft foot' }, 'You can keep reading while it downloads, and pause it whenever you like.')],
        [button('‹ Back', () => go(2)), primary, button('Cancel', close)]];
      },
      4() {
        const title = h('h2'), m = meter(h), stays = h('p', { class: 'soft' }), bad = h('p', { class: 'why', role: 'alert' });
        const menu = window.e2k.platform === 'darwin' ? 'Encyclopedia 2000 menu' : 'Tools menu';
        const pause = button('Pause', async () => {
          if (st.download?.status === 'downloading') return update(await L.pause());
          const r = await begin(api, st, st.packs.find((p) => p.id === st.download.pack), true);
          update(await L.state());
          if (r.error) { set(bad, r.error); show(bad, true); }
        });
        primary = button('Close', close, 'primary');
        fill = () => {
          const g = progress(st), d = st.download;
          if (!g || !d) return;
          set(title, d.status === 'error' ? 'The download stopped' : g.title);
          m.set(g);
          set(pause, d.status === 'downloading' ? 'Pause' : d.status === 'error' ? 'Try again' : 'Resume');
          const no = d.status === 'error' ? d.error || 'Something went wrong. What’s downloaded so far is kept.' : '';
          set(bad, no); show(bad, !!no);
          set(stays, st.current ? `${st.current.label} stays available until this finishes${d.keepOld ? '.' : ', and is then removed.'}` : ''); show(stays, !!st.current);
        };
        return [[title, m.bar, m.line, bad, stays, h('p', {}, `You can close this window and keep reading. To see how it’s going, choose Offline Library from the ${menu}.`), kiwix()],
          [pause, button('Cancel Download', async () => { if (await askCancel(api, label())) update(await L.cancel()); }), primary]];
      },
      5() {
        const off = window.e2k.net.offline();
        fill = () => {};
        primary = button('Finish', close, 'primary');
        return [[h('h2', {}, 'Your library is ready'), h('p', {}, `${label()} is on this computer. It’s used automatically whenever you have no internet connection.`),
          off ? h('p', {}, 'You’re in Offline mode now. To go back online, use the connection menu at the bottom right of the window.')
            : h('p', {}, 'To use only the library, choose Offline from the connection menu at the bottom right of the window.'), kiwix()],
        [...(off ? [] : [button('Go Offline Now', () => { close(); if (!window.e2k.net.offline()) api.command('offline'); })]), primary]];
      },
    };
    // Goes to a step. Focus goes to its heading, so a screen reader reads the new page from the top.
    function go(n) {
      if (n !== step) err = '';
      step = n;
      list.replaceChildren(...STEPS.map((t, i) => h('li', { class: i + 1 === n ? 'on' : i + 1 < n ? 'ok' : '', ...(i + 1 === n ? { 'aria-current': 'step' } : {}) },
        h('i', { 'aria-hidden': 'true' }, i + 1 < n ? '✓' : String(i + 1)), t, i + 1 < n ? h('span', { class: 'sr' }, ' (done)') : null)));
      const [body, buttons] = PAGES[n]();
      page.replaceChildren(...body); foot.replaceChildren(...buttons);
      fill();
      const head = page.querySelector('h2');
      head.tabIndex = -1;
      if (ov === [...document.querySelectorAll('.overlay')].at(-1)) head.focus({ preventScroll: true });
    }
    function update(s) {
      if (!ov.isConnected) return;
      if (s.packs) st = s;
      if (st.current && st.open && !st.download && st.current.file !== had?.file) { if (step !== 5) go(5); return; }   // downloaded, or a file of the user's own
      if (st.download) { if (step !== 4) go(4); else fill(); return; }
      if (step >= 4 && !busy) go(step === 4 ? 3 : 1);   // cancelled
      else fill();
    }
    async function load() {
      const l = sel.lang;
      catalogErr = '';
      if (step === 2) fill();
      const s = await L.catalog(l);
      if (!ov.isConnected || l !== sel.lang) return;
      catalogErr = s.error || '';
      update(s);
    }
    async function start() {
      const p = packFor(st, sel);
      if (!p || busy) return;
      busy = true; err = ''; fill();
      const r = await begin(api, st, p).catch((e) => ({ error: e.message }));
      busy = false;
      err = r ? r.error : '';
      const s = await L.state();
      update(s);
    }
    async function useFile() {
      const r = await openLibFile(api);
      if (!r || !ov.isConnected) return;
      err = r.error || '';
      update(r);
    }
    // Enter goes on to the next step, from anywhere but a button or the language list.
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.closest('button, select')) return;
      e.preventDefault();
      if (primary && !primary.disabled) primary.click();
    });

    document.body.append(ov);
    go(st.download ? 4 : 1);
    if (!st.download) load();
    if (openFile) useFile();
    return { update, openFile: useFile };
  }
  return { open };
})();
