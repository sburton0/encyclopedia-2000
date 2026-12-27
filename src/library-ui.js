// Tools > Offline Library: download Wikipedia from Kiwix to read, search, and explore without internet.
// The work happens in the main process (library.js); the window shows its state, which arrives on library:update.
// With no library yet, a walkthrough opens instead (library-setup.js), which shares what's in E2KLibrary.kit.
window.E2KLibrary = (() => {
  const GB = 1e9;
  const size = (b) => (!b ? '0 MB' : b >= 10 * GB ? `${Math.round(b / GB)} GB` : b >= GB ? `${(b / GB).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
  // "1.7 of 4.5 GB", or "120 MB of 4.5 GB".
  const sizeOf = (a, b) => { const [x, y] = [size(a), size(b)]; return `${x.slice(-2) === y.slice(-2) ? x.slice(0, -3) : x} of ${y}`; };
  const edition = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : '');
  const left = (s) => (s < 90 ? 'less than 2 minutes left' : s < 3600 ? `about ${Math.round(s / 60)} minutes left` : `about ${(s / 3600).toFixed(s < 36000 ? 1 : 0)} hours left`);
  // Shortens a path in the middle to fit a width, like classic Windows: the drive, "…", and as many of the last
  // folders as fit ("C:\Users\…\Wikipedia\Library").
  function fitPath(full, el) {
    const cs = getComputedStyle(el), room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const g = fitPath.ctx || (fitPath.ctx = document.createElement('canvas').getContext('2d'));
    g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if (room <= 0 || g.measureText(full).width <= room) return full;
    const sep = full.includes('\\') ? '\\' : '/', parts = full.split(sep).filter(Boolean);
    const head = full.startsWith(sep) ? '' : parts.shift();
    for (let keep = parts.length - 1; keep >= 1; keep--) {
      const t = `${head}${sep}…${sep}${parts.slice(-keep).join(sep)}`;
      if (g.measureText(t).width <= room) return t;
    }
    return `${head}${sep}…${sep}${parts[parts.length - 1] || ''}`;   // still too long: the box's own "…" trims the end
  }
  // One line: a long path is shortened in the middle, with the whole path on hover. On a Mac or Linux, the home folder
  // is written "~", so a shortened path still says where it starts.
  function showPath(el, full, home) {
    set(el, fitPath(home && full.startsWith(home + '/') ? '~' + full.slice(home.length) : full, el));
    if (el.title !== full) el.title = full;
  }
  const pref = (k, d) => { try { const v = localStorage.getItem('e2k.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
  // Both windows are updated in place, and only where something changed: a download sends its progress a few times a
  // second, and redrawing took focus off the button that had it (screen readers announced it again, and NVDA beeped).
  const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const show = (el, on) => { if (el.hidden === !!on) el.hidden = !on; };
  const able = (el, on) => { if (el.disabled === !!on) el.disabled = !on; };

  // ---------- the choice: a language, how much, and pictures or not ----------
  // How many articles each Wikipedia has (December 2026). Kiwix's own counts include redirects.
  const ALL = { en: '7 million', es: '2.2 million', fr: '2.8 million', de: '3.2 million', it: '2 million', pt: '1.2 million' };
  const packFor = (st, sel, change = {}) => {
    const s = { ...sel, ...change };
    return st.packs.find((p) => p.lang === s.lang && p.kind === s.kind && (s.kind === 'test' || p.pics === s.pics));
  };
  const hasTest = (st, lang) => st.packs.some((p) => p.kind === 'test' && p.lang === lang);   // (tests)
  const langOptions = (h, chosen) => E2KLang.codes.map((c) => h('option', { value: c, selected: c === chosen }, c === 'en' ? 'English' : `${E2KLang.nameOf(c)} (${E2KLang.english(c)})`));
  // Why a library can't go in the folder chosen, and what would help; '' if it can (perhaps once the one there is removed,
  // which is asked about first).
  function problem(st, p, f = p && p.fit) {
    if (!f || f.ok || f.canRemoveOld || !p.url) return '';
    if (f.noWrite) return 'Encyclopedia 2000 can’t save files in this folder. Choose another with Change…';
    const smaller = (f.fits || []).map((id) => st.packs.find((x) => x.id === id)).filter((x) => x && x.id !== p.id);
    const hint = p.pics && smaller.some((x) => x.kind === p.kind && !x.pics) ? 'Try it without images, or change the folder.'
      : p.kind === 'all' && smaller.some((x) => x.kind === 'top') ? 'Try Essentials, or change the folder.' : 'Change the folder to one on another drive.';
    if (f.tooSmall) return `Too big for this drive, which holds ${size(f.total)}. ${hint}`;
    if (f.fat32 && f.size > 4 * 1024 ** 3) return `This drive is formatted FAT32, which can’t hold files over 4 GB. ${hint}`;
    return `Needs ${size(f.need)} free; ${size(f.free)} is free here. ${hint}`;
  }

  // ---------- progress ----------
  // A download's or a move's progress, from the latest state (null for neither).
  function progress(st) {
    const d = st.download, mv = st.move;
    if (mv) {
      const pct = mv.size ? Math.min(100, (100 * mv.copied) / mv.size) : 0, label = st.current ? st.current.label : 'the library';
      return { label, what: 'Moving', title: `Moving ${label}`, pct, text: `${sizeOf(mv.copied, mv.size)} (${Math.floor(pct)}%)`, rate: mv.speed ? `${size(mv.speed)}/s · ${left(mv.eta)}` : '' };
    }
    if (!d) return null;
    const p = st.packs.find((x) => x.id === d.pack), label = p ? p.label : d.file, pct = d.size ? Math.min(100, (100 * d.received) / d.size) : 0;
    const going = d.status === 'downloading', what = going ? 'Downloading' : d.status === 'error' ? 'Stopped' : 'Paused';
    return { label, what, title: `${st.current && st.current.pack === d.pack ? 'Updating' : 'Downloading'} ${label}`, pct,
      text: `${going ? '' : what + '. '}${sizeOf(d.received, d.size)} (${Math.floor(pct)}%)`, rate: going && d.speed ? `${size(d.speed)}/s · ${left(d.eta)}` : '' };
  }
  // The bar and its two lines. The bar moves in whole percents for screen readers, which hear it every 10%, and when it
  // pauses or stops.
  let said = '';
  function meter(h) {
    const fill = h('i'), text = h('span'), rate = h('span');
    const bar = h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill), line = h('div', { class: 'prog' }, text, rate);
    return { bar, line, set(g) {
      const v = String(Math.floor(g.pct));
      fill.style.width = `${g.pct.toFixed(1)}%`;
      if (bar.getAttribute('aria-label') !== g.title) bar.setAttribute('aria-label', g.title);
      if (bar.getAttribute('aria-valuenow') !== v) bar.setAttribute('aria-valuenow', v);
      set(text, g.text); set(rate, g.rate);
      const now = `${g.label} ${g.what} ${Math.floor(g.pct / 10) * 10}`;
      if (now === said) return;
      said = now;
      E2K.announce(`${g.label}: ${g.what} ${v}%`);
    } };
  }

  // ---------- questions ----------
  const ask = (api, heading, body, buttons) => new Promise((res) => api.dialog('Offline Library', heading, body, buttons.map(([t, v, d]) => [t, () => res(v), d])));
  const askCancel = (api, label) => ask(api, 'Cancel the download?', [`The part of ${label} downloaded so far will be deleted.`], [['Cancel download', true], ['Keep downloading', false, true]]);
  // Open library file… (or Use my file…): the user's own Kiwix file, used where it is. The new state, or null if they
  // changed their mind.
  async function openLibFile(api) {
    const L = window.e2k.library, r = await L.openFile();
    if (!r.confirm) return r;
    const c = r.confirm;
    const ok = await ask(api, `Use your file instead of ${c.old}?`, [`${c.old} (${size(c.oldSize)}), which Encyclopedia 2000 downloaded, will be deleted to save space.`], [['Use my file', true, true], ['Cancel', false]]);
    return ok ? L.useFile(c.file) : null;
  }

  // What switching means, before anything is downloaded or removed. Resolves true to go ahead, false to cancel, or
  // { keepOld } when the library being replaced is the user's own file, which is deleted only if they say so.
  function confirmSwitch(api, st, p) {
    const cur = st.current, was = st.packs.find((x) => x.id === cur.pack), same = cur.pack === p.id;
    if (cur.own) {
      const what = same ? `The ${edition(st.update && st.update.date)} edition` : p.label;
      return ask(api, same ? `Update ${p.label}?` : `Switch to ${p.label}?`,
        [`${what} will download to the same folder. When it’s done, should your old file (${cur.file}, ${size(cur.size)}) be deleted?`],
        [['Delete it when done', { keepOld: false }, true], ['Keep it', { keepOld: true }], ['Cancel', false]]);
    }
    if (same) return Promise.resolve(true);
    const has = (a, b) => a && a.lang === b.lang && (a.kind === 'all' || b.kind === 'top') && (a.pics || !b.pics);
    const body = [`${cur.label} (${size(cur.size)}) will be removed once ${p.label} finishes downloading. Until then, ${cur.label} stays available.`];
    if (cur.lang !== p.lang) body.push(`After that, Offline mode reads and searches in ${E2KLang.english(p.lang)}. ${E2KLang.english(cur.lang)} articles still work online.`);
    else if (has(was, p)) body.unshift(was.pics && !p.pics ? `${p.label} has ${was.kind === p.kind ? 'the same articles' : 'fewer articles'}, without images.` : 'Your library will have fewer articles.');
    else if (was && has(p, was)) body.unshift(`${p.label} includes all the articles in ${cur.label}.`);
    return ask(api, `Switch to ${p.label}?`, body, [[`Switch to ${p.label}`, true, true], ['Cancel', false]]);
  }
  // Starts a download (or carries on with one), asking first about the library it replaces: { error }, with '' if it
  // began, or null if they changed their mind.
  async function begin(api, st, p, resume = false) {
    const L = window.e2k.library, ok = !resume && st.current ? await confirmSwitch(api, st, p) : true;
    if (!ok) return null;
    const keepOld = resume ? !!st.download?.keepOld : !!ok.keepOld;
    let r = await L.download(p.id, { keepOld });
    if (r.error === 'space' && r.canRemoveOld && st.current) {
      const old = st.current.label;
      if (!await ask(api, 'Not enough space', [`There isn’t enough space to keep ${old} while ${p.label} downloads (it needs ${size(r.need)}; ${size(r.free)} is free).`,
        `Remove ${old} now? Articles will load from Wikipedia until the download finishes.`], [[`Remove ${old} and download`, true, true], ['Cancel', false]])) return null;
      r = await L.download(p.id, { removeOld: true, keepOld });
    }
    const room = ['too-small', 'fat32', 'space'].includes(r.error);
    return { error: room ? problem(st, { ...p, url: p.url || '-' }, { ...r, ok: false, canRemoveOld: false }) : r.error && r.error !== 'busy' ? r.error : '' };
  }

  let live = null;   // the open window's update function

  // { openFile: true } goes straight to choosing a library file (Offline mode's "Use my file…").
  async function open(api, { openFile = false } = {}) {
    if (document.querySelector('.dialog.offline, .dialog.wz')) return;
    const st = await window.e2k.library.state();
    if (document.querySelector('.dialog.offline, .dialog.wz')) return;
    live = st.current || st.override ? manage(api, st) : E2KLibrarySetup.open(api, st, { openFile });
    if (openFile && (st.current || st.override)) live.openFile();
  }

  // ---------- the window, with a library installed ----------
  function manage(api, st) {
    const { h } = api, L = window.e2k.library;
    const inst = () => st.packs.find((p) => p.id === st.current?.pack);
    // It opens on the language chosen for Wikipedia, and otherwise on what's installed.
    const now = inst();
    const sel = { lang: E2KLang.chosen(), kind: now && now.kind !== 'test' ? now.kind : 'top', pics: now ? now.pics : true };
    if (now?.kind === 'test' && now.lang === sel.lang) sel.kind = 'test';
    let starting = false;   // between pressing Download and hearing that it began

    // the installed library
    const dot = h('span', { class: 'dotc' }), iName = h('b'), iSub = h('span', { class: 'sub' }), iNew = h('span', { class: 'upd' });
    const upd = h('button', { class: 'go primary', onclick: () => start(inst()) }, 'Update');
    const rem = h('button', { class: 'go', onclick: () => (st.missing ? forget() : remove()) });
    const instBox = h('div', { class: 'inst' }, dot, h('span', { class: 'txt' }, iName, ' ', iSub, iNew), upd, rem);
    // the choices
    const lang = h('select', { id: 'ol-lang', onchange: () => { sel.lang = lang.value; if (sel.kind === 'test' && !hasTest(st, sel.lang)) sel.kind = 'top'; showErr(''); load(); draw(); } }, langOptions(h, sel.lang));
    const radio = (kind, name) => {
      const input = h('input', { type: 'radio', name: 'olkind', value: kind, onchange: () => { sel.kind = kind; showErr(''); draw(); } }), d = h('span', { class: 'd' }), z = h('span', { class: 'z' });
      return { kind, input, d, z, row: h('label', {}, input, h('span', {}, name, ' ', d), z) };
    };
    const kinds = [radio('top', 'Essentials'), radio('all', 'Everything'), radio('test', 'Test')];
    const pics = h('input', { type: 'checkbox', onchange: () => { sel.pics = pics.checked; showErr(''); draw(); } }), without = h('span', { class: 'd' });
    const pick = h('div', { class: 'pick' },
      h('label', { class: 'k sel', for: 'ol-lang' }, 'Language'), h('div', {}, lang),
      h('span', { class: 'k', id: 'ol-kind' }, 'Articles'), h('div', { class: 'ch', role: 'radiogroup', 'aria-labelledby': 'ol-kind' }, kinds.map((k) => k.row)),
      h('span', { class: 'k' }, 'Images'), h('div', { class: 'ch' }, h('label', {}, pics, h('span', {}, 'Include images ', without))));
    // the one chosen, and its button
    const big = h('span', { class: 'big' }), free = h('span', { class: 'free' }), why = h('p', { class: 'why', id: 'ol-why' });
    const go = h('button', { class: 'go primary', 'aria-describedby': 'ol-why', onclick: () => start(packFor(st, sel)) });
    const act = h('div', { class: 'lact' }, h('div', {}, h('span', {}, big, ' ', free), why), go);
    // a download or a move
    const dTitle = h('b'), dNote = h('p', { class: 'note' }), m = meter(h);
    const pause = h('button', { class: 'go', onclick: async () => { if (st.download?.status === 'downloading') update(await L.pause()); else start(st.packs.find((p) => p.id === st.download?.pack), true); } });
    const stop = h('button', { class: 'go', onclick: async () => {
      if (st.move) return update(await L.cancelMove());
      if (await askCancel(api, progress(st)?.label || 'the library')) update(await L.cancel());
    } }, 'Cancel');
    const dl = h('div', { class: 'dlbox', role: 'group' }, h('div', { class: 't' }, dTitle, pause, stop), m.bar, m.line, dNote);
    const err = h('p', { class: 'oerr', role: 'alert', hidden: true });
    // the folder
    const whereLbl = h('span'), code = h('code');
    const change = h('button', { class: 'go', onclick: async () => { const r = await L.chooseDir(); showErr(r.error || ''); update(r); } }, 'Change…');
    const whereNote = h('p', { class: 'wherenote' }, 'To change the folder, cancel the download or let it finish.');
    const portableNote = h('p', { class: 'wherenote' }, 'This portable copy is in a folder it can’t save to, so it keeps its settings and library on this computer instead.');
    // More options: the library first (and then sharp pictures from the internet, or the library's own), and a file
    const first = h('input', { type: 'checkbox', checked: pref('libraryFirst', false), onchange: () => { localStorage.setItem('e2k.libraryFirst', JSON.stringify(first.checked)); picChoice(); api.updateNet && api.updateNet(); } });
    const pic = (value, label) => h('label', { class: 'opt sub' },
      h('input', { type: 'radio', name: 'libpics', value, checked: pref('libraryPictures', 'online') === value, onchange: () => localStorage.setItem('e2k.libraryPictures', JSON.stringify(value)) }), h('span', {}, label));
    const picOpts = h('div', { class: 'subopts' },
      pic('online', 'Load high-resolution images from the internet when connected (recommended)'),
      pic('library', 'Use the library’s images only (lower resolution; nothing is loaded from the internet)'));
    const picChoice = () => { picOpts.classList.toggle('off', !first.checked); picOpts.querySelectorAll('input').forEach((i) => { i.disabled = !first.checked; }); };
    picChoice();
    const fileBtn = h('button', { class: 'go', onclick: () => useFile() }, 'Open library file…');
    const more = h('div', { class: 'more', id: 'ol-more', hidden: true },
      h('div', { class: 'opts' }, h('label', { class: 'opt' }, first, h('span', {}, 'Use the offline library first, even when online (faster; uses less data)')), picOpts),
      h('div', { class: 'have' }, h('span', {}, 'Already have a Wikipedia library file from Kiwix?'), fileBtn));
    const tri = h('span', { class: 'tri', 'aria-hidden': 'true' }, '▸');
    const fold = h('button', { class: 'fold', 'aria-expanded': 'false', 'aria-controls': 'ol-more', onclick: () => {
      more.hidden = !more.hidden; tri.textContent = more.hidden ? '▸' : '▾'; fold.setAttribute('aria-expanded', String(!more.hidden)); fitUp();
    } }, tri, 'More options');
    // The same choices one at a time, for anyone who'd rather be guided (the first library always is).
    const guide = h('button', { class: 'lnkb', onclick: () => { close(); live = E2KLibrarySetup.open(api, st); } }, 'Guide me step by step…');

    const ob = h('div', { class: 'ob' }, instBox, pick, act, dl, err, h('div', { class: 'where' }, whereLbl, code, change), whereNote, portableNote, h('div', { class: 'foldrow' }, fold, guide), more,
      h('div', { class: 'credit' }, h('span', {}, 'Library files come from ', h('b', {}, 'Kiwix'), ', a nonprofit. Articles are under CC BY-SA.'),
        h('button', { class: 'go', onclick: () => window.e2k.openExternal('https://donate.kiwix.org/') }, '♥ Support Kiwix')));
    const done = h('button', { class: 'go', onclick: () => close() }, 'Close');
    const box = h('div', { class: 'dialog offline', role: 'dialog', 'aria-label': 'Offline Library' },
      h('div', { class: 'dt' }, h('img', { src: 'icon-small.svg', alt: '' }), 'Offline Library'), ob, h('div', { class: 'df' }, done));
    const ov = h('div', { class: 'overlay' }, box);
    const close = () => { live = null; ov.remove(); };
    const showErr = (msg) => { set(err, msg || ''); show(err, !!msg); };

    function draw() {
      const cur = st.current, d = st.download, mv = st.move, p = packFor(st, sel), idle = !d && !mv && !st.missing && !st.override;
      const light = st.missing ? '#e8a33a' : mv || st.override || !cur ? '#4fa3ff' : '#5fbf6a';
      if (dot.dataset.c !== light) { dot.dataset.c = light; dot.style.cssText = `background:${light};box-shadow:0 0 6px ${light}`; }
      set(iName, st.override ? 'Using a test library:' : !cur ? 'No library is installed.' : st.missing ? `${cur.label} can’t be found.` : `${cur.label} is installed.`);
      set(iSub, st.override ? st.override : !cur ? 'Articles load from Wikipedia until the download finishes.'
        : st.missing ? `It isn’t in ${st.missing.where}. If it’s on a drive that was disconnected, reconnect it and it will open again on its own. If you moved it, choose its new folder with Change…`
          : [size(cur.size), edition(cur.date), cur.own ? 'your own file' : ''].filter(Boolean).join(' · '));
      set(iNew, idle && st.update ? `A newer edition (${edition(st.update.date)}) is out.` : '');
      show(upd, idle && st.update);
      show(rem, !!cur && !st.override);
      set(rem, st.missing ? 'Forget…' : cur?.own ? 'Stop using…' : 'Remove…');
      able(rem, !mv && !(d && !st.missing));

      show(pick, idle); show(act, idle); show(guide, idle);
      if (lang.value !== sel.lang) lang.value = sel.lang;
      for (const k of kinds) {
        const kp = packFor(st, sel, { kind: k.kind });
        show(k.row, k.kind !== 'test' || hasTest(st, sel.lang));
        if (k.input.checked !== (k.kind === sel.kind)) k.input.checked = k.kind === sel.kind;
        set(k.d, k.kind === 'top' ? 'the most important articles' : k.kind === 'all' ? `all ${ALL[sel.lang]} articles` : 'a small library for testing');
        set(k.z, kp?.size ? size(kp.size) : '');
      }
      if (pics.checked !== sel.pics) pics.checked = sel.pics;
      able(pics, sel.kind !== 'test');
      const bare = packFor(st, sel, { pics: false });
      set(without, sel.kind !== 'test' && bare?.size ? `(without them: ${size(bare.size)})` : '');
      const mine = !!(p && cur && cur.pack === p.id), no = p && !mine ? problem(st, p) : '';
      set(big, no || !p ? '' : `${p.label}${p.size ? `, ${size(mine ? cur.size : p.size)}` : ''}`);
      set(free, no || !st.free ? '' : `· ${size(st.free)} free`);
      set(why, no); show(why, !!no);
      set(go, mine ? 'Installed' : cur ? 'Switch to this…' : 'Download');
      able(go, !!(p && p.url && !mine && !no && !starting));

      const g = st.missing ? null : progress(st);
      show(dl, !!g);
      if (g) {
        set(dTitle, g.title);
        if (dl.getAttribute('aria-label') !== g.title) dl.setAttribute('aria-label', g.title);
        show(pause, !mv);
        set(pause, d?.status === 'downloading' ? 'Pause' : d?.status === 'error' ? 'Try again' : 'Resume');
        m.set(g);
        const stays = !cur ? '' : mv ? 'Its articles keep working while it moves.' : cur.pack === d.pack ? 'The edition you have stays available until this finishes.'
          : `${cur.label} stays available until this finishes${d.keepOld ? '.' : ', and is then removed.'}`;
        set(dNote, d?.status === 'error' && d.error ? d.error : stays);
        dNote.classList.toggle('bad', !!(d?.status === 'error' && d.error));
      }
      // While a library downloads, its folder can't change; while one moves, the row shows where it's going.
      set(whereLbl, mv ? 'Moving to' : 'Library folder');
      showPath(code, mv ? mv.to : st.dir, st.home);
      able(change, !d && !mv);
      show(whereNote, !!d); show(portableNote, !!st.portableFallback);
      able(fileBtn, !d && !mv && !st.override);
      settle();
    }
    // A button that had focus and is gone or grayed (Download, once it's downloading) passes it to the one that took its place.
    function settle() {
      const a = document.activeElement;
      if (ov !== [...document.querySelectorAll('.overlay')].at(-1) || (a && a !== document.body && !(box.contains(a) && (a.disabled || !a.getClientRects().length)))) return;
      [pause, stop, go, lang, change, done].find((e) => !e.disabled && e.getClientRects().length)?.focus({ preventScroll: true });
    }
    function update(s) {
      if (!ov.isConnected) { if (live === api_) live = null; return; }   // closed with Escape
      if (s.packs) st = s;
      if (s.moveError) showErr(s.moveError);
      // Nothing left to manage (Forget…, or a download cancelled after the old library made room for it): the walkthrough.
      if (!st.current && !st.download && !st.move && !st.override && !starting) { close(); live = E2KLibrarySetup.open(api, st); return; }
      draw(); fitUp();
    }
    // The sizes and editions in the language chosen, from Kiwix's catalog.
    async function load() {
      const l = sel.lang, s = await L.catalog(l);
      if (!ov.isConnected || l !== sel.lang) return;
      if (s.error && !packFor(s, sel)?.size) showErr(s.error);
      update(s);
    }

    async function start(p, resume = false) {
      if (!p) return;
      starting = true;
      try {
        const r = await begin(api, st, p, resume);
        // The error stays up until there's a new outcome, so clicking again doesn't make it flash.
        if (r) showErr(r.error);
      } finally {
        starting = false;
        update(await L.state());
      }
    }
    async function forget() {
      const ok = await ask(api, `Forget ${st.current.label}?`,
        [`Encyclopedia 2000 will stop looking for it in ${st.missing.where}. If you find it later, choose its folder with Change… to use it again.`,
          'Until you download a new library, articles load from Wikipedia, so the app goes back online.'], [['Forget', true], ['Cancel', false, true]]);
      if (ok) { showErr(''); update(await L.remove()); }
    }
    async function useFile() {
      const r = await openLibFile(api);
      if (!r) return;
      showErr(r.error || '');
      update(r);
    }
    // Removing the library closes the window: there's nothing left in it to do.
    async function remove() {
      const cur = st.current;
      const ok = cur.own
        ? await ask(api, `Stop using ${cur.label}?`, [`Your file stays in ${st.dir}. Articles will load from Wikipedia again.`], [['Stop using', true], ['Cancel', false, true]])
        : await ask(api, `Remove ${cur.label}?`, [`This frees ${size(cur.size)}. Articles will load from Wikipedia again.`], [['Remove', true], ['Cancel', false, true]]);
      if (!ok) return;
      close();
      await L.remove();
      const msg = cur.own ? `${cur.label} is no longer used` : `${cur.label} was removed`;
      api.setIdle(msg); api.announce(msg + '.');
    }

    // The window opens in the middle. Its top edge then stays put, so it grows and shrinks at the bottom (an error, a
    // download's progress, More options) instead of jumping around the screen. If it grows past the bottom, it moves up
    // just enough to fit (never back down while open).
    let top = 20;
    const place = () => { box.style.marginTop = top + 'px'; box.style.maxHeight = `calc(100vh - ${top + 20}px)`; };
    const fitUp = () => {
      const room = innerHeight - 20 - (ob.scrollHeight + box.offsetHeight - ob.clientHeight);
      if (room < top) { top = Math.max(20, room); place(); }
    };
    const api_ = { update, openFile: useFile };
    document.body.append(ov);
    draw();
    top = Math.max(20, Math.round(box.getBoundingClientRect().top));
    ov.style.alignItems = 'flex-start';
    place(); fitUp();
    [lang, pause, stop, done].find((e) => !e.disabled && e.getClientRects().length)?.focus({ preventScroll: true });
    load();
    return api_;
  }

  // Keep the open window (and the rest of the app) up to date.
  if (window.e2k && window.e2k.library) window.e2k.library.onUpdate((s) => { if (live) live.update(s); });
  // Closing the app mid-download or mid-move: say what happens, with Keep downloading (or Keep moving) as the default.
  if (window.e2k && window.e2k.library) window.e2k.library.onConfirmQuit((info) => {
    if (!window.E2K || document.querySelector('.dialog.quitdl')) return;
    const pct = info && info.size ? Math.floor((100 * info.received) / info.size) : 0;
    if (info.moving) {
      E2K.dialog('Encyclopedia 2000', 'Your offline library is still moving', [
        `${info.label} is ${pct}% moved (${sizeOf(info.received, info.size)}). If you quit now, the move stops, and your library stays where it was.`],
      [['Keep moving', null, true], ['Quit anyway', () => window.e2k.library.quit()]]);
    } else E2K.dialog('Encyclopedia 2000', 'Your offline library is still downloading', [
      `${info.label} is ${pct}% done (${sizeOf(info.received, info.size)}). If you quit now, the download will pick up where it left off next time you open Encyclopedia 2000.`],
    [['Keep downloading', null, true], ['Quit anyway', () => window.e2k.library.quit()]]);
    document.querySelector('.overlay:last-of-type .dialog')?.classList.add('quitdl');
  });
  // Whether the walkthrough is on screen (its last page offers Offline mode itself), or either window is.
  return { open, inSetup: () => !!document.querySelector('.dialog.wz'), isOpen: () => !!document.querySelector('.dialog.offline, .dialog.wz'),
    kit: { size, showPath, set, show, able, ALL, packFor, hasTest, langOptions, problem, progress, meter, askCancel, openLibFile, begin } };
})();
