// Thin client for the public Wikipedia / Wikimedia REST APIs, and for the offline library (library.js in the main
// process). Articles, summaries, search, and random articles come from the library when one is installed and has the
// article: first if "Use the offline library first" is on or the computer is offline, otherwise when Wikipedia fails.
window.Wiki = (() => {
  const BASE = 'https://en.wikipedia.org';
  const COMMONS = 'https://commons.wikimedia.org';
  const enc = (title) => encodeURIComponent(String(title).replace(/ /g, '_'));
  // Articles are named as in src/lang.js: "Moon", or "de:Mond" for one on another Wikipedia. at() gives the Wikipedia
  // to ask and the title there.
  const at = (ref) => { const { lang, title } = E2KLang.parse(ref); return { lang, title, base: E2KLang.host(lang) }; };
  const pad = (n) => String(n).padStart(2, '0');

  // Whether the internet can be reached. Windows keeps reporting "online" after Wi-Fi or the cable goes while a virtual
  // network adapter (WSL, Hyper-V, a VPN) is still up, so a request that can't reach Wikipedia at all also counts as no
  // connection, until a check every 15 seconds gets through. ('e2k-connection' fires on window when it changes.)
  let down = false, probe = null;
  const connected = () => navigator.onLine && !down;
  function setDown(v) {
    if (down === v) return;
    down = v;
    if (v && !probe) {
      probe = setInterval(() => {
        if (offlineMode()) return;   // Offline mode sends nothing; going online checks again on the next request
        fetch(`${BASE}/w/api.php?action=query&format=json&origin=*`, { cache: 'no-store' }).then(() => setDown(false), () => {});
      }, 15000);
    }
    if (!v && probe) { clearInterval(probe); probe = null; }
    dispatchEvent(new Event('e2k-connection'));
  }
  addEventListener('online', () => setDown(false));

  // Wikipedia sometimes answers with a server error (503) for a while, at random; one more try a second later usually
  // gets through. Never for "too many requests" (429) or a missing page.
  async function get(url, as = 'json', retry = true, init = {}) {
    let res;
    try { res = await fetch(url, init); } catch (e) { if (!offlineMode()) setDown(true); throw e; }
    setDown(false);
    if (res.status >= 500 && retry) {
      await new Promise((r) => setTimeout(r, 1000));
      return get(url, as, false, init);
    }
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return as === 'text' ? res.text() : res.json();
  }

  function info(files, prop, pre, extra, lang = 'en') {
    return get(`${E2KLang.host(lang)}/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=${prop}`
      + `&${pre}prop=url|size|mime|timestamp|extmetadata${extra}&${pre}extmetadatafilter=Artist|LicenseShortName|DateTimeOriginal|ImageDescription&${pre}urlwidth=480`
      + `&titles=${encodeURIComponent(files.join('|'))}`)
      .then((r) => {
        const names = Object.fromEntries((r.query?.normalized || []).map((n) => [n.to, n.from]));
        return Object.fromEntries((r.query?.pages || []).map((p) => [names[p.title] || p.title, p[prop]?.[0] || null]));
      });
  }

  // ---------- the offline library ----------
  const LIB = 'e2k-zim://lib/C/';
  const lib = window.e2k && window.e2k.library;
  let libInfo;   // undefined until asked, then the library's details or null
  const library = async () => {
    if (libInfo === undefined) { libInfo = lib ? await lib.info().catch(() => null) : null; libLang = libInfo?.lang || 'en'; }
    return libInfo;
  };
  // The language of its articles. A library holds one Wikipedia: articles in other languages aren't looked for in it, and
  // what it finds is named in its language ("de:Mond"), whatever language is chosen.
  let libLang = 'en';
  const libRef = (title) => E2KLang.ref(libLang, title);
  const pref = (k, d) => { try { const v = localStorage.getItem('e2k.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
  // Offline mode (the status bar's connection menu): only the library, and nothing from the internet.
  const offlineMode = () => !!(window.e2k && window.e2k.net && window.e2k.net.offline());
  const libraryFirst = () => offlineMode() || pref('libraryFirst', false) || !connected();
  const libUrl = (p) => LIB + p.split('/').map(encodeURIComponent).join('/');
  // A library installed, swapped, or removed: forget what's cached about the old one.
  if (lib && lib.onUpdate) lib.onUpdate((s) => { libInfo = undefined; pages.clear(); if (s?.open) libLang = s.open.lang || 'en'; });
  library();

  // Sharp pictures: with "library first" on and the computer online, library articles can swap their pictures for
  // Wikipedia's full-size versions (the library keeps small copies). Off when the user picks the library's pictures
  // only, and in Offline mode.
  const sharp = () => pref('libraryFirst', false) && pref('libraryPictures', 'online') === 'online' && connected() && !offlineMode();
  // The same picture on Wikipedia, by its file name, at a standard thumbnail width. The library names a picture after
  // its file (an SVG drawing as "Name.svg.png", a comma as "%2C"), and Special:FilePath finds it on Commons or, for
  // pictures like team logos, on the library's own Wikipedia.
  const WIDTHS = [250, 330, 500, 960, 1280];
  function sharpUrl(libSrc, px) {
    let name = libSrc.split('/').pop();
    try { name = decodeURIComponent(decodeURIComponent(name)); } catch { try { name = decodeURIComponent(name); } catch {} }
    name = name.replace(/\.svg\.png$/i, '.svg');
    const w = WIDTHS.find((x) => x >= px) || WIDTHS[WIDTHS.length - 1];
    return `${E2KLang.host(libLang)}/wiki/Special:FilePath/${encodeURIComponent(name)}?width=${w}`;
  }

  // Library pages, parsed once per article (the article and its summary are asked for together).
  const pages = new Map();
  function libPage(found) {
    if (!pages.has(found.path)) {
      pages.set(found.path, fetch(libUrl(found.path)).then((r) => { if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); return r.text(); })
        .then((t) => new DOMParser().parseFromString(t, 'text/html')));
      if (pages.size > 6) pages.delete(pages.keys().next().value);
    }
    return pages.get(found.path);
  }
  // Text-only libraries keep each picture's place with a blank drawing the same size (with the picture's name in it,
  // when it has one). Those leave an empty box, so they go, with the figure, gallery entry, or infobox row around them.
  const placeholder = (img) => { const s = img.getAttribute('src') || ''; return s.startsWith('data:image/svg+xml') && s.includes('fill%3D%22transparent%22'); };
  function dropPlaceholders(root) {
    root.querySelectorAll('img').forEach((img) => {
      if (!root.contains(img) || !placeholder(img)) return;
      const box = img.closest('figure, li.gallerybox, td.infobox-image, .thumb');
      if (box && box.matches('td.infobox-image')) (box.closest('tr') || box).remove();
      else (box || img.closest('[typeof^="mw:File"]') || img).remove();
    });
    root.querySelectorAll('ul.gallery').forEach((g) => { if (!g.querySelector('li')) g.remove(); });
  }
  // The library's page is a whole Wikipedia page; the article view wants just the Parsoid body, with pictures and
  // links pointing where the app expects them.
  async function libHtml(found) {
    const doc = await libPage(found), out = doc.querySelector('.mw-parser-output').cloneNode(true), base = libUrl(found.path);
    const hi = sharp();
    dropPlaceholders(out);
    out.querySelectorAll('img[src]').forEach((img) => {
      const src = new URL(img.getAttribute('src'), base).href;
      img.setAttribute('src', src); img.removeAttribute('srcset');
      if (hi && +img.getAttribute('width') >= 60) img.dataset.sharp = sharpUrl(src, 2 * +img.getAttribute('width'));
    });
    out.querySelectorAll('a[href]').forEach((a) => { const h = a.getAttribute('href'); if (!/^(#|[a-z][a-z0-9+.-]*:|\/\/|\.\/)/i.test(h)) a.setAttribute('href', './' + h); });
    return `<!doctype html><html><head></head><body>${out.innerHTML}</body></html>`;
  }
  // A summary in the same shape as Wikipedia's: the title, the first real paragraph, and the lead picture.
  // (The library has no short descriptions.)
  async function libSummary(found) {
    const doc = await libPage(found), base = libUrl(found.path);
    const p = [...doc.querySelectorAll('.mw-parser-output > section > p, .mw-parser-output > p')].find((x) => x.textContent.trim().length > 40);
    // The lead picture: the first real picture shown at a decent size, in the infobox if there is one. Infoboxes also
    // hold small icons (a "current season" baseball, rating stars) and signatures, which this skips.
    const big = (i) => !placeholder(i) && +i.getAttribute('width') >= 60 && +i.getAttribute('height') >= 60 && i.closest('[typeof^="mw:File"]') && !i.closest('.infobox-signature');
    const img = [...doc.querySelectorAll('.infobox img')].find(big) || [...doc.querySelectorAll('.mw-parser-output img')].find(big);
    // Without the styles some paragraphs carry inline (pronunciation labels) and footnote marks ("[1]", "[a]").
    const para = p && p.cloneNode(true);
    if (para) para.querySelectorAll('style, link, sup.reference, sup.mw-ref, .mw-ref').forEach((x) => x.remove());
    const extract = para ? para.textContent.replace(/\[(\d+|[a-z])\]/g, '').replace(/\s+/g, ' ').trim() : '';
    return { titles: { normalized: found.title, canonical: found.path }, title: found.title, ref: libRef(found.title), description: '', extract, fromLibrary: true,
      section: found.section || '',   // a page that leads to a section of this article: that section
      thumbnail: img ? { source: new URL(img.getAttribute('src'), base).href, sharp: sharp() ? sharpUrl(img.getAttribute('src'), 500) : '' } : undefined };
  }
  // The article's pictures, in the shape of Wikipedia's media list (the library has no videos or sounds).
  async function libMedia(found) {
    const doc = await libPage(found), base = libUrl(found.path);
    return { items: [...doc.querySelectorAll('.mw-parser-output figure')].map((fig) => {
      const img = fig.querySelector('img');
      if (!img || placeholder(img) || (+img.getAttribute('width') || 100) < 60) return null;
      const src = new URL(img.getAttribute('src'), base).href;
      // The viewer shows the last size listed, so with sharp pictures it gets Wikipedia's large one.
      const sizes = sharp() ? [{ src }, { src: sharpUrl(src, 1280) }] : [{ src }];
      return { type: 'image', title: 'File:' + decodeURIComponent(src.split('/').pop()), showInGallery: true, srcset: sizes, caption: { text: fig.querySelector('figcaption')?.textContent || '' } };
    }).filter(Boolean) };
  }
  // ---------- downloaded articles ----------
  // An article the user downloaded (downloads.js) is kept as Wikipedia sent it, with its pictures downloaded too, so
  // its summary, page, and picture list are read back as they are.
  const downloads = window.e2k && window.e2k.saved;
  const savedFile = (copy, file, as) => fetch(`e2k-saved://a/${copy.key}/${file}`).then((r) => {
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return as === 'text' ? r.text() : r.json();
  });
  const savedSummary = (copy) => savedFile(copy, 'summary.json');
  const savedHtml = (copy) => savedFile(copy, 'article.html', 'text');
  const savedMedia = (copy) => savedFile(copy, 'media.json');

  // Runs online() or a copy on this computer for an article: the offline library's (offline()), or a downloaded one
  // (downloaded()), following the rules above. The library comes first; a downloaded copy fills in what it lacks.
  async function article(title, online, offline, downloaded) {
    const found = (await library()) && E2KLang.of(title) === libLang ? await lib.find(E2KLang.show(title)).catch(() => null) : null;
    const copy = !found && downloads ? await downloads.find(title).catch(() => null) : null;
    if (!found && !copy && offlineMode()) throw Object.assign(new Error('Not in the offline library'), { notInLibrary: true });
    const here = found ? () => offline(found) : copy ? () => downloaded(copy) : null;
    if (!here) return online();
    if (libraryFirst()) return here();
    try { return await online(); } catch (e) { return here(); }
  }
  // (With another language chosen than the library's, it's used only when Wikipedia can't be reached.)
  const libraryOnly = () => offlineMode() || !connected() || (pref('libraryFirst', false) && E2KLang.chosen() === libLang);
  async function search(online, offline) {
    if (!(await library())) return online();
    if (libraryOnly()) return offline();
    try { return await online(); } catch (e) { return offline(); }
  }
  // Offline results get the article's first sentence as their snippet (escaped, since the results page reads it as HTML).
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // What Wikipedia's search found, each with the name the app keeps it by ("de:Mond").
  const named = (lang) => (r) => ({ ...r, pages: (r.pages || []).map((p) => ({ ...p, ref: E2KLang.ref(lang, p.title) })) });
  const libTitles = async (q, n, deep) => (await lib.titles(q, n, deep)).map((t) => ({ title: t.title, ref: libRef(t.title), description: '', excerpt: esc(t.extract || ''), thumbnail: t.thumb ? { url: t.thumb } : null }));

  // ---------- Home and the almanac offline ----------
  // Offline (or in Offline mode, or when Wikipedia can't be reached), Home's feeds come from the library's picks for
  // the day and the "On this day" highlights saved with the app (data/onthisday.js, loaded when first needed), in the
  // same shapes as Wikipedia's. They're in the library's language, or without a library in the chosen one. An event links to
  // its article only if the library has it.
  const saved = {};
  const savedDays = (lang) => saved[lang] || (saved[lang] = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = `data/onthisday${lang === 'en' ? '' : '-' + lang}.js`;
    s.onload = () => resolve(window.E2K_ONTHISDAY?.[lang] || null);
    s.onerror = () => { delete saved[lang]; resolve(null); };
    document.head.append(s);
  }));
  const offlineLang = async (lang) => ((await library()) ? libLang : lang);
  async function savedDay(date, lang) {
    const d = await savedDays(lang), rows = (d && d.days[`${pad(date.getMonth() + 1)}-${pad(date.getDate())}`]) || [];
    const has = (await library()) && libLang === lang;
    return Promise.all(rows.map(async ([year, text, title]) => {
      const found = has && title ? await lib.find(title).catch(() => null) : null;
      return { year, text, pages: found ? [{ title: found.title, titles: { normalized: found.title } }] : [] };
    }));
  }
  async function offlineFeatured(date, chosen) {
    const lang = await offlineLang(chosen);
    const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const pick = (await library()) ? await lib.daily(key).catch(() => null) : null;
    const tfa = pick && pick.disc ? await libSummary(pick.disc).catch(() => null) : null;
    if (tfa) tfa.ref = libRef(pick.disc.title);
    const image = pick && pick.pic ? { title: pick.pic.title, ref: libRef(pick.pic.title), fromLibrary: true, thumbnail: { source: pick.pic.src } } : null;
    return feedIn(lang)({ offline: true, tfa, image, onthisday: await savedDay(date, lang) });
  }
  // A day's feed in one language: every article in it gets the name the app keeps it by ("de:Mond"), and an event starts
  // with a capital (French Wikipedia's don't).
  const feedIn = (lang) => (d) => {
    const name = (p) => { if (p && !p.ref) p.ref = E2KLang.ref(lang, p.titles?.normalized || p.title); };
    name(d.tfa);
    for (const k of ['onthisday', 'selected', 'events', 'births', 'deaths', 'holidays']) {
      for (const o of d[k] || []) {
        o.text = String(o.text || '').replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase(lang));
        (o.pages || []).forEach(name);
      }
    }
    return { ...d, lang };
  };
  // A few dates have no highlights in Spanish and Italian: five of that date's events, spread over the years, stand in.
  async function almanac(d, date, lang) {
    if (d.onthisday?.length) return d;
    const all = (await get(`${E2KLang.host(lang)}/api/rest_v1/feed/onthisday/events/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`).catch(() => ({}))).events || [];
    return { ...d, onthisday: all.length <= 5 ? all : Array.from({ length: 5 }, (_, i) => all[Math.floor(i * all.length / 5)]) };
  }
  async function feed(online, offline) {
    if (offlineMode() || !connected()) return offline();
    try { return await online(); } catch (e) { return offline(); }
  }

  // Swaps each picture marked with a sharp version once that version has loaded, as it scrolls into view. A picture
  // that can't be loaded keeps the library's copy.
  function sharpen(root) {
    const imgs = [...root.querySelectorAll('img[data-sharp]')];
    if (!imgs.length) return;
    const swap = (img) => { const pre = new Image(); pre.onload = () => { img.src = pre.src; }; pre.src = img.dataset.sharp; delete img.dataset.sharp; };
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); swap(e.target); } }), { rootMargin: '600px' });
    imgs.forEach((img) => io.observe(img));
  }

  const versions = new Map();   // see versions() below
  return {
    library,
    libraryOnly,
    sharpen,
    connected,
    // (In the chosen language, unless another is asked for: activities ask for English.)
    featured: (date, lang = E2KLang.chosen()) => feed(() => get(`${E2KLang.host(lang)}/api/rest_v1/feed/featured/${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`).then((d) => almanac(d, date, lang)).then(feedIn(lang)),
      () => offlineFeatured(date, lang)),
    // An article for Today's discovery where the feed has none (only the English and German Wikipedias' name one): one of
    // that Wikipedia's featured articles, from the list saved with the app; another each day, the same all day.
    async discovery(date, lang = E2KLang.chosen()) {
      const titles = lib ? await lib.featuredOn(lang, `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`).catch(() => []) : [];
      for (const t of titles) {   // (the next one, if an article has been deleted since)
        try { const s = await get(`${E2KLang.host(lang)}/api/rest_v1/page/summary/${enc(t)}?redirect=true`); if (s.extract) return { ...s, ref: E2KLang.ref(lang, s.titles?.normalized || s.title) }; } catch (e) { if (e.status !== 404) return null; }
      }
      return null;
    },
    onThisDay: (date, type = 'all', lang = '') => feed(() => get(`${E2KLang.host(lang || E2KLang.chosen())}/api/rest_v1/feed/onthisday/${type}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`).then(feedIn(lang || E2KLang.chosen())),
      async () => { const l = lang || await offlineLang(E2KLang.chosen()); return feedIn(l)({ offline: true, selected: await savedDay(date, l) }); }),
    summary: (ref) => article(ref, () => get(`${at(ref).base}/api/rest_v1/page/summary/${enc(at(ref).title)}?redirect=true`), libSummary, savedSummary),
    // If the article service keeps failing, the same article (the same kind of page) from Wikipedia's other one.
    html: (ref) => article(ref, () => get(`${at(ref).base}/api/rest_v1/page/html/${enc(at(ref).title)}?redirect=true`, 'text').catch((e) => {
      if (!(e.status >= 500)) throw e;
      return get(`${at(ref).base}/w/api.php?action=parse&page=${encodeURIComponent(at(ref).title)}&prop=text&parsoid=1&redirects=1&format=json&formatversion=2&origin=*`)
        .then((r) => { if (!r.parse?.text) throw e; return r.parse.text; });
    }), libHtml, savedHtml),
    // Online, a title that redirects to a section of another article ("Michael Jackson's finances" → Earnings): that
    // section's anchor, or ''. (The page service follows the redirect but drops the section.)
    redirectSection: (ref) => get(`${at(ref).base}/w/api.php?action=query&redirects=1&titles=${encodeURIComponent(at(ref).title)}&format=json&formatversion=2&origin=*`)
      .then((r) => (r.query?.redirects || []).map((x) => x.tofragment || '').filter(Boolean).pop() || '', () => ''),
    // The same article on the app's other Wikipedias, as they link to each other: { de: 'de:Mond', … }, without those that
    // have none. Kept while the app is open.
    versions(ref) {
      if (!versions.has(ref)) {
        const { lang, title, base } = at(ref);
        const p = get(`${base}/w/api.php?action=query&prop=langlinks&lllimit=max&redirects=1&titles=${encodeURIComponent(title)}&format=json&formatversion=2&origin=*`)
          .then((r) => ({ ...Object.fromEntries((r.query?.pages?.[0]?.langlinks || []).filter((l) => E2KLang.codes.includes(l.lang)).map((l) => [l.lang, E2KLang.ref(l.lang, l.title)])), [lang]: ref }));
        p.catch(() => versions.delete(ref));
        versions.set(ref, p);
      }
      return versions.get(ref);
    },
    // Every picture, video, and sound in an article, in the order they appear. (Files are named "File:…" whatever the
    // article's language calls them.)
    mediaList: (ref) => article(ref, () => get(`${at(ref).base}/api/rest_v1/page/media-list/${enc(at(ref).title)}?redirect=true`), libMedia, savedMedia)
      .then((m) => ({ ...m, items: (m.items || []).map((i) => ({ ...i, title: E2KLang.file(at(ref).lang, i.title) })) })),
    // Size, length, file address, a still picture, and the credit for up to 50 files ("File:…" titles), asked of the
    // article's own Wikipedia: some files are only there, not on Commons.
    fileInfo: (files, lang = 'en') => info(files, 'imageinfo', 'ii', '', lang),
    // The same, plus the versions Commons has converted each video or sound into (smaller sizes, WebM, MP3).
    videoInfo: (files) => info(files, 'videoinfo', 'vi', '|derivatives'),
    // The current text of pages on Wikimedia Commons, by title (Media of the Day, the featured sounds lists).
    commonsPages: (titles) => get(`${COMMONS}/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=revisions&rvprop=content&rvslots=main`
      + `&titles=${encodeURIComponent(titles.join('|'))}`)
      .then((r) => Object.fromEntries((r.query?.pages || []).map((p) => [p.title, p.revisions?.[0]?.slots?.main?.content || '']))),
    // Not through the browser's cache: it sends identical requests made at the same time one after another (to see if it
    // can reuse the first answer), which made the Articles page's random picks arrive in a line instead of together.
    // (ref: the name the app keeps the article by, in the language chosen, or the library's.)
    random: (lang = E2KLang.chosen()) => search(() => get(`${E2KLang.host(lang)}/api/rest_v1/page/random/summary`, 'json', true, { cache: 'no-store' })
      .then((s) => ({ ...s, ref: E2KLang.ref(lang, s.titles?.normalized || s.title) })), async () => { const r = await lib.random(); if (!r) throw new Error('The library is empty'); return libSummary(r); }),
    // Several random articles in one request, each shaped like a summary (title, description, extract, thumbnail), for
    // Browse's cards. One request rather than many: Wikipedia refuses bursts of single random requests (HTTP 429,
    // found 2026-11-14). The picture is the article's own lead picture, as the article shows it: pilicense=any includes
    // non-free ones such as film posters (without it, Agent Orange (film) had none). Offline, from the library.
    randomMany: (n, lang = E2KLang.chosen()) => search(async () => {
      const r = await get(`${E2KLang.host(lang)}/w/api.php?action=query&format=json&formatversion=2&origin=*&generator=random&grnnamespace=0&grnfilterredir=nonredirects&grnlimit=${n}`
        + '&prop=description|pageimages|pageprops&ppprop=disambiguation&piprop=thumbnail&pithumbsize=320&pilicense=any&pilimit=max', 'json', true, { cache: 'no-store' });
      // Disambiguation pages ("may refer to:" lists) are left out.
      return (r.query?.pages || []).filter((p) => !p.pageprops || !('disambiguation' in p.pageprops)).map((p) => ({ title: p.title, ref: E2KLang.ref(lang, p.title), titles: { normalized: p.title }, description: p.description || '', extract: (p.extract || '').trim(),
        thumbnail: p.thumbnail?.source ? { source: p.thumbnail.source } : null }));
    }, async () => (await Promise.all(Array.from({ length: n }, () => lib.random().then((x) => (x ? libSummary(x) : null), () => null)))).filter(Boolean)),
    // Online, random articles come without their opening text (asking for it makes Wikipedia take a second or more);
    // this gets it for the ones shown (all in one language), in one request: { ref: text }. Offline, the library's
    // already have it.
    openings: (refs) => (libraryOnly() || !refs.length ? Promise.resolve({}) : get(`${at(refs[0]).base}/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=extracts&exintro=1&explaintext=1&exsentences=3&exlimit=max&titles=${encodeURIComponent(refs.map((r) => at(r).title).join('|'))}`)
      .then((r) => Object.fromEntries((r.query?.pages || []).map((p) => [E2KLang.ref(at(refs[0]).lang, p.title), (p.extract || '').trim()])), () => ({}))),
    searchTitles: (q, lang = E2KLang.chosen()) => search(() => get(`${E2KLang.host(lang)}/w/rest.php/v1/search/title?q=${encodeURIComponent(q)}&limit=8`).then(named(lang)), async () => ({ pages: await libTitles(q, 8) })),
    // Offline, results are titles that start with what was typed (the library's word search isn't readable here yet).
    searchPages: (q, lang = E2KLang.chosen()) => search(() => get(`${E2KLang.host(lang)}/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=20`).then(named(lang)), async () => ({ pages: await libTitles(q, 20, true) })),
    // Wikipedia's spelling suggestion for a search ("napolean" -> "napoleon"), or '' if it has none.
    spelling: (q, lang = E2KLang.chosen()) => (libraryOnly() ? Promise.resolve('') : get(`${E2KLang.host(lang)}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srinfo=suggestion&srprop=&srlimit=1&format=json&formatversion=2&origin=*`)
      .then((r) => r.query?.searchinfo?.suggestion || '', () => '')),
    searchUrl: (q) => `${E2KLang.host(E2KLang.chosen())}/w/index.php?search=${encodeURIComponent(q)}&fulltext=1`,
    pageUrl: (ref) => `${at(ref).base}/wiki/${enc(at(ref).title)}`,
    // Download a Category (online only). An article's categories (not the hidden, maintenance ones), each with how
    // many articles it holds: [{ name, count }].
    // (A category is named like an article: "de:Erdmond" is one on German Wikipedia.)
    async categories(ref) {
      const { lang, title, base } = at(ref);
      const api = `${base}/w/api.php?action=query&format=json&formatversion=2&origin=*`;
      const r = await get(`${api}&prop=categories&clshow=!hidden&cllimit=50&redirects=1&titles=${encodeURIComponent(title)}`);
      const cats = (r.query?.pages?.[0]?.categories || []).map((c) => c.title);
      if (!cats.length) return [];
      const info = await get(`${api}&prop=categoryinfo&titles=${encodeURIComponent(cats.join('|'))}`);
      const n = Object.fromEntries((info.query?.pages || []).map((p) => [p.title, p.categoryinfo?.pages || 0]));
      return cats.map((c) => ({ name: E2KLang.ref(lang, c.replace(/^[^:]+:/, '')), count: n[c] || 0 })).filter((c) => c.count > 0);
    },
    // The articles in a category (not its subcategories), up to `max`.
    async categoryMembers(ref, max = 2000) {
      const { lang, title: name, base } = at(ref);
      const out = [];
      let cont = '';
      do {
        const r = await get(`${base}/w/api.php?action=query&format=json&formatversion=2&origin=*&list=categorymembers&cmtype=page&cmnamespace=0&cmlimit=500`
          + `&cmtitle=${encodeURIComponent('Category:' + name)}${cont ? `&cmcontinue=${encodeURIComponent(cont)}` : ''}`);
        out.push(...(r.query?.categorymembers || []).map((m) => E2KLang.ref(lang, m.title)));
        cont = r.continue?.cmcontinue || '';
      } while (cont && out.length < max);
      return out.slice(0, max);
    },
    // How often each article was read over the last 30 days ({ title: views }), 50 titles a request.
    // (All from one category, so all in one language.)
    async pageviews(refs) {
      const { lang, base } = at(refs[0] || ''), titles = refs.map((r) => at(r).title);
      const views = {};
      for (let i = 0; i < titles.length; i += 50) {
        const r = await get(`${base}/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=pageviews&pvipdays=30`
          + `&titles=${encodeURIComponent(titles.slice(i, i + 50).join('|'))}`);
        for (const p of r.query?.pages || []) views[E2KLang.ref(lang, p.title)] = Object.values(p.pageviews || {}).reduce((a, b) => a + (b || 0), 0);
      }
      return views;
    },
  };
})();
