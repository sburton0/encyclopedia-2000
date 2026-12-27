// The automated test scenarios. Each one starts the real app with its own fresh profile (or the profile a previous
// scenario left behind, for "restart" tests), drives it, and records checks and screenshots. run.js runs them.
//   name:        what to pass to `npm run test:app -- --only <name>`
//   route:       the page the app opens on (E2K_ROUTE)
//   setup(ctx):  files for the profile before the app starts: { library, settings } (library.json and settings.json)
//   reuse:       start from the profile another scenario left (a restart)
//   needs:       'fixture' when the scenario needs the small test library that "download" saves
//   env:         extra environment (E2K_LIBRARY_TEST=1 adds the tiny Ray Charles library, 3 MB), or a function of the
//                profile's folder that returns it
//   only:        a platform ('win32', 'darwin', 'linux') when the scenario only applies there
//   run(t):      the test; t is described in runner.js
//   after(ctx):  runs in run.js once the app has quit
// The offline library has had the most problems, so most scenarios are about it: downloading, pausing, resuming after a
// quit, cancelling, moving, a library going missing and coming back, no connection, and Offline mode.
const fs = require('fs');
const path = require('path');
const os = require('os');
// Whether a saved file is a picture (JPEG, PNG, GIF, WebP, or SVG), from its first bytes, and its size.
const savedPicture = (file) => {
  try { const b = fs.readFileSync(file); return { size: b.length, picture: /^(\xff\xd8\xff|\x89PNG|GIF8|RIFF....WEBP|<\?xml|<svg)/.test(b.subarray(0, 16).toString('latin1')) }; } catch { return { size: 0, picture: false }; }
};
// Waits for a saved file to appear.
const savedFile = async (t, file) => { for (let i = 0; i < 100 && !fs.existsSync(file); i++) await t.sleep(200); await t.sleep(300); return savedPicture(file); };

const KNOTS = 'wikipedia_en_knots';            // 18 MB: big enough to pause or quit partway (Ray Charles is one piece)
// A button by its text, in the newest window first (a question is on top of the window that asked it).
const label = (q) => `[...document.querySelectorAll('.overlay')].reverse().flatMap((o) => [...o.querySelectorAll('button')]).filter((b) => b.getClientRects().length).find((b) => b.textContent.trim() === ${JSON.stringify(q)})`;
const openLibrary = async (t) => { await t.js('E2KLibrary.open(E2K);'); await t.waitFor('document.querySelector(".offline .inst, .wz h2")'); await t.sleep(1200); };
// The test library's row in Kiwix's catalog has arrived (its packs are for one language at a time).
const catalogIn = (t, id = 'test') => t.waitFor(`(async () => !!(await window.e2k.library.state()).packs.find((p) => p.id === '${id}')?.url)()`, 20000);
const { makeZim, GERMAN } = require('./make-zim.js');
// The made-up German library, as if it were installed (or a file of the user's own).
const germanIn = (dir, own = false) => {
  const file = 'wikipedia_de_top_maxi_2026-12.zim';
  fs.mkdirSync(dir, { recursive: true });
  const size = makeZim(path.join(dir, file), GERMAN);
  return { dir, current: { pack: 'de:top_maxi', file, date: '2026-12-01', size, ...(own ? { own } : {}) }, download: null, checked: 0 };
};
// A stand-in for Kiwix: a catalog of the libraries given ({ name, flavour, size } and, for ones that can be downloaded,
// data), each sent at about `rate` bytes a second. No internet, and slow enough to look around during a download.
async function standIn(port, libs, rate = 3e6) {
  const http = require('http'), crypto = require('crypto'), P = 256 * 1024, base = `http://127.0.0.1:${port}/zim/`;
  const fileOf = (l) => `${l.name}_${l.flavour}_2026-12.zim`, asked = [];
  const server = http.createServer(async (q, r) => {
    const u = new URL(q.url, base), lib = libs.find((l) => u.pathname.includes(fileOf(l)));
    if (u.pathname === '/catalog') {
      asked.push(u.searchParams.get('name'));
      return r.end('<feed>' + libs.filter((l) => l.name === u.searchParams.get('name')).map((l) => `<entry><name>${l.name}</name><flavour>${l.flavour}</flavour><updated>2026-12-01T00:00:00Z</updated><link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="${base}${fileOf(l)}" length="${l.size || l.data.length}"/></entry>`).join('') + '</feed>');
    }
    if (!lib?.data) { r.statusCode = 404; return r.end(); }
    if (u.pathname.endsWith('.meta4')) {
      const hashes = []; for (let i = 0; i < lib.data.length; i += P) hashes.push(crypto.createHash('sha1').update(lib.data.subarray(i, i + P)).digest('hex'));
      return r.end(`<metalink><file><size>${lib.data.length}</size><pieces length="${P}" type="sha-1">${hashes.map((x) => `<hash>${x}</hash>`).join('')}</pieces><url priority="1">${base}${fileOf(lib)}</url></file></metalink>`);
    }
    const m = /bytes=(\d+)-(\d+)/.exec(q.headers.range || ''), part = lib.data.subarray(+m[1], +m[2] + 1);
    r.statusCode = 206;
    for (let i = 0; i < part.length && !r.destroyed; i += P / 2) { r.write(part.subarray(i, i + P / 2)); await new Promise((ok) => setTimeout(ok, (P / 2 / rate) * 1000)); }
    r.end();
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return { asked, close: () => { server.closeAllConnections?.(); server.close(); } };
}
// German Essentials (with a real file behind it) and the other German and English libraries, at their real sizes.
const germanCatalog = (dir, mb = 12) => {
  const file = path.join(dir, 'served.zim');
  makeZim(file, { ...GERMAN, pad: mb * 1024 * 1024 });
  const en = 'wikipedia_en_', de = 'wikipedia_de_';
  return [{ name: de + 'top', flavour: 'maxi', data: fs.readFileSync(file) }, { name: de + 'top', flavour: 'nopic', size: 1277264387 }, { name: de + 'all', flavour: 'maxi', size: 50179759187 }, { name: de + 'all', flavour: 'nopic', size: 19932013501 },
    { name: en + 'top', flavour: 'maxi', size: 7.7e9 }, { name: en + 'top', flavour: 'nopic', size: 3.5e9 }, { name: en + 'all', flavour: 'maxi', size: 127e9 }, { name: en + 'all', flavour: 'nopic', size: 52.7e9 }];
};
// What's New belongs to one release (0.6.3); the bug-fix releases after it don't show it by themselves, only from Help.
const WHATS_NEW_FOR = /version: '([\d.]+)'/.exec(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'parts', 'whats-new.js'), 'utf8'))[1];
// As if the last version seen was 0.4: it shows once the page loads again, if this is its release; if not, it must stay
// away, and is opened from the menu.
const whatsNewOpen = async (t) => {
  const ver = await t.js('return (await window.e2k.appInfo()).version;'), own = ver.split('-')[0].replace(/\.0$/, '') === WHATS_NEW_FOR;
  await t.js(`localStorage.setItem('e2k.whatsNewSeen', JSON.stringify('0.4'));`);
  t.win.webContents.reload();
  let shown = await t.waitFor('document.querySelector(".dialog.whatsnew")', own ? 10000 : 5000);
  if (!own) {
    t.check(`It doesn't show by itself (it's ${WHATS_NEW_FOR}'s; this is ${ver})`, !shown);
    await t.js('E2K.command("whatsnew");');
    shown = await t.waitFor('document.querySelector(".dialog.whatsnew")', 5000);
  }
  return { ver, own, shown };
};
// The page showing an article (while one page fades into the next, both are in the window).
const pageOf = (title) => `[...document.querySelectorAll(".page")].find((p) => (p.querySelector("h1")?.textContent || "").trim() === ${JSON.stringify(title)})`;
// No connection at all, as the page sees it (navigator.onLine false, every request failing), or back again. Offline mode
// is turned off at startup when there's no library or download, so this is how those tests go offline.
async function noNet(t, on) {
  const d = t.win.webContents.debugger;
  if (!d.isAttached()) d.attach('1.3');
  await d.sendCommand('Network.enable');
  await d.sendCommand('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await t.js('E2K.updateNet();');
}
// Every piece of text in the article on screen (not only what shows): its color against what's behind it.
const CONTRAST = `
        const parse = (c) => { const m = /rgba?\\(([\\d.]+), ([\\d.]+), ([\\d.]+)(?:, ([\\d.]+))?\\)/.exec(c); return m && { r: m[1] / 255, g: m[2] / 255, b: m[3] / 255, a: m[4] == null ? 1 : +m[4] }; };
        const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        const L = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
        const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const b = parse(getComputedStyle(e).backgroundColor); if (b && b.a > 0) { layers.push(b); if (b.a >= 0.95) break; } }
          let c = { r: 1, g: 1, b: 1 }; for (const b of layers.reverse()) c = { r: b.r * b.a + c.r * (1 - b.a), g: b.g * b.a + c.g * (1 - b.a), b: b.b * b.a + c.b * (1 - b.a) }; return c; };
        const root = document.querySelector('.content.article');
        const seen = new Set(), bad = [];
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n = 0;
        while (w.nextNode()) {
          const el = w.currentNode.parentElement;
          if (!el || seen.has(el) || !w.currentNode.textContent.trim() || el.closest('.mwe-math-element, svg, style, script')) continue;
          seen.add(el);
          if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
          const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
          const fg = parse(cs.color), bg = bgOf(el); if (!fg) continue;
          const a = L(fg), b = L(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          n++;
          if (ratio < 3) bad.push({ ratio: +ratio.toFixed(2), text: w.currentNode.textContent.trim().slice(0, 40), el: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''), fg: cs.color, bg: getComputedStyle(el).backgroundColor });
        }
        bad.sort((x, y) => x.ratio - y.ratio);
        return { n, bad: bad.length, worst: bad.slice(0, 6), recolored: document.querySelectorAll('.content.article [data-dk]').length };`;
const libFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

// Waits for a download to show progress, then calls act(); returns false if it finished before that (a very fast
// connection), so the caller can skip instead of failing.
async function whenPartway(t, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await t.lib();
    if (s.current && !s.download) return false;
    if (s.download && s.download.received > 0 && s.download.received < s.download.size) return true;
    await t.sleep(40);
  }
  return false;
}
async function waitInstalled(t, ms = 120000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await t.lib();
    if (s.current && !s.download) return s;
    if (s.download && s.download.status === 'error') return s;
    await t.sleep(300);
  }
  return t.lib();
}

module.exports = [
  // ---------- general ----------
  {
    name: 'home', group: 'General', title: 'Home loads online',
    route: 'home',
    async run(t) {
      t.check('Almanac events appear', await t.waitFor('document.querySelectorAll(".home .alm .ev").length >= 3', 20000));
      t.check('Today\'s discovery has an article', await t.waitFor('(document.querySelector(".home")?.innerText || "").includes("Read the full article")', 15000));
      t.check('The light says Online', /Online/.test(await t.net()), await t.net());
      await t.shot('home');
    },
  },
  {
    name: 'home-no-picture', group: 'General', title: 'Home: a featured article without a picture shows no empty circle; its text takes the room',
    route: 'article/Moon',   // Home's feed isn't fetched yet, so it can be given one without a picture
    async run(t) {
      await t.waitFor('window.Wiki && window.E2K', 15000);
      await t.js(`const real = Wiki.featured;
        Wiki.featured = async (d) => { const f = structuredClone(await real(d)); if (f.tfa) { delete f.tfa.thumbnail; delete f.tfa.originalimage; } return f; };
        E2K.go('home');`);
      t.check('Today’s discovery has its article', await t.waitFor('(document.querySelector(".home .disc")?.innerText || "").includes("Read the full article")', 20000));
      await t.waitFor('document.querySelector(".home .disc .thumb").hidden', 10000);   // once the day's article is in
      const m = await t.js('const th = document.querySelector(".home .disc .thumb"), tx = document.querySelector(".home .disc .row > div"); return { hidden: th.hidden, shown: th.getBoundingClientRect().width > 0, textLeft: Math.round(tx.getBoundingClientRect().left), rowLeft: Math.round(th.parentElement.getBoundingClientRect().left) };');
      t.check('No empty circle', m.hidden && !m.shown, JSON.stringify(m));
      t.check('…the summary starts at the box’s edge instead', Math.abs(m.textLeft - m.rowLeft) <= 2, JSON.stringify(m));
      await t.sleep(600);
      await t.shot('home-no-picture');
    },
  },
  {
    name: 'infobox-symbols', group: 'General', title: 'Quick facts keeps small pictures that stand for a symbol as their text (Moon’s Symbol: ☾ or ☽), not just the “or” between them',
    route: 'article/Moon',
    async run(t) {
      t.check('Quick facts is there', await t.waitFor('document.querySelector(".facts")?.innerText.includes("Designation")', 40000));
      const facts = await t.js('return document.querySelector(".facts").innerText.replace(/\\s+/g, " ");');
      t.check('Symbol shows ☾ or ☽', /Symbol ☾ or ☽/.test(facts), (facts.match(/Symbol .{0,20}/) || [''])[0]);
      t.check('No row is left as a bare “or”', !/\bSymbol or\b/.test(facts));
    },
  },
  {
    name: 'article', group: 'General', title: 'An article (Apollo 11)',
    route: 'article/Apollo%2011',
    async run(t) {
      t.check('The article opens', await t.waitFor('/Apollo 11/.test(document.querySelector("h1")?.textContent || "") && document.querySelectorAll(".page .text p").length > 5', 40000));
      t.check('Quick facts are filled in', await t.waitFor('document.querySelectorAll(".facts .r").length >= 4', 8000));
      t.check('The Media box lists pictures', await t.waitFor('document.querySelectorAll(".mbox .mt").length >= 3', 10000));
      await t.shot('article');
      await t.command('Find in Article…', 'f');
      t.check('The find bar opens', await t.waitFor('document.querySelector(".findbar input")', 4000));
      await t.js('const i = document.querySelector(".findbar input"); i.value = "moon"; i.dispatchEvent(new Event("input", { bubbles: true }));');
      t.check('Find in Article highlights matches', await t.waitFor('document.querySelectorAll("mark.fh").length > 3', 4000));
      await t.shot('find-in-article');
      // Enter steps to the next match; Esc closes the bar and takes the highlights away.
      const at = await t.js('const i = document.querySelector(".findbar input"); const before = document.querySelector(".findbar .n").textContent; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return [before, document.querySelector(".findbar .n").textContent];');
      t.check('Enter steps to the next match', /^\d+ of \d+$/.test(at[0]) && at[0] !== at[1], at.join(' → '));
      await t.js('document.querySelector(".findbar input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));');
      t.check('Esc closes the bar and removes the highlights', await t.waitFor('!document.querySelector(".findbar") && !document.querySelector("mark.fh")', 2000));
    },
  },
  {
    name: 'search', group: 'General', title: 'Search results',
    route: 'search/moon',
    async run(t) {
      t.check('Results appear', await t.waitFor('document.querySelectorAll(".res").length >= 5', 20000));
      await t.shot('search');
    },
  },
  {
    name: 'scroll-and-top', group: 'General', title: 'Back returns to where you were; the Top button and the Home key',
    route: 'article/Apollo%2011',
    async run(t) {
      const opened = (title) => t.waitFor(`${pageOf(title)}?.querySelectorAll(".text p").length > 5`, 40000);
      const top = () => t.js('return document.querySelector(".content.article").scrollTop;');
      t.check('The article opens', await opened('Apollo 11'));
      t.check('No Top button at the top', !(await t.js('return !!document.querySelector(".totop.show");')));
      await t.js('document.querySelector(".content.article").scrollTo({ top: 3000, behavior: "instant" });');
      t.check('The Top button appears after scrolling down', await t.waitFor('document.querySelector(".totop.show")', 3000));
      const gaps = await t.js(`const b = document.querySelector(".totop").getBoundingClientRect(), c = document.querySelector(".content.article"), r = c.getBoundingClientRect();
        return { right: Math.round(r.left + c.clientWidth - b.right), bottom: Math.round(r.bottom - b.bottom) };`);
      t.check('The same space below it as to its right', gaps.right === gaps.bottom, JSON.stringify(gaps));
      await t.sleep(400);
      await t.shot('top-button');
      await t.js('E2K.openArticle("Moon");');
      t.check('A link opens another article at the top', await opened('Moon') && (await top()) === 0);
      await t.command('Back', 'ArrowLeft', { altKey: true });
      t.check('Back returns to the first article', await opened('Apollo 11'));
      await t.sleep(1500);
      const y = await top();
      t.check('…where it was scrolled to', Math.abs(y - 3000) < 5, y);
      // With animations off (Options), so it jumps: a smooth scroll can stall while the test window is in the background.
      await t.js(`localStorage.setItem('e2k.animations', 'false');`);
      await t.js('document.querySelector(".totop").click();');
      t.check('The Top button goes to the top', await t.waitFor('document.querySelector(".content.article").scrollTop === 0', 4000),
        JSON.stringify(await t.js('return { y: document.querySelector(".content.article").scrollTop, pages: document.querySelectorAll(".page").length, tops: document.querySelectorAll(".totop").length, anim: localStorage.getItem("e2k.animations") };')));
      await t.js('document.querySelector(".content.article").scrollTo({ top: 2000, behavior: "instant" });');
      await t.js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));');
      t.check('Home goes to the top', await t.waitFor('document.querySelector(".content.article").scrollTop === 0', 4000), await top());
      await t.js(`localStorage.setItem('e2k.theme', JSON.stringify('classic')); E2K.applyPrefs();`);
      await opened('Apollo 11');
      await t.sleep(1000);
      t.check('Classic: the subtitle isn’t cut off', await t.js('const d = document.querySelector(".band .desc"); return d.textContent.length > 0 && d.scrollHeight <= d.clientHeight;'));
    },
  },
  {
    name: 'article-speed', group: 'General', title: 'Articles come from Wikipedia’s ready copy (no Accept-Language header), and how long they take',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 15000);
      const wc = t.win.webContents;
      const sent = {};
      wc.debugger.attach('1.3');
      await wc.debugger.sendCommand('Network.enable');
      wc.debugger.on('message', (_e, m, p) => {
        if (m === 'Network.requestWillBeSentExtraInfo' && /en\.wikipedia\.org/.test(p.headers[':authority'] || p.headers.host || '')) {
          sent[p.headers[':path'] || ''] = Object.keys(p.headers).some((k) => k.toLowerCase() === 'accept-language');
        }
      });
      const times = [];
      for (const title of ['Moon', 'Cat', 'United States']) {
        await t.js(`performance.clearMarks(); E2K.openArticle(${JSON.stringify(title)});`);
        await t.waitFor('performance.getEntriesByName("article:done").length', 20000);
        times.push(`${title} ${Math.round(await t.js('const m = (n) => performance.getEntriesByName("article:" + n)[0]?.startTime; return m("done") - m("start");'))} ms`);
      }
      const pages = Object.entries(sent).filter(([p]) => p.includes('/page/html/'));
      t.check('Article requests to Wikipedia carry no Accept-Language header', pages.length >= 3 && pages.every(([, lang]) => !lang),
        pages.map(([p, lang]) => `${p.split('/').pop()}: ${lang ? 'sent' : 'none'}`).join(', '));
      t.check('Each article is ready within 3 seconds', times.every((x) => Number(x.split(' ').at(-2)) < 3000), times.join(', '));
    },
  },
  {
    name: 'articles-page', group: 'General', title: 'Articles: eight random articles show together in under 2 seconds, with their opening text in under 5 (Wikipedia takes a second or more to make it, once 3.5 s on the lab), from two requests to Wikipedia each time (bursts of single random requests are refused; asking for opening text with the random articles took Wikipedia up to 3 s), each picture at the top of its card',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 15000);
      // Count the requests for random articles.
      await t.js(`window.__randoms = 0; const f = window.fetch; window.fetch = (u, ...a) => { if (/random/.test(String(u))) window.__randoms++; if (/prop=extracts/.test(String(u))) window.__openings++; return f(u, ...a); }; window.__openings = 0;`);
      const times = [], texts = [];
      for (let i = 0; i < 3; i++) {
        const t0 = Date.now();
        // Shuffle draws a new grid; the old one is marked so the wait can't count its cards.
        await t.js(i ? 'document.querySelector(".cards").dataset.old = 1; document.querySelector(".tools .bbtn").click();' : 'E2K.go("explore")');
        await t.waitFor('document.querySelectorAll(".cards:not([data-old]) .card:not(.ghost)").length === 8', 15000);
        times.push(Date.now() - t0);
        await t.waitFor('!document.querySelector(".cards:not([data-old]) .card p.wait")', 15000);
        texts.push(Date.now() - t0);
      }
      t.check('Eight cards each time, with different articles', await t.js('const ts = [...document.querySelectorAll(".cards .card b")].map((b) => b.textContent); return ts.length === 8 && new Set(ts).size === 8;'));
      t.check('The cards show within 2 seconds', times.every((ms) => ms < 2000), times.map((ms) => `${ms} ms`).join(', '));
      t.check('…and their opening text within 5', texts.every((ms) => ms < 5000), texts.map((ms) => `${ms} ms`).join(', '));
      t.check('Most cards have opening text', await t.js('return [...document.querySelectorAll(".cards .card p")].filter((p) => p.textContent.length > 20).length >= 6;'));
      const n = await t.js('return [window.__randoms, window.__openings];');
      t.check('Few requests to Wikipedia per page of cards: the articles (a second or third batch only when the first lacks eight with pictures), then their opening text', n[0] >= 3 && n[0] <= 9 && n[1] === 3, `${n[0]} for articles, ${n[1]} for opening text`);
      t.check('Every card has a picture', await t.js('return [...document.querySelectorAll(".cards:not([data-old]) .card .ph")].every((p) => /url\\(/.test(p.style.backgroundImage));'));
      // A card stretched to the tallest in its row keeps its picture at the top, with no white gap above it.
      const gaps = await t.js('return [...document.querySelectorAll(".cards .card")].map((c) => Math.round(c.querySelector(".ph").getBoundingClientRect().top - c.getBoundingClientRect().top));');
      t.check('Every picture sits at the top of its card', gaps.every((g) => g <= 1), `gaps above the pictures: ${gaps.join(', ')} px`);
      await t.shot('articles');
    },
  },
  {
    name: 'speech-untouched', group: 'General', title: 'The computer\'s speech isn\'t touched until something is spoken (on Linux, any call starts speech-dispatcher, which logs about 1 MB each time)',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 15000);
      // Count every call to the speech API from here on.
      await t.js(`window.__speech = []; for (const k of ['cancel', 'speak', 'getVoices', 'pause', 'resume']) { const f = speechSynthesis[k].bind(speechSynthesis); speechSynthesis[k] = (...a) => { window.__speech.push(k); return f(...a); }; }`);
      for (const r of ['article/Moon', 'explore', 'onthisday', 'myarticles/history', 'home']) {
        await t.js(`E2K.go(${JSON.stringify(r)});`);
        await t.sleep(r.startsWith('article') ? 3000 : 1200);
      }
      const calls = await t.js('return window.__speech;');
      t.check('Five screens opened, and the speech API wasn\'t called once', calls.length === 0, calls.join(', '));
    },
  },
  {
    name: 'browse-keep', group: 'General', title: 'Browse keeps its cards when you come back (Back, the location bar, a new theme); Shuffle and the toolbar pick new ones',
    route: 'explore', size: '1000x660',   // small enough that the cards scroll
    async run(t) {
      const cards = 'return [...document.querySelectorAll(".cards .card:not(.ghost) b")].map((b) => b.textContent).join(" | ");';
      const ready = async () => { await t.waitFor('document.querySelectorAll(".cards .card:not(.ghost)").length === 8', 20000); await t.sleep(300); return t.js(cards); };
      const first = await ready();
      await t.js('document.querySelector(".content").scrollTop = 200;');
      await t.sleep(200);
      // Open the last card, then Back.
      await t.js('[...document.querySelectorAll(".cards .card")].pop().click();');
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      await t.js('E2K.command("back");');
      const back = await ready();
      const y = await t.js('return document.querySelector(".content").scrollTop;');
      t.check('Back from an article: the same eight cards', back === first, `${first}\n→ ${back}`);
      t.check('…scrolled where you were', y > 150, y);
      // Again, returning with the location bar's Browse step.
      await t.js('document.querySelector(".cards .card").click();');
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      await t.js('[...document.querySelectorAll("#crumbs a")].find((a) => a.textContent === "Browse").click();');
      t.check('The location bar\'s Browse step: the same eight cards', (await ready()) === first);
      // A new theme redraws the screen: still the same cards.
      await t.js('localStorage.setItem("e2k.theme", "\\"ocean\\""); E2K.applyPrefs();');
      await t.sleep(1500);
      t.check('A new theme (the screen redraws): the same eight cards', (await ready()) === first);
      await t.js('localStorage.setItem("e2k.theme", "\\"bloom\\""); E2K.applyPrefs();');
      await t.sleep(1500);
      // Shuffle picks new ones, and Back then shows those.
      await t.js('document.querySelector(".cards").dataset.old = 1; document.querySelector(".tools .bbtn").click();');
      await t.waitFor('document.querySelectorAll(".cards:not([data-old]) .card:not(.ghost)").length === 8', 20000);
      const shuffled = await t.js(cards);
      t.check('Shuffle: eight new cards', shuffled !== first, shuffled);
      // Opening Browse afresh from the toolbar picks new ones too.
      await t.js('document.querySelector(".cards").dataset.old = 1; E2K.command("explore");');
      await t.waitFor('document.querySelectorAll(".cards:not([data-old]) .card:not(.ghost)").length === 8', 20000);
      t.check('Browse from the toolbar: a fresh set', (await t.js(cards)) !== shuffled);
      t.check('Every card has a picture', await t.js('return [...document.querySelectorAll(".cards .card .ph")].every((p) => /url\\(/.test(p.style.backgroundImage));'));
    },
  },
  {
    name: 'lead-picture-once', group: 'General', title: 'An article\'s top picture isn\'t repeated in its opening section (Photosynthesis), and takes that copy\'s caption',
    route: 'article/Photosynthesis',
    async run(t) {
      const look = () => t.js(`const file = (u) => (/\\/(?:thumb\\/)?[0-9a-f]\\/[0-9a-f]{2}\\/([^/?#]+)/.exec(u || '') || [])[1] || '';
        const lead = file(document.querySelector('.content.article .media .frame img')?.getAttribute('src'));
        const opening = []; for (const el of document.querySelector('.content.article .text').children) { if (el.tagName === 'H2' || el.querySelector('h2')) break; opening.push(el); }
        const copies = opening.flatMap((el) => [...el.querySelectorAll('figure img'), ...(el.matches('figure') ? [el.querySelector('img')] : [])]).filter((i) => i && file(i.getAttribute('src')) === lead).length;
        return { lead, copies, cap: document.querySelector('.content.article .media .cap')?.textContent || '' };`);
      await t.waitFor('document.querySelector(".content.article .media .cap")', 30000);
      await t.sleep(1000);
      const ps = await look();
      t.check('Photosynthesis: the diagram is shown once', ps.lead && ps.copies === 0, JSON.stringify(ps));
      t.check('…with the caption from the article ("Schematic of photosynthesis in plants…")', /^Schematic of photosynthesis/.test(ps.cap), ps.cap);
      await t.shot('photosynthesis');
      await t.js('E2K.go(E2K.route("article", "Moon"));');
      await t.waitFor('document.querySelector(".content.article .media .cap") && /^Moon/.test(document.querySelector(".content.article .media .cap").textContent)', 30000);
      const moon = await look();
      t.check('Moon (its picture is in the infobox): unchanged', moon.cap === 'Moon, Natural satellite orbiting Earth' && moon.copies === 0, JSON.stringify(moon));
      // The copy can be one of several pictures in a box: only it goes, and the box keeps the others.
      await t.js('E2K.go(E2K.route("article", "Climate change"));');
      await t.waitFor('document.querySelector(".content.article .media .cap") && document.querySelector(".content.article .text .tmulti")', 30000);
      await t.sleep(800);
      const cc = await t.js(`const file = (u) => (/\\/(?:thumb\\/)?[0-9a-f]\\/[0-9a-f]{2}\\/([^/?#]+)/.exec(u || '') || [])[1] || '';
        const lead = file(document.querySelector('.content.article .media .frame img')?.getAttribute('src'));
        const imgs = [...document.querySelectorAll('.content.article .text img')];
        return { copies: imgs.filter((i) => file(i.getAttribute('src')) === lead).length, boxPictures: document.querySelector('.content.article .text .tmulti').querySelectorAll('img').length };`);
      t.check('Climate change: the copy inside a box of pictures goes, and the box keeps its other pictures', cc.copies === 0 && cc.boxPictures >= 1, JSON.stringify(cc));
      await t.shot('climate-change');
    },
  },
  {
    name: 'floating-boxes', group: 'General', title: 'Boxes Wikipedia floats beside the text (an album’s review scores) float in the article, with the text beside them',
    route: 'article/Phoenix (Pedro the Lion album)',
    async run(t) {
      const page = pageOf('Phoenix (Pedro the Lion album)');
      t.check('The article opens', await t.waitFor(`/fifth studio album/.test(${page}?.querySelector(".text")?.textContent || "")`, 20000));
      await t.sleep(800);
      const r = await t.js(`const p = ${page}, box = [...p.querySelectorAll('.text table.floatright')].find((t) => /Professional ratings/.test(t.innerText));
        if (!box) return null;
        const lead = [...p.querySelectorAll('.text p')].find((x) => /fifth studio album/.test(x.textContent)), b = box.getBoundingClientRect(), l = lead.getBoundingClientRect();
        return { float: getComputedStyle(box).float, boxRight: Math.round(b.right), leadLeft: Math.round(l.left), leadTop: Math.round(l.top), boxTop: Math.round(b.top), boxBottom: Math.round(b.bottom), textRight: Math.round(p.querySelector('.text').getBoundingClientRect().right) };`);
      if (!r) return t.skip('The ratings box floats', 'Wikipedia no longer puts a ratings box in this article');
      t.check('The ratings box floats right', r.float === 'right' && r.boxRight >= r.textRight - 4, JSON.stringify(r));
      t.check('…and the opening paragraph runs beside it, not below it', r.leadTop < r.boxBottom, JSON.stringify(r));
      await t.shot('ratings-box');
    },
  },
  {
    name: 'right-click', group: 'General', title: 'The right-click menu: on the page, selected text, a link, a picture, and the Find box; Edit › Copy',
    route: 'article/Moon',
    async run(t) {
      const opened = (title) => t.waitFor(`${pageOf(title)}?.querySelectorAll(".text p").length > 5`, 40000);
      // Right-clicks the element the expression finds (at its middle, or at x, y), and returns the menu's items.
      const ctx = (el, at = '') => t.js(`const el = ${el}; const r = el.getBoundingClientRect();
        const [x, y] = ${at || '[r.left + r.width / 2, r.top + r.height / 2]'};
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y }));
        return [...document.querySelectorAll('.menu.ctx .mi')].map((m) => m.firstChild.textContent + (m.classList.contains('disabled') ? ' (off)' : ''));`);
      // Picks a menu item as a mouse does (mousedown, then click), which leaves the selection alone.
      const pick = (label) => t.js(`const m = [...document.querySelectorAll('.menu.ctx .mi')].find((m) => m.firstChild.textContent.startsWith(${JSON.stringify(label)}));
        m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); m.click();`);
      // Waits up to 2 seconds for the clipboard to hold this text.
      const clipped = async (want) => { for (let i = 0; i < 20; i++) { if (String(await t.clipText()).trim() === want) return true; await t.sleep(100); } return false; };
      const page = `${pageOf('Moon')}`;
      t.check('The article opens', await opened('Moon'));
      await t.sleep(800);
      const blank = await ctx(`${page}.querySelector('.content.article')`, '[r.left + 6, r.top + 120]');
      t.check('On the page: Back, Forward, Back to the Top, Select All, Find, Print',
        ['Back (off)', 'Forward (off)', 'Back to the Top', 'Select All', 'Find in Article…', 'Print Preview…', 'Print…'].every((l) => blank.includes(l)), blank.join(', '));
      const box = await t.js(`const m = document.querySelector('.menu.ctx'), r = m.getBoundingClientRect();
        return { size: getComputedStyle(m).fontSize, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };`);
      t.check('It’s the menus’ size (12 px), inside the window', box.size === '12px' && box.inside, JSON.stringify(box));
      await t.sleep(300);                     // drawn before the screenshot
      await t.shot('right-click-page');
      await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
      t.check('Escape closes it', !(await t.js('return !!document.querySelector(".menu.ctx");')));

      // Selected text: Copy and Look Up, which searches for it.
      const words = await t.js(`const p = [...${page}.querySelectorAll('.text p')].find((p) => p.textContent.length > 200);
        const n = [...p.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim().split(' ').length > 3);
        const s = n.textContent.indexOf(' ') + 1, w = n.textContent.slice(s).split(' ').slice(0, 2).join(' ');
        const r = document.createRange(); r.setStart(n, s); r.setEnd(n, s + w.length);
        getSelection().removeAllRanges(); getSelection().addRange(r); window.__sel = r; return w.trim();`);
      const text = await ctx(`${page}.querySelector('.text')`, '(() => { const b = window.__sel.getBoundingClientRect(); return [b.left + 2, b.top + 2]; })()');
      await t.sleep(300);
      t.check('On selected text: Copy and Look Up', text.includes('Copy') && text.includes(`Look Up “${words}”`), text.join(', '));
      await t.shot('right-click-text');
      t.setClip('');
      await pick('Copy');
      t.check('Copy copies the selected words', await clipped(words), await t.clipText());
      await ctx(`${page}.querySelector('.text')`, '(() => { const b = window.__sel.getBoundingClientRect(); return [b.left + 2, b.top + 2]; })()');
      await pick('Look Up');
      t.check('Look Up searches for the words', await t.waitFor(`document.querySelector('.band h1')?.textContent.includes(${JSON.stringify(words)})`, 15000));

      // A link: Open opens the article.
      await t.command('Back', 'ArrowLeft', { altKey: true });
      t.check('(Back to the article)', await opened('Moon'));
      await t.sleep(800);
      const link = `${pageOf('Moon')}.querySelector('.text p a[data-title]')`;
      const title = await t.js(`return ${link}.dataset.title;`);
      const onLink = await ctx(link);
      t.check('On a link: Open, Open on Wikipedia, Copy Link', ['Open', 'Open on Wikipedia', 'Copy Link'].every((l) => onLink.includes(l)), onLink.join(', '));
      await pick('Copy Link');
      t.check('Copy Link copies its Wikipedia address', await clipped(`https://en.wikipedia.org/wiki/${title.replace(/ /g, '_')}`), await t.clipText());
      await ctx(link);
      await pick('Open');
      t.check('Open opens the linked article', await opened(title), title);

      // A picture: View Picture opens it.
      await t.command('Back', 'ArrowLeft', { altKey: true });
      await opened('Moon');
      await t.sleep(800);
      const onPic = await ctx(`${pageOf('Moon')}.querySelector('.media img')`);
      t.check('On a picture: View Picture, Copy Picture, Save Picture As…', ['View Picture', 'Copy Picture', 'Save Picture As…'].every((l) => onPic.includes(l)), onPic.join(', '));
      t.setClip('');
      await pick('Copy Picture');
      let pic = false;
      for (let i = 0; i < 30 && !pic; i++) { await t.sleep(100); pic = await t.clipImage(); }
      t.check('Copy Picture copies the picture', pic);
      // Save Picture As… downloads the full picture (the Save dialog is answered by the test).
      const saved = path.join(t.out, 'saved-lead.jpg');
      t.saveTo(saved);
      await ctx(`${pageOf('Moon')}.querySelector('.media img')`);
      await pick('Save Picture As…');
      const lead = await savedFile(t, saved);
      t.check('Save Picture As… saves the picture', lead.picture, JSON.stringify(lead));
      t.check('…the full picture, not the small copy', lead.size > 150000, lead.size);
      t.check('…suggesting the picture’s own name', /^[^/]+\.(jpe?g|png)$/i.test(t.saveAsked[0] || '') && !/px-/.test(t.saveAsked[0]), t.saveAsked[0]);
      t.check('…and says so', await t.waitFor('/Picture saved/.test(document.querySelector("#status")?.textContent || document.body.innerText)', 4000));
      await ctx(`${pageOf('Moon')}.querySelector('.media img')`);
      await pick('View Picture');
      t.check('View Picture opens it', await t.waitFor('document.querySelector(".overlay img")', 5000));
      // In the enlarged picture: Copy Picture and Save Picture As….
      await t.waitFor('document.querySelector(".overlay img")?.complete', 8000);
      const inViewer = await ctx(`document.querySelector('.overlay img')`);
      t.check('On an enlarged picture: Copy Picture, Save Picture As…', inViewer.join(', ') === 'Copy Picture, Save Picture As…', inViewer.join(', '));
      await t.sleep(300);
      await t.shot('right-click-enlarged');
      const saved2 = path.join(t.out, 'saved-enlarged.jpg');
      t.saveTo(saved2);
      await pick('Save Picture As…');
      const big = await savedFile(t, saved2);
      t.check('…and it saves', big.picture && big.size > 20000, JSON.stringify(big));
      t.check('The enlarged picture is still open', await t.js('return !!document.querySelector(".overlay img");'));
      await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
      // The media viewer (a picture from the article's Media).
      await t.waitFor('!document.querySelector(".overlay")', 3000);
      await t.js(`${pageOf('Moon')}.querySelector('button.mt.image').click();`);
      if (await t.waitFor('document.querySelector(".mstage img")?.complete', 10000)) {
        const inMedia = await ctx(`document.querySelector('.mstage img')`);
        t.check('In the media viewer: Copy Picture, Save Picture As…', inMedia.join(', ') === 'Copy Picture, Save Picture As…', inMedia.join(', '));
        // Escape closes the menu first, then the viewer.
        await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
        t.check('Escape closes the menu and leaves the viewer open', await t.js('return !document.querySelector(".menu.ctx") && !!document.querySelector(".mviewer");'));
        await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
        await t.waitFor('!document.querySelector(".overlay")', 3000);
      } else t.check('The media viewer opens a picture', false, await t.js('return document.querySelector(".overlay")?.className || "no viewer";'));

      // The Find box: Cut and Copy are off with nothing selected.
      await t.js(`const q = document.querySelector('#q'); q.value = ''; q.blur();`);
      const field = await ctx(`document.querySelector('#q')`);
      t.check('In the Find box: Cut, Copy, Paste, Select All', ['Cut (off)', 'Copy (off)', 'Paste', 'Select All'].every((l) => field.includes(l)), field.join(', '));
      await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
      const q = (code) => t.js(`const q = document.querySelector('#q'); ${code}`);
      await q(`q.focus(); q.value = 'hello world'; q.setSelectionRange(0, 5);`);
      await ctx(`document.querySelector('#q')`);
      await pick('Copy');
      t.check('Copy in the Find box', await clipped('hello'), await t.clipText());
      await q(`q.focus(); q.setSelectionRange(6, 11);`);
      await ctx(`document.querySelector('#q')`);
      await pick('Cut');
      t.check('Cut in the Find box', await clipped('world') && (await q('return q.value;')) === 'hello ', await q('return q.value;'));
      await ctx(`document.querySelector('#q')`);
      await pick('Paste');
      t.check('Paste in the Find box', await t.waitFor(`document.querySelector('#q').value === 'hello world'`, 3000), await q('return q.value;'));
      await ctx(`document.querySelector('#q')`);
      await pick('Select All');
      t.check('Select All in the Find box', (await q('return q.value.slice(q.selectionStart, q.selectionEnd);')) === 'hello world');
      // The menu bar's Edit › Copy (Windows and Linux; on a Mac it's the system's own).
      if (t.platform !== 'darwin') {
        await q(`q.value = ''; q.blur();`);
        await t.js(`const n = [...${page}.querySelectorAll('.text p')].find((p) => p.textContent.length > 200).firstChild;
          const r = document.createRange(); r.selectNodeContents(n); getSelection().removeAllRanges(); getSelection().addRange(r);`);
        const want = (await t.js('return String(getSelection());')).trim();
        t.setClip('');
        await t.js(`const top = [...document.querySelectorAll('#menubar .m')].find((m) => m.firstChild.textContent === 'Edit');
          top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          const m = [...document.querySelectorAll('#menubar .menu .mi')].find((m) => m.firstChild.textContent === 'Copy');
          m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); m.click();`);
        t.check('Edit › Copy copies the selection', await clipped(want), await t.clipText());
      }

      await t.js(`localStorage.setItem('e2k.theme', JSON.stringify('classic')); E2K.applyPrefs();`);
      await opened('Moon');
      await t.sleep(1000);
      await ctx(`${pageOf('Moon')}.querySelector('.text p a[data-title]')`);
      await t.sleep(300);
      await t.shot('right-click-classic');
    },
  },
  {
    name: 'media-videos', group: 'General', title: 'The media viewer: going from one video to another, the Play button goes away',
    route: 'article/Michael%20Jackson',
    async run(t) {
      t.check('The article opens', await t.waitFor(`${pageOf('Michael Jackson')}?.querySelectorAll(".text p").length > 5`, 40000));
      const state = () => t.js(`const st = document.querySelector('.mstage'), v = st?.querySelector('video');
        return { playing: !!v && !v.paused, button: st?.classList.contains('playing') ? 'hidden' : 'shown' };`);
      t.check('Two videos in Media', await t.waitFor(`${pageOf('Michael Jackson')}.querySelectorAll('button.mt.video').length >= 2`, 15000));
      await t.js(`${pageOf('Michael Jackson')}.querySelector('button.mt.video').click();`);
      t.check('The first video plays', await t.waitFor(`!document.querySelector('.mstage video')?.paused`, 20000));
      await t.js(`document.querySelectorAll('.mviewer .mstrip button.mt.video')[1].click();`);
      t.check('The second video plays', await t.waitFor(`!document.querySelector('.mstage video')?.paused && document.querySelector('.mstage video').currentTime > 0.5`, 25000));
      await t.sleep(1000);
      const s = await state();
      t.check('…without the Play button over it', s.playing && s.button === 'hidden', JSON.stringify(s));
      await t.shot('second-video');
    },
  },
  {
    name: 'wikipedia-503', group: 'General', title: 'Wikipedia answers with a server error (503): the article still opens',
    route: 'home',
    async run(t) {
      // Wikipedia's article service fails the first time (then a second later it works), then always.
      await t.js(`const real = window.fetch; window.__html = { n: 0, mode: 'once' };
        window.fetch = (url, ...rest) => {
          if (String(url).includes('/api/rest_v1/page/html/')) {
            window.__html.n++;
            if (window.__html.mode === 'always' || window.__html.n === 1) return Promise.resolve(new Response('Service Temporarily Unavailable', { status: 503 }));
          }
          return real(url, ...rest);
        };`);
      const opened = (title) => t.waitFor(`${pageOf(title)}?.querySelectorAll(".text p").length > 5`, 25000);
      await t.js('E2K.openArticle("Moon");');
      t.check('One failure: it tries again and the article opens', await opened('Moon'));
      t.check('…after a second try', (await t.js('return window.__html.n;')) === 2, await t.js('return window.__html.n;'));
      await t.js(`window.__html.mode = 'always';`);
      await t.js('E2K.openArticle("Saturn");');
      t.check('Always failing: the article comes from Wikipedia’s other service', await opened('Saturn'));
      t.check('…with its sections', await t.js(`return ${pageOf('Saturn')}.querySelectorAll(".text h2").length >= 4;`));
      await t.sleep(800);                     // the page fades in
      await t.shot('article-after-503');
    },
  },
  {
    name: 'themes', group: 'General', title: 'Every theme on Home',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelectorAll(".home .alm .ev").length >= 3', 20000);
      for (const id of ['bloom', 'aurora', 'sunset', 'disc', 'ocean', 'library', 'classic']) {
        await t.js(`localStorage.setItem('e2k.theme', JSON.stringify('${id}')); E2K.applyPrefs();`);
        await t.sleep(1500);
        await t.shot(`theme-${id}`);
      }
      await t.js(`localStorage.setItem('e2k.theme', JSON.stringify('bloom')); E2K.applyPrefs();`);
    },
  },
  {
    name: 'activities', group: 'General', title: 'Games and activities open',
    route: 'home',
    async run(t) {
      const routes = [['game/starchart', 'Star Chart'], ['activity/periodic-table', 'Periodic Table'], ['activity/solar-system', 'Solar System'],
        ['activity/birthday', 'The Day You Were Born'], ['activity/lifelines', 'Lifelines'], ['activity/world-clock', 'World Clock'],
        ['activity/almanac', 'Almanac Calendar'], ['world', 'World Explorer']];
      for (const [r, name] of routes) {
        await t.js(`E2K.go(${JSON.stringify(r)});`);
        await t.sleep(2500);
        const len = await t.js('return (document.querySelector("#view")?.innerText || "").length;');
        t.check(`${name} opens`, len > 100, `${len} characters on the page`);
        await t.shot(r.replace(/\//g, '-'));
      }
    },
  },
  {
    name: 'games-in-activities', group: 'General', title: 'Games are part of Activities (first, with their own button); Home’s shelf has My Articles; someone new sees what My Articles is for',
    route: 'home',
    async run(t) {
      await t.js('E2K.go("activities");');
      await t.waitFor('document.querySelector(".act-group")', 10000);
      const info = await t.js(`const g = [...document.querySelectorAll(".act-group")];
        return { first: g[0]?.dataset.cat, head: g[0]?.querySelector("h3")?.innerText, cards: g[0]?.querySelectorAll(".gcard").length, play: g[0]?.querySelector(".gplay")?.textContent,
          chips: [...document.querySelectorAll(".band .wx-chip")].map((c) => c.textContent), rail: document.querySelector(".page .rail h4")?.textContent,
          desc: document.querySelector(".band .desc")?.textContent };`);
      t.check('Games come first on the Activities page, with Play ›', info.first === 'Games' && info.cards >= 1 && info.play === 'Play ›' && /\d+ games?/.test(info.head), JSON.stringify(info));
      t.check('Games has a button in the header and leads the rail', info.chips[1] === 'Games' && info.rail === 'Games', JSON.stringify(info));
      t.check('The subtitle names games', /^Games, /.test(info.desc), info.desc);
      await t.sleep(1500);
      await t.shot('activities-games');
      await t.js('[...document.querySelectorAll(".band .wx-chip")].find((c) => c.textContent === "Games").click();');
      t.check('The Games button shows only games', await t.js('return [...document.querySelectorAll(".act-group")].filter((s) => !s.hidden).map((s) => s.dataset.cat).join() === "Games";'));
      await t.js('[...document.querySelectorAll(".band .wx-chip")].find((c) => c.textContent === "All").click();');
      await t.js('document.querySelector(".act-group[data-cat=Games] .gcard").click();');
      t.check('A game opens under Activities in the location bar', await t.waitFor('/Activities/.test(document.getElementById("crumbs").innerText) && /Star Chart/.test(document.getElementById("crumbs").innerText)', 8000),
        await t.js('return document.getElementById("crumbs").innerText;'));
      await t.js('[...document.querySelectorAll(".sc-btns .bbtn")].find((b) => /Activities/.test(b.textContent))?.click();');
      t.check('Star Chart’s ‹ Activities button goes back to Activities', await t.waitFor('document.querySelector(".act-group[data-cat=Games]")', 8000));
      await t.js('E2K.go("games");');
      t.check('The old Games page forwards to Activities', await t.waitFor('document.querySelector(".act-group[data-cat=Games]") && document.querySelector(".band h1")?.textContent === "Activities"', 8000));
      // A Mac writes it ⌘5.
      t.check('The Activities button’s tooltip gives Ctrl+5', await t.js(`return document.querySelector('.tbtn[data-cmd=activities]').title.includes(${JSON.stringify(process.platform === 'darwin' ? '⌘5' : 'Ctrl+5')});`));
      // Home's shelf: My Articles where Games was.
      await t.js('E2K.go("home");');
      await t.waitFor('document.querySelector(".home .shelf .orb")', 10000);
      const orbs = await t.js('return [...document.querySelectorAll(".home .shelf .orb")].map((o) => o.textContent.trim());');
      t.check('Home’s shelf has My Articles and no Games', orbs.includes('My Articles') && !orbs.includes('Games'), JSON.stringify(orbs));
      t.check('…with Activities before My Articles, as on the toolbar', orbs.indexOf('Activities') >= 0 && orbs.indexOf('Activities') + 1 === orbs.indexOf('My Articles'), JSON.stringify(orbs));
      // Someone new: nothing saved, downloaded, or read yet.
      await t.js(`localStorage.removeItem('e2k.favorites'); localStorage.removeItem('e2k.history'); localStorage.removeItem('e2k.recent');`);
      t.win.webContents.reload();
      await t.waitFor('document.querySelector(".home .shelf .orb")', 15000);
      await t.js('[...document.querySelectorAll(".home .shelf .orb")].find((o) => o.textContent.trim() === "My Articles").click();');
      const welcome = await t.waitFor('document.querySelector(".myart .mwelcome")', 8000);
      t.check('The My Articles orb opens My Articles, and someone new sees what gathers there', welcome && await t.js('return /Your articles will gather here/.test(document.querySelector(".myart .mwelcome").innerText);'));
      await t.sleep(1500);
      await t.shot('my-articles-welcome');
      await t.js('document.querySelector(".myart .mwelcome .go").click();');
      t.check('Find an Article goes to the Find box', await t.waitFor('document.activeElement?.id === "q"', 3000));
      const bad = await t.axe();
      t.check('No serious accessibility problems on the welcome', !bad.length, bad.join('; '));
    },
  },
  {
    name: 'passport', group: 'General', title: 'Passport (flags and capitals): a trip of 8 answered from the keyboard earns a stamp; a bad trip doesn’t; progress is kept; it’s in Activities; its pictures are on this computer',
    route: 'activities',
    async run(t) {
      await t.waitFor('document.querySelector(".act-group[data-cat=Games]")', 10000);
      t.check('Passport is in Activities’ Games, beside Star Chart', await t.js('return [...document.querySelectorAll(".act-group[data-cat=Games] .gcard b")].map((b) => b.textContent).join() === "Star Chart,Passport";'));
      await t.js('[...document.querySelectorAll(".act-group[data-cat=Games] .gcard")].find((c) => /Passport/.test(c.textContent)).click();');
      t.check('It opens on the passport: rank, six stamp spaces, the World Tour closed', await t.waitFor('document.querySelectorAll(".pp-slot").length === 6 && document.querySelector(".pp-page .rank")?.textContent === "Tourist" && !document.querySelector(".pp-tour.open")', 15000));
      const places = await t.js('const D = window.E2KPassportData; return window.E2KWorldMap.countries.filter((c) => D[c.id]).map((c) => c.name);');
      t.check('Only countries: no territories (Puerto Rico, Bermuda, Greenland), but Denmark, Kosovo, and Vatican City', places.length >= 193 && places.length <= 200
        && !['Puerto Rico', 'Bermuda', 'Greenland', 'Åland'].some((n) => places.includes(n)) && ['Denmark', 'Kosovo', 'Vatican City'].every((n) => places.includes(n)), `${places.length} places`);
      t.check('The location bar says Passport', /Passport/.test(await t.js('return document.getElementById("crumbs").innerText;')));
      let bad = await t.axe();
      t.check('The passport: no serious accessibility problems', !bad.length, bad.join('; '));
      // Europe, all right, by the number keys.
      const answer = (region) => `const t = JSON.parse(localStorage.getItem("e2k.passport")).trips[${JSON.stringify(region)}]; return t ? t.qs[t.i].answer : -1;`;
      await t.js('[...document.querySelectorAll(".pp-slot")].find((b) => /Europe/.test(b.getAttribute("aria-label"))).click();');
      await t.waitFor('document.querySelector(".pp-ask .prompt")', 5000);
      t.check('A trip starts with focus on the question', await t.js('return document.activeElement?.classList.contains("prompt");'));
      const kinds = new Set();
      for (let i = 0; i < 8; i++) {
        await t.waitFor('document.querySelector(".pp-ask .prompt") && !document.querySelector(".pp-ch:disabled, .pp-flagch:disabled")', 5000);
        kinds.add(await t.js('return document.querySelector(".pp-flagch") ? "flags" : document.querySelector(".pp-card img") ? "flag" : "map";'));
        if (i === 2) { bad = await t.axe(); t.check('A question: no serious accessibility problems', !bad.length, bad.join('; ')); }
        const a = await t.js(answer('Europe'));
        await t.js(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "${a + 1}", bubbles: true }));`);
        await t.waitFor('document.querySelector(".pp-feedback .go")', 3000);
        if (i === 3) {
          await t.shot('passport-answered');
          const before = await t.js('return [document.querySelector(".pp-qhead small").textContent, document.querySelector(".pp-feedback").innerText, document.querySelector(".pp-qhead .sc b").textContent, document.querySelectorAll(".pp-canvas .right, .pp-canvas .wrong").length].join("|");');
          await t.js('document.querySelector(".pp-feedback .pp-lnk").click();');
          await t.waitFor('document.querySelector(".content.article") && !document.querySelector(".pp-canvas")', 15000);
          await t.command('Back', 'ArrowLeft', { altKey: true });
          await t.waitFor('document.querySelector(".pp-feedback .go")', 15000);
          const after = await t.js('return [document.querySelector(".pp-qhead small").textContent, document.querySelector(".pp-feedback").innerText, document.querySelector(".pp-qhead .sc b").textContent, document.querySelectorAll(".pp-canvas .right, .pp-canvas .wrong").length].join("|");');
          t.check('Read about…, then Back: the same question, answered, with the same points (nothing scored twice)', before === after && /QUESTION 4 OF 8/.test(after), after);
          t.check('…and the trip is still on question 5 next', await t.js('return JSON.parse(localStorage.getItem("e2k.passport")).trips.Europe.i === 4;'));
        }
        await t.js('document.querySelector(".pp-feedback .go").click();');
      }
      t.check('The trip mixes kinds of question', kinds.size >= 2, [...kinds].join());
      t.check('8 of 8 earns Europe’s stamp', await t.waitFor('document.querySelector(".pp-award") && /Stamped!/.test(document.querySelector(".pp-award").innerText) && /8 of 8 right/.test(document.querySelector(".pp-award").innerText)', 5000),
        await t.js('return document.querySelector(".pp-award")?.innerText || "";'));
      await t.sleep(800);
      await t.shot('passport-stamped');
      await t.js('document.querySelector(".pp-award .ab .p").click();');
      t.check('The stamp is in the passport, and the rank is Traveler', await t.waitFor('document.querySelector(".pp-slot.done .pp-stamp") && document.querySelector(".pp-page .rank")?.textContent === "Traveler"', 3000));
      // Asia, all wrong.
      await t.js('[...document.querySelectorAll(".pp-slot")].find((b) => /Asia/.test(b.getAttribute("aria-label"))).click();');
      for (let i = 0; i < 8; i++) {
        await t.waitFor('document.querySelector(".pp-ask .prompt") && !document.querySelector(".pp-ch:disabled, .pp-flagch:disabled")', 5000);
        const a = await t.js(answer('Asia'));
        await t.js(`document.querySelectorAll(".pp-ch, .pp-flagch")[${(a + 1) % 4}].click();`);
        await t.waitFor('document.querySelector(".pp-feedback .go")', 3000);
        if (i === 0) t.check('A wrong answer is marked, with the right one shown', await t.js('return !!document.querySelector(".pp-ch.wrong, .pp-flagch.wrong") && !!document.querySelector(".pp-ch.right, .pp-flagch.right") && /Not quite/.test(document.querySelector(".pp-feedback").innerText);'));
        await t.js('document.querySelector(".pp-feedback .go").click();');
      }
      t.check('0 of 8: the trip is over without a stamp', await t.waitFor('/Trip over/.test(document.querySelector(".pp-award")?.innerText || "")', 5000));
      await t.js('document.querySelector(".pp-award .ab .p").click();');
      // Halfway through a trip, then away and back: it continues.
      await t.js('[...document.querySelectorAll(".pp-slot")].find((b) => /Africa/.test(b.getAttribute("aria-label"))).click();');
      for (let i = 0; i < 3; i++) {
        await t.waitFor('document.querySelector(".pp-ask .prompt") && !document.querySelector(".pp-ch:disabled, .pp-flagch:disabled")', 5000);
        await t.js(`document.querySelectorAll(".pp-ch, .pp-flagch")[0].click();`);
        await t.waitFor('document.querySelector(".pp-feedback .go")', 3000);
        await t.js('document.querySelector(".pp-feedback .go").click();');
      }
      t.check('Every picture comes from the app itself, not the internet', await t.js('return [...document.querySelectorAll(".pp-canvas img")].every((i) => i.src.startsWith("file:") || !/^https?:/.test(i.src));'));
      // With no connection at all: the question and its flags still show.
      await noNet(t, true);
      await t.js('E2K.go("home"); E2K.go("game/passport");');
      await t.waitFor('document.querySelector(".pp-slot")', 15000);
      await t.js('[...document.querySelectorAll(".pp-slot")].find((b) => /Africa/.test(b.getAttribute("aria-label"))).click();');
      t.check('With no connection, a trip continues, with its map or flags', await t.waitFor('document.querySelector(".pp-ask .prompt") && ([...document.querySelectorAll(".pp-canvas img")].every((i) => i.complete && i.naturalWidth > 0)) && (document.querySelector(".pp-card img, .pp-flagch img, .pp-card svg"))', 10000));
      await noNet(t, false);
      t.win.webContents.reload();
      await t.waitFor('window.E2K && document.querySelector("#view")', 15000);
      await t.js('E2K.go("game/passport");');
      await t.waitFor('document.querySelector(".pp-book")', 15000);
      const after = await t.js('return { africa: [...document.querySelectorAll(".pp-slot")].find((b) => /Africa/.test(b.getAttribute("aria-label")))?.getAttribute("aria-label"), stamps: document.querySelectorAll(".pp-slot.done").length };');
      t.check('After a restart the stamp is kept, and Africa continues at question 4', after.stamps === 1 && /3 of 8 questions, continue/.test(after.africa || ''), JSON.stringify(after));
      await t.js('E2K.go("activities");');
      // A trip saved before territories were left out (Puerto Rico Q1183, Bermuda Q23635) is repaired on opening.
      await t.js(`const st = JSON.parse(localStorage.getItem("e2k.passport"));
        st.trips["North America"] = { i: 0, right: 0, given: [], qs: [{ kind: "flagof", id: "Q1183", choices: ["Q1183", "Q23635", "Q30", "Q16"], answer: 0 },
          { kind: "whose", id: "Q16", choices: ["Q16", "Q1183", "Q30", "Q96"], answer: 0 }] };
        localStorage.setItem("e2k.passport", JSON.stringify(st));`);
      await t.js('E2K.go("game/passport");');
      await t.waitFor('document.querySelector(".pp-book")', 15000);
      await t.js('[...document.querySelectorAll(".pp-slot")].find((b) => /North America/.test(b.getAttribute("aria-label"))).click();');
      await t.waitFor('document.querySelector(".pp-ask .prompt")', 5000);
      await t.waitFor('[...document.querySelectorAll(".pp-canvas img")].every((i) => i.complete)', 5000);
      const fixed = await t.js(`const t = JSON.parse(localStorage.getItem("e2k.passport")).trips["North America"]; const D = window.E2KPassportData;
        return { all: t.qs.every((q) => D[q.id] && (q.kind === "cap" || q.choices.every((c) => D[c]))), imgs: [...document.querySelectorAll(".pp-canvas img")].every((i) => i.complete && i.naturalWidth > 0), n: t.qs.length };`);
      t.check('An old trip naming territories gets new questions, every flag showing', fixed.all && fixed.imgs && fixed.n === 2, JSON.stringify(fixed));
      await t.js('E2K.go("activities");');
      t.check('Its card in Activities shows the progress', await t.waitFor('[...document.querySelectorAll(".gcard")].some((c) => /Passport/.test(c.textContent) && /1 of 6 stamps/.test(c.textContent))', 5000));
    },
  },
  {
    name: 'world-offline', group: 'Reading offline', title: 'World Explorer offline: a country’s card has its flag, facts, and summary from the copies saved with the app (offline mode, or no connection), marked as saved; online it’s live again',
    route: 'world',
    async run(t) {
      await t.waitFor('document.querySelector(".wx-card")', 15000);
      const find = async (name) => {
        await t.js(`const i = document.querySelector('input[placeholder="Find a country"]'); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));`);
        await t.waitFor(`document.querySelector(".wx-card h2")?.textContent === ${JSON.stringify(name)} && !document.querySelector(".wx-card .wx-loading")?.textContent.startsWith("Looking")`, 20000);
        await t.sleep(400);
        return t.js(`const c = document.querySelector(".wx-card"); return { text: c.innerText, flag: c.querySelector(".wx-flag img")?.getAttribute("src") || "",
          flagOk: !!c.querySelector(".wx-flag img")?.naturalWidth, saved: c.querySelector(".wx-saved")?.textContent || "", sum: c.querySelector(".wx-sum")?.textContent || "" };`);
      };
      const ids = await t.js('const S = window.E2KWorldMap.countries; return S.length;');
      // Online: live facts, but the flag is the app's own.
      let c = await find('Japan');
      t.check('Online: the facts are live (no "saved" note), the flag ships with the app', /Tokyo/.test(c.text) && !c.saved && c.flag.startsWith('games/flags/') && c.flagOk, JSON.stringify(c));
      // Offline mode.
      await t.js('window.e2k.net.setOffline(true); E2K.updateNet();');
      await t.js('E2K.go("home"); E2K.go("world");');
      await t.waitFor('document.querySelector(".wx-card")', 15000);
      c = await find('Kenya');
      t.check('Offline: capital, population, area, languages, and currency', /Nairobi/.test(c.text) && /Population/.test(c.text) && /Area/.test(c.text) && /Swahili|English/.test(c.text) && /shilling/i.test(c.text), c.text);
      t.check('…its flag', c.flag === `games/flags/${await t.js('return window.E2KWorldMap.countries.find((x) => x.name === "Kenya").id;')}.png` && c.flagOk, c.flag);
      t.check('…its summary', /Kenya/.test(c.sum) && c.sum.length > 60, c.sum);
      t.check('…marked as saved with the app, with the month', /^Offline: facts saved with the app \([A-Z][a-z]+ 20\d\d\)\.$/.test(c.saved), c.saved);
      await t.shot('world-offline-kenya');
      c = await find('Puerto Rico');
      t.check('A territory has its flag offline too', c.flag.startsWith('world/flags/') && c.flagOk && /San Juan/.test(c.text), JSON.stringify(c));
      const all = await t.js(`const F = window.E2KWorldFacts; const M = window.E2KWorldMap.countries;
        return { facts: M.filter((x) => F.facts[x.id]).length, sums: M.filter((x) => F.summaries[x.title]).length, flags: M.filter((x) => F.facts[x.id]?.flag).length };`);
      t.check('Every place on the map has saved facts and a summary; nearly all have a flag', all.facts === ids && all.sums === ids && all.flags >= ids - 3, JSON.stringify(all));
      // A continent's card: area and population.
      await t.js('[...document.querySelectorAll(".wx-chip")].find((b) => b.textContent === "Africa").click();');
      t.check('Offline, a continent’s card has its area and population', await t.waitFor('/\\d/.test(document.querySelector(".wx-area")?.textContent || "") && /\\d/.test(document.querySelector(".wx-pop")?.textContent || "")', 10000));
      // Back online.
      await t.js('window.e2k.net.setOffline(false); E2K.updateNet();');
      await t.js('[...document.querySelectorAll(".wx-chip")].find((b) => b.textContent === "All").click();');
      c = await find('Brazil');
      t.check('Online again: live facts, no saved note', /Brasília/.test(c.text) && !c.saved, JSON.stringify(c));
      // Online, but Wikidata can't be reached: the saved facts stand in.
      await t.js('window.__fetch = window.fetch; window.fetch = (u, ...a) => (/wikidata/.test(String(u)) ? Promise.reject(new TypeError("Failed to fetch")) : window.__fetch(u, ...a));');
      c = await find('Peru');
      t.check('If Wikidata can’t be reached: the saved facts, marked as saved', /Lima/.test(c.text) && /saved with the app/.test(c.saved) && c.flagOk, JSON.stringify(c));
      await t.js('window.fetch = window.__fetch;');
    },
  },
  {
    name: 'birthday-offline', group: 'Reading offline', title: 'The Day You Were Born offline: famous birthdays from the copies saved with the app (twelve per date, best-known, newest first), and the date’s saved highlights',
    route: 'activity/birthday',
    async run(t) {
      await t.waitFor('document.querySelector(".bd-pick select")', 10000);
      await noNet(t, true);
      await t.js(`const [m, d] = document.querySelectorAll(".bd-pick select"); m.value = "7"; m.dispatchEvent(new Event("change"));
        d.value = "20"; const y = document.querySelector(".bd-pick input"); y.value = "1990"; y.dispatchEvent(new Event("change"));
        document.querySelector(".bd-pick .go").click();`);
      t.check('Offline, Famous Birthdays lists twelve people', await t.waitFor('document.querySelectorAll(".bd-grid .bd-person").length === 12', 10000),
        await t.js('return document.querySelector(".act-scroll")?.innerText.slice(0, 300);'));
      const people = await t.js(`return [...document.querySelectorAll(".bd-person")].map((b) => ({ name: b.querySelector("b").textContent, line: b.querySelector("span").textContent,
        initial: b.querySelector("i.none")?.textContent, title: b.title }));`);
      const years = people.map((p) => Number((p.line.match(/(\d+)$/) || [])[1]));
      t.check('Each with a description and the year, newest first', people.every((p) => /born \d+$|^Born \d+$/.test(p.line)) && years.every((y, i) => !i || y <= years[i - 1]), JSON.stringify(people.slice(0, 3)));
      t.check('Each shows its initial where the portrait would be', people.every((p) => p.initial === p.name.charAt(0)), JSON.stringify(people.map((p) => p.initial)));
      t.check('A note says they were saved with the app', /saved with the app/.test(await t.js('return document.querySelector(".bd-saved")?.textContent || "";')));
      const all = await t.js('const B = window.E2K_BIRTHDAYS; const k = Object.keys(B.days); return { dates: k.length, full: k.filter((d) => B.days[d].length === 12).length, leap: (B.days["02-29"] || []).length };');
      t.check('Every date of the year (leap day too) has twelve saved', all.dates === 366 && all.full >= 360 && all.leap > 0, JSON.stringify(all));
      let bad = await t.axe();
      t.check('No serious accessibility problems', !bad.length, bad.join('; '));
      await t.shot('birthday-offline');
      await t.js(`[...document.querySelectorAll(".bd-person")].find((b) => b.title).click();`);
      t.check('A person opens their article (or says it isn’t available offline)', await t.waitFor('!document.querySelector(".bd-grid")', 10000));
      await t.command('Back', 'ArrowLeft', { altKey: true });
      await t.waitFor('document.querySelector(".bd-tabs")', 10000);
      await t.js('document.querySelector(".bd-tabs [data-tab=events]").click();');
      t.check('On This Day in History has the date’s saved highlights', await t.waitFor('document.querySelectorAll(".act-scroll .bd-ev").length >= 3', 10000));
    },
  },
  {
    name: 'lifelines-offline', group: 'Reading offline', title: 'Lifelines offline: the ready-made sets (saved with the app, with portraits), anyone looked up online before, and a clear message for someone new; dates read from an article’s opening',
    route: 'home',
    async run(t) {
      await t.waitFor('window.E2K', 10000);
      await noNet(t, true);
      await t.js('E2K.go("activity/lifelines");');
      const rows = () => t.js('return [...document.querySelectorAll(".ll-row")].map((r) => r.innerText.split("\\n")[0]);');
      t.check('Offline, the first set loads: eight people', await t.waitFor('document.querySelectorAll(".ll-row").length === 8', 15000), JSON.stringify(await rows()));
      t.check('…with their portraits from the app', await t.js('const i = [...document.querySelectorAll(".ll-who i")]; return i.length === 8 && i.every((x) => /activities\\/lifelines\\/.+\\.jpg/.test(x.style.backgroundImage));'));
      await t.js('[...document.querySelectorAll(".ll-sets .act-chip")].find((b) => b.textContent === "Inventors").click();');
      t.check('Every set works offline (Inventors: Morse and Benz in place of the Wright brothers)', await t.waitFor('document.querySelectorAll(".ll-row").length === 8 && /Samuel Morse/.test(document.querySelector(".ll-rows").innerText) && /Benz/.test(document.querySelector(".ll-rows").innerText)', 10000),
        JSON.stringify(await rows()));
      await t.sleep(600);
      await t.shot('lifelines-offline');
      const add = async (name) => {
        await t.js(`const i = document.querySelector(".ll-add input"); i.value = ${JSON.stringify(name)}; document.querySelector(".ll-add .go").click();`);
        await t.waitFor('!/^Looking up/.test(document.querySelector("#status")?.textContent || "")', 15000);
        await t.sleep(300);
        return t.js('return document.querySelector("#status")?.textContent || "";');
      };
      let msg = await add('Marie Curie');
      t.check('Someone new, with no connection or library: says what’s needed', /needs the internet or an offline library/.test(msg), msg);
      // Online: look up Marie Curie; then offline again, she's remembered.
      await noNet(t, false);
      msg = await add('Marie Curie');
      t.check('Online, she’s added', /Added Marie Curie/.test(msg), msg);
      t.check('…and remembered', await t.js('const p = JSON.parse(localStorage.getItem("e2k.lifelinesPeople") || "{}")["Marie Curie"]; return p && p.born === 1867 && p.died === 1934;'));
      await noNet(t, true);
      t.win.webContents.reload();
      await t.waitFor('window.E2K && document.querySelector("#view")', 15000);
      await t.js('E2K.go("activity/lifelines");');
      t.check('Offline after a restart: the chart as it was, Marie Curie included', await t.waitFor('/Marie Curie/.test(document.querySelector(".ll-rows")?.innerText || "") && document.querySelectorAll(".ll-row").length === 9', 15000),
        JSON.stringify(await rows()));
      const parsed = await t.js(`const f = E2KActivities.get("lifelines").datesFrom; return [
        f("Galileo di Vincenzo Bonaiuti de' Galilei (15 February 1564 – 8 January 1642) was"),
        f("Pythagoras of Samos (Ancient Greek: Πυθαγόρας; c. 570 – c. 495 BC) was"),
        f("Augustus (born Gaius Octavius; 23 September 63 BC – 19 August AD 14) was"),
        f("Taylor Alison Swift (born December 13, 1989) is"),
        f("Paris (French pronunciation: [paʁi]) is the capital")];`);
      t.check('With an offline library, dates are read from the article’s opening (BC, AD, living)', JSON.stringify(parsed) === JSON.stringify([
        { born: 1564, died: 1642 }, { born: -569, died: -494 }, { born: -62, died: 14 }, { born: 1989, died: null }, null]), JSON.stringify(parsed));
      const bad = await t.axe();
      t.check('No serious accessibility problems', !bad.length, bad.join('; '));
    },
  },
  {
    name: 'every-theme', group: 'General', title: 'Every theme: Home, Activities, My Articles, Passport, and Animal Sounds draw in each of the seven themes (a screenshot of each, for looking over)',
    route: 'home',
    async run(t) {
      await t.waitFor('window.E2K && window.E2KThemes', 10000);
      // Something to show: favorites in folders, and three Passport stamps.
      await t.js(`localStorage.setItem('e2k.favorites', JSON.stringify([
        { folder: 'Space', id: 'f1', open: true, items: [{ title: 'Moon', desc: 'Natural satellite of Earth' }, { title: 'Saturn', desc: 'Sixth planet from the Sun' }] },
        { folder: 'Music', id: 'f2', open: false, items: [{ title: 'Ray Charles', desc: 'American musician' }] },
        { title: 'Leonardo da Vinci', desc: 'Italian polymath' }]));
        localStorage.setItem('e2k.passport', JSON.stringify({ points: 2350, streak: 0, best: 6, met: [], tour: null, trips: {},
          stamps: { Europe: { date: '02 NOV 2026', right: 8 }, Africa: { date: '06 NOV 2026', right: 7 }, Asia: { date: '09 NOV 2026', right: 6 } } }));`);
      const themes = await t.js('return E2KThemes.list.map((x) => x.id);');
      t.check('Seven themes', themes.length === 7, themes.join());
      const screens = [
        ['home', 'home', 'document.querySelector(".home .orb")'],
        ['activities', 'activities', 'document.querySelector(".act-group .gcard")'],
        ['myarticles', 'myarticles/favorites', 'document.querySelector(".myart .mrow, .myart .mfolder, .myart")'],
        ['passport', 'game/passport', 'document.querySelector(".pp-book .pp-stamp")'],
        ['animals', 'activity/animal-sounds', 'document.querySelector(".as-grid .as-card .ph")'],
      ];
      const bars = {};
      for (const theme of themes) {
        await t.js(`localStorage.setItem('e2k.theme', JSON.stringify(${JSON.stringify(theme)})); E2K.applyPrefs();`);
        // The location bar and status bar in the theme's own colors (from 0.6.2; before, every theme but Classic Gray had Bloom's black).
        bars[theme] = await t.js('const c = getComputedStyle(document.querySelector(".crumbs")), s = getComputedStyle(document.querySelector(".statusbar")); return { crumbs: c.backgroundImage + c.backgroundColor, status: s.backgroundImage + s.backgroundColor };');
        const missing = [];
        for (const [name, route, ready] of screens) {
          await t.js(`E2K.go(${JSON.stringify(route)});`);
          if (!(await t.waitFor(ready, 15000))) missing.push(name);
          await t.sleep(1200);   // past the fade-in and the pictures
          await t.shot(`${theme}-${name}`);
        }
        t.check(`${theme}: every screen drew`, !missing.length && (await t.js('return document.documentElement.dataset.theme || E2KThemes.current();')) === theme, missing.join());
      }
      const own = themes.filter((x) => x !== 'bloom' && (bars[x].crumbs === bars.bloom.crumbs || bars[x].status === bars.bloom.status));
      t.check('Each theme has its own location bar and status bar (not Bloom’s black)', !own.length, own.join(', ') || `${themes.length - 1} themes`);
    },
  },
  {
    name: 'birthday-online', group: 'Activities', title: 'The Day You Were Born online: the date’s dozen best-known birthdays show at once (Wikipedia’s list for a date can take several seconds), then the same people get their portraits, and the date’s events come',
    route: 'home',
    async run(t) {
      await t.waitFor('window.E2K && document.querySelector(".home")', 15000);
      await t.js(`localStorage.setItem('e2k.birthday', JSON.stringify({ m: 3, d: 14, y: 1980 })); E2K.go('activity/birthday');`);
      const t0 = Date.now();
      const shown = await t.waitFor('document.querySelectorAll(".bd-person").length === 12', 10000);
      const ms = Date.now() - t0;
      t.check('Twelve famous birthdays within a second', shown && ms < 1000, `${ms} ms`);
      const names = () => t.js('return [...document.querySelectorAll(".bd-person b")].map((b) => b.textContent).join("|");');
      const first = await names();
      t.check('…the best-known, Albert Einstein among them', /Albert Einstein/.test(first), first);
      t.check('Portraits come for them', await t.waitFor('document.querySelectorAll(".bd-person i:not(.none)").length >= 8', 30000),
        `${await t.js('return document.querySelectorAll(".bd-person i:not(.none)").length;')} of 12 with portraits`);
      t.check('…the same people, in the same order', (await names()) === first);
      t.check('No “saved with the app” note online', !(await t.js('return !!document.querySelector(".bd-saved");')));
      t.check('The day’s headline shows', await t.waitFor('document.querySelector(".bd-headline:not([hidden]) p")?.textContent.length > 20', 10000));
      await t.js('document.querySelector(".bd-tabs [data-tab=events]").click();');
      t.check('On This Day in History lists events', await t.waitFor('document.querySelectorAll(".bd-ev").length >= 10', 10000));
      await t.js('document.querySelector(".bd-tabs [data-tab=births]").click();');
      await t.sleep(600);
      await t.shot('birthday-online');
    },
  },
  {
    name: 'load-times', group: 'General', title: 'Nothing takes several seconds: every main screen, game, and activity is ready within 3 seconds of opening it (online, a fresh profile), with each time reported',
    route: 'home',
    async run(t) {
      await t.waitFor('window.E2K && document.querySelector(".home")', 15000);
      await t.sleep(1500);
      // A birthday saved, so The Day You Were Born shows one when it opens.
      await t.js(`localStorage.setItem('e2k.birthday', JSON.stringify({ m: 7, d: 20, y: 1990 }));`);
      const LIMIT = 3000;
      const times = [];
      // Opens something, then waits until it's really ready (its content in, not a placeholder or "Loading…").
      const time = async (label, open, ready, ms = 20000) => {
        const t0 = Date.now();
        await t.js(open);
        const ok = await t.waitFor(ready, ms);
        const took = Date.now() - t0;
        times.push([label, ok ? took : null]);
        t.check(`${label}: ready in ${ok ? (took / 1000).toFixed(1) + ' s' : 'over ' + ms / 1000 + ' s'}`, ok && took < LIMIT, ok ? `${took} ms` : 'not ready');
        await t.sleep(400);
      };
      const go = (r) => `E2K.go(${JSON.stringify(r)});`;
      await time('Home', go('home'), 'document.querySelector(".home .panel.disc")?.innerText.length > 80 && document.querySelector(".home .alm")?.innerText.length > 80');
      await time('Browse (eight cards)', go('explore'), 'document.querySelectorAll(".cards .card:not(.ghost)").length === 8');
      await time('Browse, Shuffle', 'document.querySelector(".cards").dataset.old = 1; document.querySelector(".tools .bbtn").click();', 'document.querySelectorAll(".cards:not([data-old]) .card:not(.ghost)").length === 8');
      await time('An article (Moon)', go('article/Moon'), '/Moon/.test(document.querySelector(".band h1")?.textContent || "") && document.querySelector(".content.article .text p")?.textContent.length > 100');
      await time('Random article', go('random'), '!/^Moon/.test(document.querySelector(".band h1")?.textContent || "Moon") && document.querySelector(".content.article .text p")?.textContent.length > 40');
      await time('Media (Picture of the Day)', go('gallery'), '(() => { const i = document.querySelector(".potd figure img"); return i && i.complete && i.naturalWidth > 0; })()');
      await time('My Articles', go('myarticles/favorites'), 'document.querySelector(".myart")');
      await time('Activities', go('activities'), 'document.querySelectorAll(".act-group .gcard").length >= 9');
      await time('Star Chart', go('game/starchart'), 'document.querySelectorAll(".sc-const").length === 6');
      await time('Star Chart: a question', 'document.querySelector(".sc-const").dispatchEvent(new MouseEvent("click", { bubbles: true }));', 'document.querySelector(".sc-q-prompt") && document.querySelectorAll(".sc-choice").length === 4');
      await time('Passport', go('game/passport'), 'document.querySelector(".pp-book .pp-slot")');
      await time('Animal Sounds', go('activity/animal-sounds'), '[...document.querySelectorAll(".as-grid .as-card .ph")].length >= 4 && document.querySelector(".as-now .ph")');
      await time('Periodic Table', go('activity/periodic-table'), 'document.querySelectorAll(".pt-el").length > 100');
      await time('The Solar System', go('activity/solar-system'), 'document.querySelector(".ss-svg .ss-body") && document.querySelector(".act-cb h2")');
      await time('The Day You Were Born', go('activity/birthday'), 'document.querySelectorAll(".bd-person").length >= 8');
      // Where its time went: Wikipedia's two feeds for the date (when each started, and how long it took).
      t.check('The Day You Were Born: its requests, for the record', true, await t.js(`return performance.getEntriesByType('resource').filter((e) => /onthisday|birthdays\.js/.test(e.name))
        .map((e) => e.name.split('/').slice(-3).join('/') + ' at ' + Math.round(e.startTime) + ': took ' + Math.round(e.duration) + ' ms, ' + Math.round(e.encodedBodySize / 1024) + ' KB').join('; ') + '; now ' + Math.round(performance.now());`));
      await time('Lifelines', go('activity/lifelines'), 'document.querySelectorAll(".ll-row").length >= 6');
      await time('World Clock', go('activity/world-clock'), 'document.querySelector(".wc-map svg") && !document.querySelector(".wc-loading")');
      await time('Almanac Calendar (with its events)', go('activity/almanac'), 'document.querySelectorAll(".ac-day:not(.blank)").length >= 28 && document.querySelector(".ac-otd .ac-ev")');
      await time('World Explorer', go('world'), 'document.querySelectorAll("path.wx-cty").length > 200');
      await time('World Explorer: a country’s facts', `const i = document.querySelector('input[placeholder="Find a country"]'); i.value = "Kenya"; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));`,
        'document.querySelector(".wx-card h2")?.textContent === "Kenya" && document.querySelectorAll(".wx-facts tr").length >= 3 && !document.querySelector(".wx-card .wx-loading")');
      await time('Home (opened from another screen)', go('home'), 'document.querySelector(".home .panel.disc")?.innerText.length > 80 && document.querySelector(".home .alm")?.innerText.length > 80');
      console.log('load times: ' + times.map(([l, ms]) => `${l} ${ms == null ? '—' : ms + ' ms'}`).join('; '));
      t.check('The slowest, for the record', true, times.filter(([, ms]) => ms != null).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, ms]) => `${l} ${ms} ms`).join(', '));
    },
  },
  {
    name: 'starred-activities', group: 'General', title: 'Starred activities: a star on every card and in the location bar inside a game or activity; starred ones come first in Activities, in the order starred, and stay starred after a restart',
    route: 'activities',
    async run(t) {
      await t.waitFor('document.querySelector(".act-group")', 10000);
      const page = () => t.js(`return { groups: [...document.querySelectorAll(".act-group")].map((s) => s.dataset.cat),
        starred: [...document.querySelectorAll(".act-group[data-cat=Starred] .gcard b")].map((b) => b.textContent),
        chips: [...document.querySelectorAll(".band .wx-chip")].map((c) => c.textContent),
        rail: [...document.querySelectorAll(".page .rail h4")].map((x) => x.textContent) };`);
      let p = await page();
      t.check('Nothing starred: no Starred row, button, or rail heading', !p.groups.includes('Starred') && !p.chips.some((c) => /Starred/.test(c)) && !p.rail.some((r) => /Starred/.test(r)), JSON.stringify(p));
      t.check('The rail has no title of its own, just the sections (Games first)', p.rail[0] === 'Games', JSON.stringify(p.rail));
      t.check('Every card has a star, unstarred', await t.js('const w = document.querySelectorAll(".gwrap"); return w.length >= 9 && [...w].every((x) => x.querySelector(".gstar")?.textContent === "☆" && x.querySelector(".gstar").getAttribute("aria-pressed") === "false");'));
      t.check('Animal Sounds is under Science', await t.js('return [...document.querySelectorAll(".act-group[data-cat=Science] .gcard b")].some((b) => b.textContent === "Animal Sounds") && !document.querySelector(".act-group[data-cat=Nature]");'));
      // Star Animal Sounds, then Passport, from their cards.
      const star = (name) => t.js(`[...document.querySelectorAll(".act-group:not(.starred) .gwrap")].find((w) => w.querySelector(".gcard b").textContent === ${JSON.stringify(name)}).querySelector(".gstar").click();`);
      await star('Animal Sounds');
      await star('Passport');
      p = await page();
      t.check('Starred comes first, in the order starred', p.groups[0] === 'Starred' && p.starred.join() === 'Animal Sounds,Passport', JSON.stringify(p));
      t.check('…with a ★ Starred button and rail heading', p.chips[1] === '★ Starred' && p.rail[0] === '★ Starred', JSON.stringify(p));
      t.check('The star stays focused after a click, and is marked', await t.js('const b = document.activeElement; return b?.classList.contains("gstar") && b.textContent === "★" && b.getAttribute("aria-pressed") === "true" && !b.closest(".starred") && /Passport/.test(b.getAttribute("aria-label"));'));
      t.check('Clicking a star doesn’t open the activity', await t.js('return !!document.querySelector(".act-group");'));
      await t.js('[...document.querySelectorAll(".band .wx-chip")].find((c) => c.textContent === "★ Starred").click();');
      t.check('The Starred button shows only the starred', await t.js('return [...document.querySelectorAll(".act-group")].filter((s) => !s.hidden).map((s) => s.dataset.cat).join() === "Starred";'));
      await t.js('[...document.querySelectorAll(".band .wx-chip")].find((c) => c.textContent === "All").click();');
      let bad = await t.axe();
      t.check('Activities with stars: no serious accessibility problems', !bad.length, bad.join('; '));
      await t.sleep(800);
      await t.shot('activities-starred');
      // Inside The Solar System: star it from the location bar.
      await t.js('E2K.go("activity/solar-system");');
      await t.waitFor('document.querySelector("#crumbs .cstar")', 10000);
      t.check('Inside an activity, the location bar has ☆ Star', await t.js('const b = document.querySelector("#crumbs .cstar"); return b.textContent === "☆Star" && b.getAttribute("aria-pressed") === "false";'));
      await t.js('document.querySelector("#crumbs .cstar").click();');
      t.check('Clicking it stars the activity: ★ Starred', await t.js('const b = document.querySelector("#crumbs .cstar"); return b.textContent === "★Starred" && b.getAttribute("aria-pressed") === "true";'));
      bad = await t.axe();
      t.check('The location bar’s star: no serious accessibility problems', !bad.length, bad.join('; '));
      await t.waitFor('document.querySelector(".ss-svg .ss-body")', 5000);
      await t.sleep(1200);
      await t.shot('location-bar-starred');
      // Inside Passport (a game), it's starred already; unstar it there.
      await t.js('E2K.go("game/passport");');
      await t.waitFor('document.querySelector("#crumbs .cstar")', 10000);
      t.check('A starred game shows ★ Starred', await t.js('return document.querySelector("#crumbs .cstar").textContent === "★Starred";'));
      await t.js('document.querySelector("#crumbs .cstar").click();');
      // World Explorer has a card, so it gets a star too; pages that aren't games or activities don't.
      await t.js('E2K.go("world");');
      t.check('World Explorer has the star', await t.waitFor('document.querySelector("#crumbs .cstar")', 10000));
      await t.js('E2K.go("article/Moon");');
      await t.waitFor('document.querySelector(".content.article")', 15000);
      t.check('An article has no star in the location bar', await t.js('return !document.querySelector("#crumbs .cstar");'));
      // Restart: the stars are kept.
      t.win.webContents.reload();
      await t.waitFor('window.E2K && document.querySelector("#view")', 15000);
      await t.js('E2K.go("activities");');
      await t.waitFor('document.querySelector(".act-group")', 10000);
      p = await page();
      t.check('After a restart: Animal Sounds, then The Solar System (Passport unstarred)', p.starred.join() === 'Animal Sounds,The Solar System', JSON.stringify(p.starred));
      // Unstar both from the Starred row: the row goes away.
      for (let i = 0; i < 2; i++) await t.js('document.querySelector(".act-group.starred .gstar").click();');
      p = await page();
      t.check('Unstarring everything removes the Starred row', !p.groups.includes('Starred') && !p.chips.some((c) => /Starred/.test(c)), JSON.stringify(p));
      // Browse has no rail title either.
      await t.js('E2K.go("explore");');
      await t.waitFor('document.querySelector(".page .rail .lnk")', 10000);
      t.check('Browse’s rail starts with its links, no title', await t.js('return document.querySelector(".page .rail .in").firstElementChild.classList.contains("lnk");'));
    },
  },
  {
    name: 'animal-sounds', group: 'General', title: 'Animal Sounds: it’s in Activities’ Science; habitats switch; a sound plays with its waveform, line, and credits; a round of Who’s Calling? from the keyboard; every sound and picture is on this computer',
    route: 'activities',
    async run(t) {
      await t.waitFor('document.querySelector(".act-group[data-cat=Science]")', 10000);
      t.check('Animal Sounds is in Activities under Science', await t.js('return [...document.querySelectorAll(".act-group[data-cat=Science] .gcard b")].some((b) => b.textContent === "Animal Sounds");'));
      await t.js('[...document.querySelectorAll(".act-group[data-cat=Science] .gcard")].find((c) => /Animal Sounds/.test(c.textContent)).click();');
      t.check('It opens on Listen: seven habitats, Oceans first, with its animals', await t.waitFor('document.querySelectorAll(".as-hab button").length === 7 && document.querySelector(".as-hab button.on")?.textContent.startsWith("Oceans") && document.querySelectorAll(".as-grid .as-card").length === 5', 15000));
      t.check('The location bar says Animal Sounds', /Animal Sounds/.test(await t.js('return document.getElementById("crumbs").innerText;')));
      const D = await t.js('const D = window.E2KAnimalData; return { n: D.animals.length, credited: D.animals.every((a) => a.credit.artist && a.credit.license && a.line && a.article), licenses: [...new Set(D.animals.flatMap((a) => [a.credit.license, a.credit.picLicense]).filter(Boolean))] };');
      t.check('Every animal has a line, an article, and a credited recording', D.n >= 35 && D.credited, `${D.n} animals`);
      t.check('Only public domain, CC0, CC BY and CC BY-SA', D.licenses.every((l) => /^(Public domain|CC0|CC BY(-SA)? \d(\.\d)?)$/.test(l)), D.licenses.join(', '));
      const ids = await t.js('return window.E2KAnimalData.animals.map((a) => a.id);');
      const dir = path.join(__dirname, '..', '..', 'src', 'activities', 'animals');
      const missing = ids.flatMap((id) => [id + '.ogg', id + '.jpg']).filter((f) => !fs.existsSync(path.join(dir, f))).length;
      t.check('Every sound and picture ships with the app', missing === 0, `${missing} missing`);
      let bad = await t.axe();
      t.check('Listen: no serious accessibility problems', !bad.length, bad.join('; '));
      // Birds: nine animals in two rows; playing one lights its waveform.
      await t.js('[...document.querySelectorAll(".as-hab button")].find((b) => b.textContent.startsWith("Birds")).click();');
      t.check('Birds shows nine animals', await t.waitFor('document.querySelectorAll(".as-grid.two .as-card").length === 9', 3000));
      await t.js('document.querySelectorAll(".as-grid .as-card")[1].click();');
      t.check('A card plays its sound: Now Playing, pause on its card, the waveform lit', await t.waitFor('document.querySelector(".as-audio").currentTime > 0.5 && document.querySelector(".as-now .np").textContent === "NOW PLAYING" && document.querySelector(".as-card.on .pl").textContent === "❚❚" && document.querySelectorAll(".as-now rect.lit").length > 3', 6000));
      t.check('Now Playing names it, with its line, the article link, and the credits', await t.js('const n = document.querySelector(".as-now").innerText; return /Common loon · yodel/.test(n) && /Read about the common loon/.test(n) && /Sound: .+ · CC BY-SA/.test(n) && /Picture: /.test(n);'));
      t.check('The sound follows the app’s volume', await t.js('return Math.abs(document.querySelector(".as-audio").volume - E2KAudio.level()) < 0.01;'));
      await t.shot('animal-sounds-listen');
      await t.js('document.querySelector(".as-now .pb").click();');
      t.check('The play button pauses it', await t.waitFor('document.querySelector(".as-audio").paused && document.querySelector(".as-now .np").textContent === "LISTEN"', 2000));
      t.check('The habitat is remembered', await t.js('return JSON.parse(localStorage.getItem("e2k.animalSounds")).habitat === "Birds";'));
      await t.js('document.querySelector(".as-now a").click();');
      await t.waitFor('document.querySelector(".content.article") && !document.querySelector(".as-canvas")', 15000);
      await t.command('Back', 'ArrowLeft', { altKey: true });
      t.check('Read about the common loon, then Back: Listen, still on the loon', await t.waitFor('/Common loon/.test(document.querySelector(".as-now h2")?.textContent || "") && document.querySelector(".as-card.on b")?.textContent === "Common loon"', 15000));
      // Who's Calling?: ten sounds, the first eight right by the number keys, then two wrong.
      await t.js('document.querySelector(".as-btns .hot").click();');
      for (let i = 0; i < 10; i++) {
        // The new sound playing (the last one is paused when a question opens, so this never catches it).
        await t.waitFor('document.querySelectorAll(".as-ch .as-card:not(:disabled)").length === 4 && !document.querySelector(".as-audio").paused && document.querySelector(".as-audio").currentTime > 0', 6000);
        if (i === 0) {
          t.check('A question plays its sound by itself, with four animals to choose from', await t.js('return !document.querySelector(".as-audio").paused && /SOUND 1 OF 10/.test(document.querySelector(".as-q small").textContent);'));
          bad = await t.axe();
          t.check('A question: no serious accessibility problems', !bad.length, bad.join('; '));
        }
        const right = await t.js('const id = document.querySelector(".as-audio").src.match(/animals\\/(\\w+)\\.ogg/)[1]; const name = window.E2KAnimalData.animals.find((a) => a.id === id).name; return [...document.querySelectorAll(".as-ch .as-card b")].findIndex((b) => b.textContent === name);');
        const pick = i < 8 ? right : (right + 1) % 4;
        await t.js(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "${pick + 1}", bubbles: true }));`);
        await t.waitFor('!document.querySelector(".as-fb").hidden', 3000);
        if (i === 0) t.check('Right: marked ✓, with its line, article link, and credits; Next Sound has focus', await t.js('const f = document.querySelector(".as-fb").innerText; return !!document.querySelector(".as-card.right") && /Right!/.test(f) && /Read about the /.test(f) && /Sound: /.test(f) && document.activeElement === document.querySelector(".as-fb .bbtn");'));
        if (i === 4) {
          const state = 'return [document.querySelector(".as-q small").textContent, document.querySelector(".as-q h2").textContent, document.querySelector(".as-score").innerText, [...document.querySelectorAll(".as-ch .as-card")].map((c) => c.className + c.querySelector("b").textContent).join()].join("|");';
          const before = await t.js(state);
          await t.js('document.querySelector(".as-fb a").click();');
          await t.waitFor('document.querySelector(".content.article") && !document.querySelector(".as-canvas")', 15000);
          await t.command('Back', 'ArrowLeft', { altKey: true });
          await t.waitFor('!document.querySelector(".as-fb")?.hidden', 15000);
          const after = await t.js(state);
          t.check('Read about…, then Back: the same sound, answered, the same choices and score', before === after && /SOUND 5 OF 10/.test(after), after);
          t.check('…and the sound doesn’t start by itself', await t.js('return document.querySelector(".as-audio").paused;'));
        }
        if (i === 8) {
          t.check('Wrong: the pick is marked ✗ and the right animal ✓', await t.js('return !!document.querySelector(".as-card.wrong") && !!document.querySelector(".as-card.right") && /Not quite/.test(document.querySelector(".as-fb").innerText);'));
          await t.shot('animal-sounds-answered');
        }
        t.check(`After sound ${i + 1}, the score is right`, await t.js(`return document.querySelector(".as-score").innerText.replace(/\\s+/g, " ").trim() === "${Math.min(i + 1, 8)} of ${i + 1} right";`));
        await t.js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));');
      }
      t.check('The round ends at 8 of 10, saved as the best round', await t.waitFor('/8\\s*of 10/.test(document.querySelector(".as-end")?.innerText || "")', 3000)
        && await t.js('return JSON.parse(localStorage.getItem("e2k.animalSounds")).best === 8;'));
      await t.js('[...document.querySelectorAll(".as-end .bbtn")].find((b) => /Animal Sounds/.test(b.textContent)).click();');
      t.check('Back to Listen, still on Birds', await t.waitFor('document.querySelector(".as-hab button.on")?.textContent.startsWith("Birds")', 3000));
      // Mid-round, then away by the toolbar and in again from Activities: a fresh start on Listen, not the old round.
      await t.js('document.querySelector(".as-btns .hot").click();');
      await t.waitFor('document.querySelector(".as-ch")', 3000);
      await t.js('E2K.go("activities");');
      await t.waitFor('document.querySelector(".act-group[data-cat=Science]")', 5000);
      await t.js('[...document.querySelectorAll(".act-group[data-cat=Science] .gcard")].find((c) => /Animal Sounds/.test(c.textContent)).click();');
      t.check('Opened again from Activities, it starts on Listen', await t.waitFor('document.querySelector(".as-hab") && !document.querySelector(".as-ch")', 5000));
      // Leaving stops the sound.
      await t.js('document.querySelectorAll(".as-grid .as-card")[0].click();');
      await t.waitFor('!document.querySelector(".as-audio").paused', 3000);
      await t.js('E2K.go("home");');
      t.check('Leaving Animal Sounds stops the sound', await t.waitFor('!document.querySelector(".as-audio")', 3000) && await t.js('return ![...document.querySelectorAll("audio")].some((a) => !a.paused);'));
      // With no connection at all: the pictures show and a sound plays (they ship with the app).
      await noNet(t, true);
      await t.js('E2K.go("activity/animal-sounds");');
      await t.waitFor('document.querySelector(".as-grid .as-card")', 10000);
      await t.js('document.querySelectorAll(".as-grid .as-card")[1].click();');
      t.check('With no connection, a sound plays', await t.waitFor('document.querySelector(".as-audio") && document.querySelector(".as-audio").currentTime > 0.3', 6000));
      t.check('…and the pictures show', await t.js(`const urls = [...document.querySelectorAll(".as-grid .ph")].map((p) => getComputedStyle(p).backgroundImage).filter((b) => b.startsWith('url("')).map((b) => b.slice(5, -2));
        const ok = await Promise.all(urls.map((u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = u; })));
        return ok.length >= 5 && ok.every(Boolean);`));
      await noNet(t, false);
    },
  },
  {
    name: 'print-preview', group: 'General', title: 'Print Preview opens',
    route: 'article/Mount%20Everest',
    async run(t) {
      await t.waitFor('document.querySelectorAll(".page .text p").length > 3', 20000);
      await t.command('Print Preview…', 'p');
      let preview = null;
      for (let i = 0; i < 40 && !preview; i++) { await t.sleep(250); preview = t.windows().find((w) => w !== t.win); }
      t.check('The Print Preview window opens', !!preview);
      if (preview) { await t.sleep(3000); await t.shot('print-preview', preview); preview.close(); }
    },
  },
  {
    name: 'lang-articles', group: 'Languages', title: 'Articles from five other Wikipedias: facts, contents, links, and the page\'s language',
    route: 'home',
    async run(t) {
      const names = await t.js(`const L = E2KLang; return [L.show('de:Mond'), L.of('de:Mond'), L.of('Moon'), L.ref('en', 'Moon'), L.ref('fr', 'Lune'), L.show('Alien: Covenant'), L.of('Alien: Covenant'), L.text('Added “de:Mond” to Favorites')];`);
      t.check('How articles are named: “de:Mond” is German, a plain title (with a colon too) is English', names.join('|') === 'Mond|de|en|Moon|fr:Lune|Alien: Covenant|en|Added “Mond” to Favorites', names.join(' | '));
      // Closing sections that mustn't be left in the contents, and how many facts there should be at least.
      const LIST = [['es', 'Luna', /^(Referencias|Bibliografía|Enlaces externos)$/, 5], ['fr', 'Lune', /^(Notes et références|Bibliographie|Liens externes)$/, 5], ['de', 'Mond', /^(Einzelnachweise|Weblinks|Literatur|Anmerkungen)$/, 5],
        ['it', 'Roma', /^(Note|Bibliografia|Collegamenti esterni|Altri progetti)$/, 5], ['pt', 'Lua', /^(Referências|Notas|Ligações externas)$/, 5], ['de', 'Albert Einstein', /^(Einzelnachweise|Weblinks|Literatur)$/, 0]];
      for (const [lang, title, drop, facts] of LIST) {
        await t.js(`E2K.openArticle(${JSON.stringify(lang + ':' + title)});`);
        const open = await t.waitFor(`document.querySelector(".band h1")?.textContent === ${JSON.stringify(title)} && document.querySelector(".content.article .text")?.lang === ${JSON.stringify(lang)} && document.querySelectorAll(".content.article .text p").length > 3 && document.querySelector(".facts")`, 30000);
        if (!t.check(`${lang}: ${title} opens, with its plain title`, open)) continue;
        await t.waitFor('document.querySelector(".mbox .mt")', 10000);
        const r = await t.js(`const toc = [...document.querySelectorAll('.rail .rsec:first-of-type .lnk')].map((x) => x.textContent), links = [...document.querySelectorAll('.content.article .text a[data-title]')].map((a) => a.dataset.title);
          const rel = [...document.querySelectorAll('.rail .lnk.sub')].map((x) => x.textContent);
          return { toc, rel, links: links.length, wrong: links.filter((x) => E2KLang.of(x) !== '${lang}').slice(0, 5), pages: links.filter((x) => E2KLang.rules('${lang}').SKIP.test(E2KLang.show(x))).slice(0, 5), facts: document.querySelectorAll('.facts .r').length - 2, media: document.querySelectorAll('.mbox .mt').length,
            shown: document.querySelector('#app').innerText.match(/\\b(es|fr|de|it|pt):[A-ZÀ-Ý]\\S*/g) || [], hist: JSON.parse(localStorage.getItem('e2k.history'))[0].t, crumb: document.querySelector('#crumbs .here')?.textContent };`);
        t.check(`${lang}: links stay in ${lang}, and none lead to help or file pages`, r.links > 30 && !r.wrong.length && !r.pages.length, `${r.links} links; ${[...r.wrong, ...r.pages].join(', ')}`);
        t.check(`${lang}: the closing sections are left out`, !r.toc.some((x) => drop.test(x)), r.toc.slice(-6).join(' | '));
        t.check(`${lang}: Quick facts (${facts} or more)`, r.facts >= facts, `${r.facts}`);
        t.check(`${lang}: related articles aren't dates`, r.rel.length > 3 && !r.rel.some((x) => /^\d{1,2}\W/.test(x)), r.rel.join(' | '));
        t.check(`${lang}: its pictures are in the Media box`, r.media >= 3, `${r.media}`);
        t.check(`${lang}: kept in History as ${lang}:${title}; the prefix isn't shown anywhere`, r.hist === `${lang}:${title}` && !r.shown.length && r.crumb === title, `${r.hist}; shown: ${r.shown.join(', ')}; ${r.crumb}`);
        await t.shot(`${lang}-${title.replace(/ /g, '-')}`);
      }
    },
  },
  {
    name: 'lang-saved', group: 'Languages', title: 'Favorites, History, and downloads keep each article\'s language; everything saved by 0.6.3 is untouched',
    route: 'home',
    async run(t) {
      // As 0.6.3 left it: plain titles, in a folder and out of it, one with a colon.
      const old = { favorites: [{ folder: 'Space', id: 'space1', open: true, items: [{ title: 'Moon', desc: 'Natural satellite orbiting Earth' }] }, { title: 'Alien: Covenant', desc: '2017 film' }], history: [{ t: 'Moon', at: Date.now() - 864e5 }, { t: 'Alien: Covenant', at: 0 }] };
      await t.js(`for (const [k, v] of Object.entries(${JSON.stringify(old)})) localStorage.setItem('e2k.' + k, JSON.stringify(v));`);
      t.win.webContents.reload();
      await t.waitFor('document.querySelector(".home")', 15000);
      const same = await t.js('return { f: localStorage.getItem("e2k.favorites"), h: localStorage.getItem("e2k.history") };');
      t.check('Opening 0.7 changes nothing that was saved', same.f === JSON.stringify(old.favorites) && same.h === JSON.stringify(old.history));
      const open = (ref, h1, lang) => t.js(`E2K.openArticle(${JSON.stringify(ref)});`).then(() => t.waitFor(`document.querySelector(".band h1")?.textContent === ${JSON.stringify(h1)} && document.querySelector(".content.article .text")?.lang === "${lang}" && document.querySelectorAll(".content.article .text p").length > 2 && document.querySelector(".facts")`, 30000));
      t.check('A favorite from 0.6.3 opens, in English', await open('Moon', 'Moon', 'en') && await t.js('return document.querySelector(".tools")?.innerText.includes("In Favorites");'));
      // The same title in two languages is two articles.
      t.check('Berlin opens in English, then in German', await open('Berlin', 'Berlin', 'en') && await open('de:Berlin', 'Berlin', 'de'));
      await t.js('E2K.command("fav"); await new Promise((r) => setTimeout(r, 300));');
      const fav = await t.js('return { f: JSON.parse(localStorage.getItem("e2k.favorites")), status: document.getElementById("status").textContent };');
      t.check('German Berlin is a favorite, kept with its language; the message says just “Berlin”', fav.f.some((x) => x.title === 'de:Berlin') && /“Berlin”/.test(fav.status), JSON.stringify(fav));
      await open('Berlin', 'Berlin', 'en');
      t.check('English Berlin isn\'t', await t.js('return /Add to Favorites/.test(document.querySelector(".tools").innerText);'));
      await t.js('E2K.go("myarticles/favorites");');
      await t.waitFor('document.querySelectorAll(".myart .mrow").length >= 2', 10000);
      const rows = await t.js('return [...document.querySelectorAll(".myart .mrow .mlink")].map((x) => x.textContent);');
      t.check('My Articles marks it “Deutsch”, and shows no prefixes', rows.some((x) => x === 'BerlinDeutsch') && !rows.some((x) => /^de:/.test(x)), rows.join(' | '));
      await t.shot('my-articles');
      await t.js('[...document.querySelectorAll(".myart .mrow .mlink")].find((x) => /Deutsch/.test(x.textContent)).click();');
      t.check('Opened from there, it\'s the German article', await t.waitFor('document.querySelector(".content.article .text")?.lang === "de" && document.querySelector(".band h1")?.textContent === "Berlin"', 30000));
      // (All of it, so nothing of its own is still being asked for when the app goes offline below.)
      await t.waitFor('document.querySelector(".content.article .text p") && document.querySelector(".mbox .mt")', 30000); await t.sleep(2000);
      // Downloads: a German article, read back offline.
      const dl = await t.js('return await window.e2k.saved.download("de:Phobos (Mond)", {});');
      t.check('A German article downloads, kept as German, with its pictures', dl.ok && dl.entry.title === 'de:Phobos (Mond)' && dl.entry.pictures >= 2, JSON.stringify(dl).slice(0, 250));
      const find = await t.js('return [await window.e2k.saved.find("de:Phobos (Mond)"), await window.e2k.saved.find("Phobos (Mond)")].map(Boolean);');
      t.check('…and isn\'t taken for an English one', find[0] && !find[1], find.join());
      await t.js('window.e2k.net.setOffline(true); E2K.updateNet();');
      const count = await t.countNetwork();
      t.check('Offline, it opens in German', await open('de:Phobos (Mond)', 'Phobos (Mond)', 'de'));
      await t.sleep(1000);
      const net = count();
      t.check('…with nothing from the internet', net.n === 0, net.urls.join(' '));
      await t.shot('offline-german');
      await t.js('window.e2k.net.setOffline(false); E2K.updateNet();');
    },
  },
  {
    name: 'lang-menu', group: 'Languages', title: 'Wikipedia language: the status bar menu, the label by the title, Options, the View menu, remembered; by mouse, keyboard, and screen reader',
    route: 'article/Moon',
    async run(t) {
      const ready = 'document.querySelector(".content.article .text p")';
      await t.waitFor(ready, 30000);
      const press = () => t.js('document.getElementById("lgbtn").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 300));');
      const btn = () => t.js('const b = document.getElementById("lgbtn"); return { text: b.innerText.replace(/\\s+/g, ""), label: b.getAttribute("aria-label"), role: b.getAttribute("role"), popup: b.getAttribute("aria-haspopup"), open: b.getAttribute("aria-expanded"), next: b.nextElementSibling.id };');
      const tag = () => t.js('return [...document.querySelectorAll(".band .lgtag")].map((x) => x.textContent + "/" + x.getAttribute("aria-label")).join();');
      let b = await btn();
      t.check('EN is in the status bar, left of the connection button: a menu button named for the language', b.text === 'EN▴' && b.label === 'Wikipedia language: English' && b.role === 'button' && b.popup === 'menu' && b.next === 'netbtn', JSON.stringify(b));
      t.check('An English article has no label while the language is English', (await tag()) === '');
      await press();
      const m = await t.js(`const p = document.querySelector('.lgpop'); return p && { role: p.getAttribute('role'), label: p.getAttribute('aria-label'), note: document.getElementById(p.getAttribute('aria-describedby'))?.textContent, items: [...p.querySelectorAll('.mi')].map((x) => x.querySelector('b').textContent + x.querySelector('.c').textContent),
        names: [...p.querySelectorAll('.mi')].map((x) => x.getAttribute('aria-label')).join('|'), roles: [...p.querySelectorAll('.mi')].every((x) => x.getAttribute('role') === 'menuitemradio'), on: [...p.querySelectorAll('[aria-checked="true"]')].map((x) => x.dataset.lang).join(), focus: document.activeElement?.dataset.lang,
        above: p.getBoundingClientRect().bottom <= document.querySelector('.statusbar').getBoundingClientRect().top, inside: p.getBoundingClientRect().right <= innerWidth };`);
      t.check('The menu: six languages, each by its own name, with English chosen and focused', m && m.items.map((x) => x.replace(/^(English|Español|Français|Deutsch|Italiano|Português).*(..)$/, '$1$2')).join() === 'EnglishEN,EspañolES,FrançaisFR,DeutschDE,ItalianoIT,PortuguêsPT' && m.on === 'en' && m.focus === 'en' && m.above && m.inside, JSON.stringify(m));
      t.check('For screen readers: a named menu of radio items, with English names too, and the note', m && m.role === 'menu' && m.label === 'Wikipedia language' && m.roles && /Deutsch, German/.test(m.names) && /Menus stay in English/.test(m.note), JSON.stringify(m));
      await t.shot('menu');
      // Only one status bar menu at a time.
      await t.js('document.getElementById("rdbtn").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 200));');
      const one = await t.js('return { lg: !!document.querySelector(".lgpop"), rd: document.querySelectorAll(".readpop").length };');
      await press();
      const two = await t.js('return { lg: !!document.querySelector(".lgpop"), rd: document.querySelectorAll(".readpop").length };');
      await t.js('document.getElementById("netbtn").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 500));');
      const three = await t.js('return { lg: !!document.querySelector(".lgpop"), net: !!document.querySelector(".netpop") };');
      t.check('Only one status bar menu is open at a time', !one.lg && one.rd === 1 && two.lg && two.rd === 1 && !three.lg && three.net, JSON.stringify([one, two, three]));
      await t.key('Escape');
      // By keyboard: Enter opens, arrows go round, Esc and Tab close, Enter chooses.
      await t.js('document.getElementById("lgbtn").focus();');
      await t.key('Enter'); await t.sleep(200);
      const at = () => t.js('return document.activeElement?.dataset.lang || document.activeElement?.id;');
      const steps = [await at()];
      for (const k of ['Down', 'End', 'Down', 'Up', 'Home']) { await t.key(k); steps.push(await at()); }
      t.check('Arrow keys, Home, and End go through it, and round', steps.join() === 'en,es,pt,en,pt,en', steps.join());
      await t.key('Escape'); await t.sleep(100);
      t.check('Esc closes it, and the focus returns to the button', !(await t.js('return !!document.querySelector(".lgpop");')) && (await at()) === 'lgbtn' && (await btn()).open === 'false');
      await t.key('Enter'); await t.sleep(200);
      for (let i = 0; i < 3; i++) await t.key('Down');
      await t.key('Enter');
      // (Announced a moment later; macOS slows timers in a window that isn't in front, like the lab's.)
      const heard = await t.waitFor('[...document.querySelectorAll("[aria-live]")].some((x) => /Wikipedia language: German/.test(x.textContent))', 3000);
      await t.sleep(300);
      b = await btn();
      t.check('Enter chooses German: DE in the status bar, the menu closed, the choice announced', b.text === 'DE▴' && b.label === 'Wikipedia language: German' && b.open === 'false' && heard, JSON.stringify({ ...b, heard }));
      t.check('…and the focus is on the button, or already on the new article\'s title', await t.js('const a = document.activeElement; return a.id === "lgbtn" || a.matches(".band h1");'), await t.js('return document.activeElement.outerHTML.slice(0, 120);'));
      t.check('The article on screen opens in German', await t.waitFor('document.querySelector(".band h1")?.textContent === "Mond" && ' + ready, 30000));
      await t.js('E2K.openArticle("Moon");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Moon" && ' + ready, 30000);
      t.check('An English article is labeled “English” now', (await tag()) === 'English/In English', await tag());
      await t.js('E2K.openArticle("de:Mond");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Mond" && ' + ready, 30000);
      t.check('A German article has no label now', (await tag()) === '', await tag());
      t.win.webContents.reload();
      await t.waitFor('document.querySelector("#lgbtn b")?.textContent === "DE"', 15000);
      t.check('Remembered after a restart', (await btn()).text === 'DE▴');
      // Options › Reading: the same choice, only on OK or Apply.
      await t.js('E2KOptions.open(E2K, "Reading"); await new Promise((r) => setTimeout(r, 700));');
      const o = await t.js('const s = document.querySelector(".options .oselect[aria-label=\'Wikipedia language\']"); return s && { v: s.value, n: s.options.length, fits: (() => { const p = document.querySelector(".options .opane").parentElement; return p.scrollWidth <= p.clientWidth; })() };');
      t.check('Options › Reading has it, showing German', o && o.v === 'de' && o.n === 6 && o.fits, JSON.stringify(o));
      await t.shot('options');
      const pick = 'const s = document.querySelector(".options .oselect[aria-label=\'Wikipedia language\']"); s.value = "fr"; s.dispatchEvent(new Event("change"));';
      await t.js(pick + ' [...document.querySelectorAll(".options .df .go")].find((x) => x.textContent === "Cancel").click();');
      t.check('Cancel leaves German', (await btn()).text === 'DE▴');
      await t.js('E2KOptions.open(E2K, "Reading"); await new Promise((r) => setTimeout(r, 700));' + pick + ' [...document.querySelectorAll(".options .df .go")].find((x) => x.textContent === "OK").click(); await new Promise((r) => setTimeout(r, 600));');
      t.check('OK changes it to French, in the status bar too', (await btn()).text === 'FR▴');
      await t.js('E2K.command("language"); await new Promise((r) => setTimeout(r, 300));');
      t.check('View › Wikipedia Language… opens the menu, with French chosen', await t.js('return document.querySelector(".lgpop .on")?.dataset.lang === "fr";'));
      await t.js('document.querySelector(".lgpop [data-lang=en]").click();');
      // A setting that isn't one of the six (a damaged one) counts as English.
      t.check('A setting that can\'t be read counts as English', await t.js('localStorage.setItem("e2k.wikiLang", "\\"xx\\""); const a = E2KLang.chosen(); localStorage.setItem("e2k.wikiLang", "{"); const b = E2KLang.chosen(); localStorage.removeItem("e2k.wikiLang"); return a === "en" && b === "en";'));
    },
  },
  {
    name: 'lang-article', group: 'Languages', title: 'Choosing a language with an article on screen opens it in that language; the menu shows its name in each, or "No article yet"',
    route: 'article/Moon',
    async run(t) {
      const at = (title, lang) => t.waitFor(`[...document.querySelectorAll(".band.article h1")].at(-1)?.textContent === ${JSON.stringify(title)} && document.querySelector(".content.article .text")?.lang === "${lang}" && document.querySelector(".content.article .text p")`, 30000);
      const open = async () => { await t.js('E2K.command("language");'); await t.waitFor('[...document.querySelectorAll(".lgpop .n")].every((x) => x.textContent)', 15000); };
      const rows = () => t.js('return Object.fromEntries([...document.querySelectorAll(".lgpop [data-lang]")].map((x) => [x.dataset.lang, x.querySelector(".n")?.textContent]));');
      const pick = (c) => t.js(`document.querySelector(".lgpop [data-lang=${c}]").click();`);
      const chosen = () => t.js('return E2KLang.chosen();');
      await at('Moon', 'en');
      await open();
      let r = await rows();
      t.check('The menu has its name in every language', JSON.stringify(r) === JSON.stringify({ en: 'Moon', es: 'Luna', fr: 'Lune', de: 'Mond', it: 'Luna', pt: 'Lua' }), JSON.stringify(r));
      t.check('…which screen readers hear', await t.js('return document.querySelector(".lgpop [data-lang=de]").getAttribute("aria-label") === "Deutsch, German: Mond";'));
      await t.sleep(500); await t.shot('menu');
      await pick('de');
      t.check('Deutsch opens Mond, and becomes the language', await at('Mond', 'de') && (await chosen()) === 'de');
      t.check('…with no label by the title', !(await t.js('return !!document.querySelector(".lgtag");')));
      await t.js('E2K.command("back");');
      t.check('Back returns to Moon, labeled English', await at('Moon', 'en') && await t.waitFor('document.querySelector(".lgtag")?.textContent === "English"', 5000));
      await open(); await pick('de');
      t.check('Choosing the language already chosen opens the article in it too', await at('Mond', 'de'));
      await open(); await pick('fr');
      t.check('From one to another: Lune', await at('Lune', 'fr') && (await chosen()) === 'fr');
      await open(); await pick('en');
      t.check('…and back to Moon', await at('Moon', 'en') && (await chosen()) === 'en');
      // An article some Wikipedias don't have (made up here, so it can't be written one day).
      await t.js('const real = Wiki.versions; window.__real = real; Wiki.versions = async (x) => { const v = { ...(await real(x)) }; delete v.it; return v; };');
      await open(); r = await rows();
      t.check('One that isn\'t written in Italian: "No article yet"', r.it === 'No article yet' && r.de === 'Mond', JSON.stringify(r));
      const look = await t.js('const s = (c) => { const x = document.querySelector(".lgpop [data-lang=" + c + "]"), b = x.querySelector("b"); return getComputedStyle(b).color + getComputedStyle(x).opacity + x.getAttribute("aria-disabled"); }; return [s("it"), s("es")];');
      t.check('…with the language itself looking like any other', look[0] === look[1], look.join(' | '));
      await t.sleep(300); await t.shot('no-article');
      await pick('it'); await t.sleep(1500);
      t.check('It can be chosen: the language changes, the article stays, and the status bar says why', (await chosen()) === 'it' && await at('Moon', 'en') && /no Italian article about “Moon” yet/.test(await t.js('return document.querySelector(".statusbar").innerText;')), await t.js('return document.querySelector(".statusbar").innerText;'));
      await t.js('Wiki.versions = window.__real; E2K.go("home");');
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.js('E2K.command("language");'); await t.sleep(300);
      t.check('Away from articles the menu is the plain one', await t.js('return !document.querySelector(".lgpop .n") && !document.querySelector(".lgpop.art");'));
      await pick('en');
      // A long name is cut short, not wrapped; the menu stays inside the window, in every theme.
      await t.js('E2K.openArticle("Treaty on the Prohibition of Nuclear Weapons");');
      await at('Treaty on the Prohibition of Nuclear Weapons', 'en');
      for (const th of await t.js('return [...E2KThemes.list || []].map((x) => x.id || x);')) {
        await t.js(`localStorage.setItem("e2k.theme", JSON.stringify(${JSON.stringify(th)})); E2K.applyPrefs();`); await t.sleep(700);
        await t.waitFor('E2K && document.querySelector(".content.article .text p")', 15000);
        await open();
        const m = await t.js('const p = document.querySelector(".lgpop"), r = p.getBoundingClientRect(); return { in: r.left >= 0 && r.right <= innerWidth && r.top >= 0, tall: Math.max(...[...p.querySelectorAll(".it")].map((x) => x.offsetHeight)), over: p.scrollWidth > p.clientWidth };');
        t.check(`${th}: long names fit`, m.in && m.tall < 34 && !m.over, JSON.stringify(m));
        await t.shot('long-' + th);
        await t.key('Escape');
      }
      await noNet(t, true);
      await t.js('E2K.command("language");'); await t.sleep(300);
      t.check('Without a connection the menu doesn\'t offer names', !(await t.js('return !!document.querySelector(".lgpop .n");')));
      await noNet(t, false);
    },
  },
  {
    name: 'lang-content', group: 'Languages', title: 'Search, the Find box, Browse, and random articles in the chosen language, and back to English',
    route: 'home',
    async run(t) {
      const choose = (c) => t.js(`localStorage.setItem("e2k.wikiLang", ${JSON.stringify(JSON.stringify(c))}); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 200));`);
      const WORDS = { es: ['luna', 'Luna'], fr: ['lune', 'Lune'], de: ['mond', 'Mond'], it: ['luna', 'Luna'], pt: ['lua', 'Lua'] };
      for (const [lang, [q, title]] of Object.entries(WORDS)) {
        await choose(lang);
        await t.js(`E2K.go("search/${q}");`);
        const found = await t.waitFor(`[...document.querySelectorAll(".results .res b")].some((x) => x.textContent === "${title}")`, 20000);
        if (!t.check(`${lang}: searching “${q}” finds ${title}`, found)) continue;
        await t.js(`[...document.querySelectorAll(".results .res")].find((x) => x.querySelector("b").textContent === "${title}").click();`);
        const open = await t.waitFor(`document.querySelector(".band h1")?.textContent === "${title}" && document.querySelector(".content.article .text")?.lang === "${lang}" && document.querySelector(".content.article .text p")`, 30000);
        t.check(`${lang}: …which opens in ${lang}, with no label`, open && await t.js('return !document.querySelector(".lgtag");'));
      }
      await choose('de');
      // The Find box: suggestions as you type, and the recent articles without their prefixes.
      await t.js('const q = document.getElementById("q"); q.focus(); q.value = "photosynth"; q.dispatchEvent(new Event("input"));');
      t.check('de: the Find box suggests German articles', await t.waitFor('[...document.querySelectorAll("#suggest .si b")].some((x) => x.textContent === "Photosynthese")', 15000));
      await t.js('[...document.querySelectorAll("#suggest .si")].find((x) => x.querySelector("b").textContent === "Photosynthese").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));');
      t.check('…and opens them', await t.waitFor('document.querySelector(".band h1")?.textContent === "Photosynthese" && document.querySelector(".content.article .text")?.lang === "de"', 30000));
      await t.waitFor('JSON.parse(localStorage.getItem("e2k.history"))[0].t === "de:Photosynthese"', 15000);
      await t.js('document.getElementById("qdd").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 300));');
      const recent = await t.js('return [...document.querySelectorAll("#suggest .si b")].map((x) => x.textContent);');
      t.check('Recently viewed shows no prefixes', recent.includes('Photosynthese') && !recent.some((x) => /^(es|fr|de|it|pt):/.test(x)), recent.join(' | '));
      await t.js('[...document.querySelectorAll("#suggest .si")].find((x) => x.querySelector("b").textContent === "Lune").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));');
      t.check('…and one in another language opens in it, labeled', await t.waitFor('document.querySelector(".band h1")?.textContent === "Lune" && document.querySelector(".lgtag")?.textContent === "Français"', 30000));
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      await t.shot('label');
      // Browse and Random.
      await t.js('E2K.go("explore");');
      const CARDS = 'document.querySelectorAll(".cards .card:not(.ghost)").length === 8';
      t.check('de: Browse fills', await t.waitFor(CARDS, 30000));
      await t.waitFor('[...document.querySelectorAll(".cards .card p")].filter((p) => p.textContent.length > 20).length >= 6', 15000);
      const de = await t.js('return { t: [...document.querySelectorAll(".cards .card b")].map((x) => x.textContent), p: [...document.querySelectorAll(".cards .card p")].map((x) => x.textContent).join(" ") };');
      t.check('de: the cards are in German, opening text too', (de.p.match(/\b(der|die|das|ist|eine?|und|war)\b/g) || []).length > 12, de.p.slice(0, 200));
      await t.shot('browse-german');
      // Changing the language while Browse is on screen picks new ones at once.
      await choose('en');
      await t.waitFor(`${CARDS} && [...document.querySelectorAll(".cards .card b")][0].textContent !== ${JSON.stringify(de.t[0])}`, 30000);
      await t.waitFor('[...document.querySelectorAll(".cards .card p")].filter((p) => p.textContent.length > 20).length >= 6', 15000);
      const en = await t.js('return [...document.querySelectorAll(".cards .card p")].map((x) => x.textContent).join(" ");');
      t.check('Choosing English redraws Browse in English', (en.match(/\b(the|is|was|and|of)\b/g) || []).length > 12, en.slice(0, 200));
      await choose('de');
      await t.js('E2K.go("random");');
      const rnd = await t.waitFor('document.querySelector(".content.article .text")?.lang === "de" && document.querySelector(".content.article .text p")', 40000);
      t.check('de: a random article is a German one', rnd, await t.js('return document.querySelector("#view").innerText.replace(/\\s+/g, " ").slice(0, 300) + " [" + document.querySelector(".content.article .text")?.lang + "]";'));
      await choose('en');
      await t.js('E2K.go("search/moon");');
      t.check('Back in English, search is English again', await t.waitFor('[...document.querySelectorAll(".results .res b")].some((x) => x.textContent === "Moon")', 20000));
    },
  },
  {
    name: 'lang-home', group: 'Languages', title: 'Home, today\'s featured article, the Timeline, and Media in each language, redrawn as soon as another is chosen; activities stay in English',
    route: 'home',
    async run(t) {
      const choose = (c) => t.js(`localStorage.setItem("e2k.wikiLang", ${JSON.stringify(JSON.stringify(c))}); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 200));`);
      const READY = (l) => `document.querySelector(".home .disc p")?.lang === "${l}" && document.querySelector(".home .disc p").textContent.length > 60 && document.querySelector(".home .alm .list")?.lang === "${l}" && document.querySelectorAll(".home .ev").length > 1`;
      await t.waitFor('document.querySelectorAll(".home .ev").length > 1', 30000);
      const titles = new Set();
      for (const lang of ['es', 'fr', 'de', 'it', 'pt']) {
        await choose(lang);   // Home is on screen: it changes by itself
        if (!t.check(`${lang}: Home redraws, with a discovery and an almanac in ${lang}`, await t.waitFor(READY(lang), 30000), await t.js('return document.querySelector(".home .disc")?.innerText + " / " + document.querySelector(".home .alm .list")?.lang;'))) continue;
        const m = await t.js('const d = document.querySelector(".home .disc"), c = document.querySelector(".home .dialcap span"); return { t: d.querySelector("b").textContent, small: [...document.querySelectorAll(".home .ev div")].filter((x) => /^\\p{Ll}/u.test(x.textContent)).length, cap: c.textContent, capLang: c.lang, over: d.scrollWidth > d.clientWidth + 1 };');
        titles.add(m.t);
        t.check(`${lang}: no language prefix, no event starting in lower case, nothing too wide`, !/^(es|fr|de|it|pt):/.test(m.t) && !m.small && !m.over, JSON.stringify(m));
        t.check(`${lang}: the picture's caption is marked with its own language`, m.cap && [lang, 'en'].includes(m.capLang), `${m.capLang}: ${m.cap}`);
        await t.sleep(700); await t.shot(`home-${lang}`);
        const again = await t.js(`const a = await Wiki.discovery(new Date(), "${lang}"), b = await Wiki.discovery(new Date(), "${lang}"), c = await Wiki.discovery(new Date(Date.now() + 864e5), "${lang}"); return [a?.ref, b?.ref, c?.ref];`);
        t.check(`${lang}: the same discovery all day, another tomorrow`, again[0] && again[0].startsWith(lang + ':') && again[0] === again[1] && again[2] && again[2] !== again[0], again.join(' | '));
      }
      t.check('Each language has its own discovery', titles.size === 5, [...titles].join(' | '));
      // Portuguese is chosen now.
      await t.js('E2K.command("featured");');
      const shown = [...titles].at(-1);
      t.check('Today\'s Featured Article opens the one on Home', await t.waitFor(`document.querySelector(".content.article .text")?.lang === "pt" && document.querySelector(".band.article h1")?.textContent === ${JSON.stringify(shown)}`, 30000), shown);
      await t.js('E2K.go("onthisday");');
      t.check('pt: the Timeline is in Portuguese, with births and deaths', await t.waitFor('document.querySelector(".text .tl")?.lang === "pt" && document.querySelectorAll(".tl-item").length > 1 && [...document.querySelectorAll(".rail")].some((x) => /Births/.test(x.innerText))', 30000));
      await t.shot('timeline-pt');
      await t.js('document.querySelector("button.tl-item").click();');
      t.check('…and an event opens its Portuguese article', await t.waitFor('document.querySelector(".content.article .text")?.lang === "pt" && document.querySelector(".content.article .text p")', 30000));
      await t.js('E2K.go("onthisday");');
      await t.waitFor('document.querySelector(".text .tl")?.lang === "pt"', 30000);
      await choose('it');
      t.check('it: the Timeline redraws in Italian, and doesn\'t promise births and deaths it hasn\'t got', await t.waitFor('document.querySelector(".text .tl")?.lang === "it" && [...document.querySelectorAll(".band .desc")].some((x) => x.textContent === "Events from across history")', 30000));
      await t.js('E2K.go("gallery");'); await choose('de');
      t.check('de: the Picture of the Day\'s caption is in German', await t.waitFor('document.querySelector(".potd .desc")?.lang === "de"', 30000), await t.js('return document.querySelector(".potd .desc")?.outerHTML;'));
      await t.shot('picture-de');
      await t.js('E2K.go("gallery/video");');
      t.check('de: Media of the Day has captions', await t.waitFor('document.querySelector(".motd .desc")?.textContent.length > 5 && ["de", "en"].includes(document.querySelector(".motd .desc").lang)', 40000), await t.js('return document.querySelector(".motd .desc")?.outerHTML;'));
      const bare = await t.js('return (await Wiki.featured(new Date(2026, 8, 14), "es")).onthisday.map((o) => o.year + " " + o.text.slice(0, 40));');
      t.check('es: a date without highlights (September 14) has events instead', bare.length >= 3, bare.join(' | '));
      const act = await t.js('const r = await Wiki.onThisDay(new Date(), "selected", "en"); return [r.lang, r.selected[0].text, r.selected[0].pages[0]?.ref];');
      t.check('What activities ask for is still English', act[0] === 'en' && !/^de:/.test(act[2]), act.join(' | '));
      await choose('en'); await t.js('E2K.go("home");');
      t.check('Back to English', await t.waitFor(READY('en'), 30000));
    },
  },
  {
    name: 'lang-home-offline', group: 'Languages', title: 'Offline without a library: the almanac and the Timeline in the chosen language, from what\'s saved with the app',
    route: 'home',
    async run(t) {
      await noNet(t, true);
      t.check('Nothing comes from Wikipedia', await t.js('return !Wiki.connected() && (await Wiki.onThisDay(new Date())).offline === true;'));
      const WORDS = { es: /\b(el|la|los|de|en)\b/, fr: /\b(le|la|les|de|des|en)\b/, de: /\b(der|die|das|den|in|wird)\b/, it: /\b(il|la|di|del|in)\b/, pt: /\b(o|a|de|do|em)\b/, en: /\b(the|of|in|and)\b/ };
      for (const [lang, words] of Object.entries(WORDS)) {
        await t.js(`localStorage.setItem("e2k.wikiLang", ${JSON.stringify(JSON.stringify(lang))}); E2K.applyPrefs(); E2K.go("home");`);
        const ok = await t.waitFor(`document.querySelector(".home .alm .list")?.lang === "${lang}" && document.querySelectorAll(".home .ev").length > 0`, 15000);
        const text = await t.js('return [...document.querySelectorAll(".home .ev div")].map((x) => x.textContent).join(" ");');
        t.check(`${lang}: the almanac`, ok && words.test(text), text.slice(0, 160));
        const days = await t.js('let few = []; for (let d = 0; d < 366; d++) { const x = new Date(2024, 0, 1 + d), r = await Wiki.onThisDay(x); if (!r.selected.length) few.push(x.toDateString()); } return few;');
        t.check(`${lang}: every day of the year has something`, !days.length, days.join());
      }
      await t.js('localStorage.setItem("e2k.wikiLang", "\\"fr\\""); E2K.applyPrefs(); E2K.go("onthisday");');
      t.check('The Timeline too', await t.waitFor('document.querySelector(".text .tl")?.lang === "fr" && document.querySelectorAll(".tl-item").length > 0', 15000));
      await t.sleep(1000); await t.shot('timeline-fr');
    },
  },
  {
    name: 'lang-leftovers', group: 'Languages', title: 'Portuguese articles: no empty parentheses, no "[carece de fontes]", and no sideways scrolling',
    route: 'article/pt%3ABrasil',
    async run(t) {
      for (const a of ['Brasil', 'Lua']) {
        await t.js(`E2K.openArticle("pt:${a}");`);
        if (!t.check(`${a} opens`, await t.waitFor(`document.querySelector(".band.article h1")?.textContent === "${a}" && document.querySelectorAll(".content.article .text p").length > 20`, 40000))) continue;
        await t.sleep(2000);
        const m = await t.js(`const x = document.querySelector(".content.article .text"), c = document.querySelector(".content.article");
          const right = c.getBoundingClientRect().left + c.clientWidth;
          const wide = [...x.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); if (r.right <= right + 1 || !r.width) return false; for (let p = e.parentElement; p && p !== c; p = p.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX)) return false; return true; }).slice(0, 4).map((e) => e.outerHTML.slice(0, 200) + " @" + Math.round(e.getBoundingClientRect().right - right));
          return { paren: ([...x.querySelectorAll("p")].slice(0, 6).map((p) => p.textContent).join(" ").match(/.{30}\\(\\s*\\).{10}/) || [""])[0], mark: (c.innerText.match(/.{20}\\[carece.{10}/) || [""])[0], over: c.scrollWidth - c.clientWidth, wide };`);
        if (a === 'Brasil') {
          const map = await t.js('const m = document.querySelector(".content.article .lmap"); if (!m) return null; m.scrollIntoView({ block: "center" }); const i = m.querySelector("img").getBoundingClientRect(), r = m.getBoundingClientRect(); return { img: Math.round(i.width), box: Math.round(r.width) };');
          t.check('Brasil: the map of its states keeps its size, so its labels fit', map && map.img === 600 && map.box === 600, JSON.stringify(map));
          await t.sleep(2500); await t.shot('map');
          t.check('Brasil: its sounds are named, not "noicon"', !(await t.js('return /noicon/i.test([...document.querySelectorAll(".rail")].at(-1).innerText);')));
        }
        t.check(`${a}: no empty parentheses`, !m.paren, m.paren);
        t.check(`${a}: no "[carece de fontes]"`, !m.mark, m.mark);
        t.check(`${a}: nothing wider than the page`, m.over <= 0, m.over + ' ' + m.wide.join('\n'));
      }
    },
  },
  {
    name: 'lang-downloads', group: 'Languages', title: 'Download for Offline in each language: kept in its language, with its pictures, and read back with no internet',
    route: 'home',
    async run(t) {
      const LIST = ['es:Fobos (satélite)', 'fr:Phobos (lune)', 'it:Fobos (astronomia)', 'pt:Fobos (satélite)', 'de:Phobos (Mond)'];
      const kept = [];
      for (const ref of LIST) {
        const lang = ref.slice(0, 2);
        const dl = await t.js(`return await window.e2k.saved.download(${JSON.stringify(ref)}, {});`);
        if (t.check(`${lang}: downloads, with its pictures`, dl.ok && dl.entry.title.startsWith(lang + ':') && dl.entry.pictures >= 1, JSON.stringify(dl).slice(0, 220))) kept.push(dl.entry.title);
        const cats = await t.js(`return (await Wiki.categories(${JSON.stringify(ref)})).map((c) => c.name);`);
        t.check(`${lang}: its categories can be listed, for Download a Category`, cats.length > 0 && cats.every((c) => c.startsWith(lang + ':')), cats.join(' | '));
      }
      await t.js('window.e2k.net.setOffline(true); E2K.updateNet();');
      const count = await t.countNetwork();
      for (const ref of kept) {
        const lang = ref.slice(0, 2), title = ref.slice(3);
        await t.js(`E2K.openArticle(${JSON.stringify(ref)});`);
        const ok = await t.waitFor(`[...document.querySelectorAll(".band.article h1")].at(-1)?.textContent === ${JSON.stringify(title)} && document.querySelector(".content.article .text")?.lang === "${lang}" && document.querySelectorAll(".content.article .text p").length > 2`, 15000);
        await t.sleep(900);
        const m = await t.js('const c = document.querySelector(".content.article"), im = [...c.querySelectorAll("img")].filter((x) => !x.loading || x.complete); return { pics: im.filter((x) => x.naturalWidth > 0).length, broken: im.filter((x) => x.complete && !x.naturalWidth && x.offsetParent).length, tag: document.querySelector(".lgtag")?.textContent, lang: E2KLang.nameOf(document.querySelector(".content.article .text").lang), text: c.innerText.length };');
        t.check(`${lang}: opens offline, marked ${m.lang}, with its pictures`, ok && m.pics > 0 && !m.broken && m.tag === m.lang && m.text > 1500, JSON.stringify(m));
      }
      const net = count();
      t.check('Nothing came from the internet', net.n === 0, net.urls.join(' '));
      await t.js('E2K.go("myarticles/downloaded");');
      t.check('All five are in Downloaded, without prefixes', await t.waitFor('document.querySelectorAll(".myart .mrow").length === 5', 8000) && !(await t.js('return /\\b(es|fr|de|it|pt):/.test(document.querySelector(".myart").innerText);')));
      await t.sleep(600); await t.shot('downloaded');
      await t.js('window.e2k.net.setOffline(false); E2K.updateNet();');
    },
  },
  // Manual sweeps, one for each language (npm run test:app -- --only lang-sweep-es; a few minutes each): the same kinds of
  // articles as reading-sweep, found through the English ones' links to other languages.
  ...['es', 'fr', 'de', 'it', 'pt'].map((lang) => ({
    name: `lang-sweep-${lang}`, group: 'Languages', title: `Many kinds of articles in ${lang}: nothing too wide, no leftover template text or closing sections, links in the same language, readable on the dark page`, manual: true,
    route: 'home', size: '1280x860', env: { E2K_TEST_TIMEOUT: '1500000' },
    async run(t) {
      const SUBJECTS = process.env.E2K_SWEEP ? process.env.E2K_SWEEP.split('|') : ['Periodic table', 'Pythagorean theorem', 'Photosynthesis', 'Caffeine', 'Tiger', '2022 FIFA World Cup', 'List of countries and dependencies by population', 'Chicago', 'Geologic time scale', 'Python (programming language)', 'London Underground', 'Climate change', 'Albert Einstein', 'Japanese language', 'Arabic alphabet', 'Mona Lisa', 'Chess', 'Flag of the United States', 'Mercury (planet)', 'Symphony No. 5 (Beethoven)', 'DNA', 'Hurricane Katrina', 'Ancient Egypt', 'The Beatles', 'France', 'Titanic'];
      await t.js(`localStorage.setItem("e2k.wikiLang", ${JSON.stringify(JSON.stringify(lang))}); E2K.applyPrefs();`);
      const page = (c) => t.js(`localStorage.setItem('e2k.readingPage', ${JSON.stringify(JSON.stringify(c))}); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 400));`);
      for (const en of SUBJECTS) {
        let ref = '';
        for (let k = 0; k < 3 && !ref; k++) { ref = await t.js(`return (await Wiki.versions(${JSON.stringify(en)}).catch(() => ({}))).${lang} || '';`); if (!ref) await t.sleep(3000); }
        if (!ref) { t.skip(`${en}`, 'no article in this language'); continue; }
        await page('light');
        await t.js(`E2K.openArticle(${JSON.stringify(ref)});`);
        const ok = await t.waitFor('E2K.route && document.querySelector(".content.article .text")?.lang === "' + lang + '" && document.querySelectorAll(".content.article .text p, .content.article .text table").length > 1 && JSON.parse(localStorage.getItem("e2k.history") || "[]")[0]?.t && !document.querySelector(".content.article .loading")', 40000);
        if (!t.check(`${ref}: opens`, ok)) continue;
        await t.sleep(2200);
        const m = await t.js(`const c = document.querySelector('.content.article'), x = c.querySelector('.text'), R = E2KLang.rules('${lang}');
          const right = c.getBoundingClientRect().left + c.clientWidth;
          const wide = c.scrollWidth > c.clientWidth + 1 ? [...x.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); if (r.right <= right + 1 || !r.width) return false; for (let p = e.parentElement; p && p !== c; p = p.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX)) return false; return true; }).slice(0, 2).map((e) => e.outerHTML.slice(0, 160)) : [];
          const text = x.innerText, facts = [...document.querySelectorAll('.facts .r')].map((r) => [...r.children].map((k) => k.textContent));
          const links = [...x.querySelectorAll('a[data-title]')].map((a) => a.dataset.title);
          const left = ['\\\\{\\\\{', '\\\\}\\\\}', '\\\\[\\\\[', 'noicon', '\\\\|thumb', 'mw-parser-output', 'TemplateStyles', 'Lua error', 'Erro', 'Error de', '\\\\( ?\\\\)'].filter((p) => p !== 'Erro' && !x.querySelector('pre, code') && new RegExp('(^|\\\\s)[^\\\\n]{0,20}' + p).test(text)).map((p) => (text.match(new RegExp('.{0,30}' + p + '.{0,30}')) || [p])[0]);
          const ends = [...x.querySelectorAll('h2')].map((h) => h.textContent.trim()).slice(-4);
          return { over: c.scrollWidth - c.clientWidth, wide, left, facts: facts.length - 2, odd: facts.filter(([k, v]) => /\\[[^\\d\\]]{3,}\\]|^[;:,]|[{}|]{2}/.test(k + ' ' + v)).slice(0, 3), links: links.length, wrong: links.filter((l) => E2KLang.of(l) !== '${lang}').length, skip: links.filter((l) => R.SKIP.test(E2KLang.show(l))).slice(0, 4), ends, drop: ends.filter((e) => R.DROP.test(e)), empty: [...x.querySelectorAll('h2')].filter((h) => { let n = h.closest('section'); return n && n.querySelector('h2') === h && !n.querySelector('img, table, video, audio, .aslot, .vslot') && n.textContent.trim() === h.textContent.trim(); }).map((h) => h.textContent), rel: [...document.querySelectorAll('.rail .lnk.sub')].map((e) => e.textContent), media: document.querySelectorAll('.mbox .mt').length };`);
        const title = ref.slice(3);
        t.check(`${title}: nothing wider than the page`, m.over <= 1, m.over + ' ' + m.wide.join(' '));
        t.check(`${title}: no leftover template text`, !m.left.length && !m.odd.length, JSON.stringify([m.left, m.odd]));
        t.check(`${title}: links stay in ${lang}, none to help or file pages`, m.links > 10 && !m.wrong && !m.skip.length, `${m.links} ${m.wrong} ${m.skip}`);
        t.check(`${title}: no closing or empty sections`, !m.drop.length && !m.empty.length, `last: ${m.ends.join(' | ')}; empty: ${m.empty.join(' | ')}`);
        t.check(`${title}: related articles, not dates`, m.rel.length > 2 && !m.rel.some((x) => /^\d+$|^\d{1,2}\.? \p{Ll}|^\d{4} \p{Ll}/u.test(x)), m.rel.join(' | '));
        t.check(`${title}: ${m.facts} facts, ${m.media} media`, true);
        const light = await t.js(CONTRAST);
        await t.shot('light-' + en.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 30));
        await page('dark');
        const dark = await t.js(CONTRAST);
        t.check(`${title}: as readable on the dark page`, dark.bad <= light.bad + Math.max(2, Math.ceil(light.bad * 0.25)), `light ${light.bad}, dark ${dark.bad} of ${dark.n}. ${JSON.stringify(dark.worst.slice(0, 3))}`);
      }
      await page('light');
    },
  })),
  {
    name: 'lang-fits', group: 'Languages', title: 'The language button, menu, and label in every theme at the narrowest window, beside the longest connection text',
    route: 'article/de%3AMond',
    async run(t) {
      await t.waitFor('document.querySelector(".content.article .text p") && document.querySelector(".lgtag")', 30000);
      t.win.setSize(980, 700); await t.sleep(500);
      for (const theme of ['bloom', 'aurora', 'sunset', 'disc', 'ocean', 'library', 'classic']) {
        await t.js(`localStorage.setItem("e2k.theme", ${JSON.stringify(JSON.stringify(theme))}); E2K.applyPrefs();`);
        await t.waitFor(`document.documentElement.dataset.theme === "${theme}"`, 5000);
        await t.sleep(1200);
        await t.waitFor('document.querySelector(".content.article .text p") && document.querySelector(".lgtag")', 30000);
        const r = await t.js(`const lum = (c) => { const [a, b, d] = c.match(/[\\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a + 0.7152 * b + 0.0722 * d; };
          const con = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
          const sb = document.querySelector('.statusbar'), net = document.getElementById('net'), was = net.textContent; net.textContent = 'Offline · Library not found';
          const box = (e) => e.getBoundingClientRect(), nb = box(document.getElementById('netbtn')), lg = box(document.getElementById('lgbtn')), rd = box(document.getElementById('rdbtn'));
          const out = { w: innerWidth, sb: sb.scrollWidth <= sb.clientWidth, net: Math.round(nb.right), order: rd.right <= lg.left + 1 && lg.right <= nb.left + 1, whole: document.getElementById('lgbtn').scrollWidth <= Math.ceil(lg.width) };
          net.textContent = was;
          // Against every color of the status bar's background, which can be a gradient.
          const cs = getComputedStyle(sb), backs = cs.backgroundImage.match(/rgba?\\([^)]+\\)/g) || [cs.backgroundColor];
          out.text = +Math.min(...backs.map((c) => con(getComputedStyle(document.querySelector('#lgbtn b')).color, c))).toFixed(1);
          const tag = box(document.querySelector('.lgtag')), band = box(document.querySelector('.band')), tools = box(document.querySelector('.band .tools')), h1 = box(document.querySelector('.band h1'));
          out.tag = tag.right <= band.right && tag.bottom <= band.bottom && tag.left >= h1.right && !(tag.top < tools.bottom && tag.bottom > tools.top && tag.right > tools.left && tag.left < tools.right);
          return out;`);
        t.check(`${theme}: the status bar fits at 980, the button is readable, and the label is clear of the title and buttons`, r.sb && r.net <= r.w && r.order && r.whole && r.text >= 4.5 && r.tag, JSON.stringify(r));
        await t.js('document.getElementById("lgbtn").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 300));');
        await t.shot(theme);
        await t.key('Escape');
      }
    },
  },
  {
    name: 'reading-menu', group: 'Reading', title: 'Reading options: the status bar menu (page, font, text size), remembered',
    route: 'article/Moon',
    async run(t) {
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      await t.sleep(1500);
      const btn = await t.js('const b = document.getElementById("rdbtn"); return b && { text: b.innerText.replace(/\\s+/g, " "), popup: b.getAttribute("aria-haspopup"), left: b.nextElementSibling?.id };');
      t.check('Aa Reading is in the status bar, left of the language button, as a menu button', btn && /Aa ?Reading/.test(btn.text) && btn.popup === 'menu' && btn.left === 'lgbtn', JSON.stringify(btn));
      const open = () => t.js('document.getElementById("rdbtn").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 300));');
      await open();
      const m = await t.js(`const p = document.querySelector('.readpop'); return p && { swatches: [...p.querySelectorAll('.sw .mi')].map((x) => x.lastChild.textContent), on: p.querySelector('.sw .mi.on')?.lastChild.textContent,
        fonts: [...p.querySelectorAll('.it b')].map((x) => x.textContent), focus: document.activeElement === p.querySelector('.sw .mi.on'), expanded: document.getElementById('rdbtn').getAttribute('aria-expanded'),
        above: p.getBoundingClientRect().bottom <= document.querySelector('.statusbar').getBoundingClientRect().top, size: p.querySelector('output').textContent };`);
      t.check('The menu opens above the status bar: Light, Sepia, Dark; three fonts; the text size', m && m.swatches.join() === 'Light,Sepia,Dark' && m.fonts.join() === 'Classic serif,Clean sans-serif,Easy to read' && m.size === '100%' && m.above, JSON.stringify(m));
      t.check('Light is chosen, and has the focus (for the keyboard and screen readers)', m && m.on === 'Light' && m.focus && m.expanded === 'true', JSON.stringify(m));
      await t.shot('menu');
      const look = () => t.js(`const c = getComputedStyle(document.querySelector('.content.article')), x = getComputedStyle(document.querySelector('.content.article .text'));
        return { page: document.documentElement.dataset.page, bg: c.backgroundColor, text: x.color, font: x.fontFamily, saved: localStorage.getItem('e2k.readingPage'), band: getComputedStyle(document.querySelector('.band')).backgroundImage.slice(0, 20),
          open: !!document.querySelector('.readpop'), on: document.querySelector('.readpop .sw .mi.on')?.lastChild.textContent };`);
      const band = (await look()).band;
      await t.js('document.querySelector(".readpop .sw .dark").click();');
      let l = await look();
      t.check('Dark: the page turns dark with light text, at once, and the menu stays open on Dark', l.page === 'dark' && l.bg === 'rgb(27, 31, 39)' && l.text === 'rgb(217, 221, 229)' && l.open && l.on === 'Dark', JSON.stringify(l));
      t.check('…and the theme (the title band) doesn\'t change', l.band === band, l.band);
      await t.sleep(200);
      t.check('…and it\'s announced', /Dark page/.test(await t.js('return document.getElementById("announce").textContent;')));
      await t.shot('dark');
      await t.js('document.querySelector(".readpop .sw .sepia").click();');
      l = await look();
      t.check('Sepia: a warm page with dark brown text', l.page === 'sepia' && l.bg === 'rgb(244, 234, 213)' && l.text === 'rgb(59, 46, 29)' && l.saved === '"sepia"', JSON.stringify(l));
      await t.js('document.querySelector(".readpop .f-hyper").click(); await document.fonts.ready;');
      l = await look();
      const loaded = await t.js('return document.fonts.check(\'16px "Atkinson Hyperlegible Next"\');');
      t.check('Easy to read: the article is in Atkinson Hyperlegible, bundled with the app', /Atkinson Hyperlegible Next/.test(l.font) && loaded && (await t.js('return document.documentElement.dataset.font;')) === 'hyper', l.font);
      await t.js('[...document.querySelectorAll(".readpop .size button")].find((b) => b.textContent === "A+").click();');
      const bigger = await t.js('return { scale: localStorage.getItem("e2k.fontScale"), out: document.querySelector(".readpop output").textContent, fs: getComputedStyle(document.documentElement).getPropertyValue("--fs").trim() };');
      t.check('A+ makes the text larger (110%), as Ctrl+= does', bigger.scale === '1.1' && bigger.out === '110%' && bigger.fs === '1.1', JSON.stringify(bigger));
      await t.js('document.querySelector(".readpop .size .reset").click();');
      t.check('Reset goes back to 100% (and is then greyed out)', await t.js('return localStorage.getItem("e2k.fontScale") === "1" && document.querySelector(".readpop .size .reset").getAttribute("aria-disabled") === "true";'));
      // At 150%, A+ is greyed out; pressed from the keyboard, the focus moves on to a button that still works.
      await t.js('E2K.setFontScale(1.4); [...document.querySelectorAll(".readpop .size button")].find((b) => b.textContent === "A+").focus();');
      await t.key('Enter');
      const top = await t.js('const a = document.activeElement; return { scale: localStorage.getItem("e2k.fontScale"), plusOff: [...document.querySelectorAll(".readpop .size button")].find((b) => b.textContent === "A+").getAttribute("aria-disabled"), focus: a.closest(".readpop") ? a.textContent : "lost" };');
      t.check('At 150% A+ is greyed out (unavailable), and the keyboard focus stays on it', top.scale === '1.5' && top.plusOff === 'true' && top.focus === 'A+', JSON.stringify(top));
      await t.key('Enter');
      t.check('…pressing it again does nothing', (await t.js('return localStorage.getItem("e2k.fontScale");')) === '1.5');
      await t.command('Smaller Text', '-');   // on a Mac through the menu bar, as ⌘− goes
      t.check('Ctrl+− (⌘− on a Mac) while the menu is open: its size shows 140%', (await t.js('return document.querySelector(".readpop output")?.textContent;')) === '140%');
      await t.js('E2K.setFontScale(1);');
      // The keyboard: the arrows move through the items, Esc closes and puts the focus back on the button.
      await t.js('document.querySelector(".readpop .sw .sepia").focus();');
      await t.key('Right');
      const f1 = await t.js('return document.activeElement.classList.contains("dark");');
      await t.key('Down');
      const f2 = await t.js('return document.activeElement.classList.contains("f-serif");');
      t.check('Arrow keys move along the swatches and down to the fonts', f1 && f2, `${f1} ${f2}`);
      await t.key('Escape');
      t.check('Esc closes the menu and the focus returns to Aa Reading', await t.js('return !document.querySelector(".readpop") && document.activeElement.id === "rdbtn" && document.getElementById("rdbtn").getAttribute("aria-expanded") === "false";'));
      await open();
      await t.js('document.getElementById("netbtn").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 400));');
      t.check('Opening the connection menu closes it', await t.js('return !document.querySelector(".readpop") && !!document.querySelector(".netpop");'));
      await t.js('document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));');
      await t.js('E2K.command("reading"); await new Promise((r) => setTimeout(r, 300));');
      t.check('View › Reading Options… opens it too', await t.js('return !!document.querySelector(".readpop");'));
      await t.key('Escape');
      t.win.webContents.reload();
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      l = await look();
      t.check('After a restart: still Sepia, in Atkinson Hyperlegible', l.page === 'sepia' && /Atkinson/.test(l.font), JSON.stringify(l));
      // The narrowest window (980 pixels): the clock gives way, and everything else still fits.
      t.win.setSize(980, 700); await t.sleep(700);
      const narrow = await t.js('const v = (q) => { const e = document.querySelector(q); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0; }; const sb = document.querySelector(".statusbar"); return { clock: v("#clock"), aa: v("#rdbtn .aa"), word: v("#rdbtn .word"), net: Math.round(document.getElementById("netbtn").getBoundingClientRect().right), w: innerWidth, fits: sb.scrollWidth <= sb.clientWidth };');
      t.check('The narrowest window: the clock gives way; Aa Reading and the connection button still fit', !narrow.clock && narrow.aa && narrow.word && narrow.net <= narrow.w && narrow.fits, JSON.stringify(narrow));
      await t.shot('narrow');
      t.win.setSize(1260, 900); await t.sleep(400);
      await t.js('localStorage.removeItem("e2k.readingPage"); localStorage.removeItem("e2k.articleFont"); E2K.applyPrefs();');
    },
  },
  {
    name: 'reading-a11y', group: 'Reading', title: 'Reading options for screen readers: names, roles, states, and announcements',
    route: 'article/Moon',
    async run(t) {
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      await t.sleep(1000);
      const d = t.win.webContents.debugger;
      if (!d.isAttached()) d.attach('1.3');
      await d.sendCommand('Accessibility.enable');
      // What a screen reader gets: Chromium's accessibility tree (roles, names, states), not the page's markup.
      const tree = async () => (await d.sendCommand('Accessibility.getFullAXTree')).nodes.filter((n) => !n.ignored);
      const prop = (n, k) => n.properties?.find((p) => p.name === k)?.value?.value;
      const node = (nodes, role, name) => nodes.find((n) => n.role?.value === role && (name instanceof RegExp ? name.test(n.name?.value || '') : n.name?.value === name));
      let nodes = await tree();
      const button = node(nodes, 'button', 'Reading options');
      t.check('The status bar button is "Reading options, button, menu, collapsed" (not "A a Reading triangle")', button && prop(button, 'hasPopup') === 'menu' && prop(button, 'expanded') === false,
        JSON.stringify(button && { name: button.name.value, hasPopup: prop(button, 'hasPopup'), expanded: prop(button, 'expanded') }));
      await t.js('document.getElementById("rdbtn").focus();');
      await t.key('Enter');
      await t.sleep(300);
      nodes = await tree();
      const menu = node(nodes, 'menu', 'Reading options');
      const radios = nodes.filter((n) => n.role?.value === 'menuitemradio').map((n) => `${n.name.value}:${prop(n, 'checked')}`);
      t.check('Enter opens it: a menu named "Reading options"', !!menu && (await t.js('return document.getElementById("rdbtn").getAttribute("aria-expanded");')) === 'true');
      t.check('Pages and fonts are radio menu items with their names, and the chosen ones are checked', radios.includes('Light page:true') && radios.includes('Dark page:false')
        && radios.some((r) => /^Easy to read, Atkinson Hyperlegible.*:false$/.test(r)) && radios.some((r) => /^Classic serif, Georgia:true$/.test(r)), radios.join(' | '));
      const groups = nodes.filter((n) => n.role?.value === 'group').map((n) => n.name?.value);
      t.check('They\'re in groups named Page, Font, and Text size', ['Page', 'Font', 'Text size'].every((g) => groups.includes(g)), groups.join(', '));
      const items = nodes.filter((n) => n.role?.value === 'menuitem').map((n) => n.name.value);
      t.check('The size buttons and the Options link are menu items with clear names', items.includes('Normal text size') && items.some((i) => /^Larger text/.test(i)) && items.some((i) => /^Smaller text/.test(i)) && items.includes('More reading options…'), items.join(' | '));
      const reset = node(nodes, 'menuitem', 'Normal text size');
      t.check('At the normal size, Reset is read as unavailable (and is still there to find)', reset && prop(reset, 'disabled') === true, JSON.stringify(reset?.properties));
      const loose = nodes.filter((n) => n.role?.value === 'StaticText' && ['Reading options', 'Page', 'Font', 'Text size', '100%'].includes(n.name?.value)).map((n) => n.name.value);
      t.check('The visible headings aren\'t read a second time', !loose.length, loose.join(', '));
      const focused = await t.js('return document.activeElement.getAttribute("aria-label");');
      t.check('The focus starts on the chosen page (Light page)', focused === 'Light page', focused);
      const bad = await t.axe();
      t.check('No serious accessibility problems with the menu open (axe)', !bad.length, bad.join('; '));
      // Choosing from the keyboard: it's announced, and the item reads as checked.
      const at = () => t.js('const a = document.activeElement; return a.getAttribute("aria-label") || a.id || a.tagName;');
      const path = [await at()];
      await t.key('Right'); path.push(await at());
      await t.key('Right'); path.push(await at());
      await t.key('Enter');
      // (Up to two seconds: macOS slows timers in a window that isn't in front, as the lab's windows aren't.)
      await t.waitFor('document.getElementById("announce").textContent === "Dark page."', 2000);
      const said = await t.js('return document.getElementById("announce").textContent;');
      nodes = await tree();
      const darkChecked = String(prop(node(nodes, 'menuitemradio', 'Dark page'), 'checked'));
      t.check('Choosing Dark from the keyboard: "Dark page." is announced, and Dark page reads as checked', said === 'Dark page.' && darkChecked === 'true',
        `focus: ${path.join(' → ')}; announced: "${said}"; Dark checked: ${darkChecked}; page: ${await t.js('return document.documentElement.dataset.page;')}`);
      await t.js('[...document.querySelectorAll(".readpop .size button")].find((b) => b.textContent === "A+").click();');
      await t.waitFor('document.getElementById("announce").textContent === "Text size 110 percent."', 2000);
      t.check('A bigger size is announced ("Text size 110 percent.")', (await t.js('return document.getElementById("announce").textContent;')) === 'Text size 110 percent.');
      await t.key('Escape');
      // Automatic: the note is the Page group's description.
      await t.js('localStorage.setItem("e2k.readingPage", "\\"auto\\""); E2K.applyPrefs(); document.getElementById("rdbtn").focus();');
      await t.key('Enter'); await t.sleep(300);
      nodes = await tree();
      const page = nodes.find((n) => n.role?.value === 'group' && n.name?.value === 'Page');
      t.check('With Automatic, the Page group\'s description says so', page && /Automatic/.test(page.description?.value || ''), page?.description?.value);
      await t.key('Escape');
      t.check('Esc puts the focus back on the button', (await t.js('return document.activeElement.id;')) === 'rdbtn');
      await t.js('localStorage.removeItem("e2k.readingPage"); E2K.setFontScale(1); E2K.applyPrefs();');
      await d.sendCommand('Accessibility.disable');
    },
  },
  {
    name: 'reading-library-dark', group: 'Reading', title: 'An offline-library article on a dark page, in Offline mode: dark, readable, its pictures with their light card',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      await t.js('localStorage.setItem("e2k.readingPage", "\\"dark\\""); E2K.applyPrefs(); E2K.openArticle("Ray Charles");');
      t.check('Offline, an article opens from the library', await t.waitFor('/Ray Charles/.test(document.querySelector("h1")?.textContent || "") && document.querySelector(".page .text p")', 15000));
      await t.sleep(2000);
      const look = await t.js(`const c = getComputedStyle(document.querySelector('.content.article')), x = getComputedStyle(document.querySelector('.content.article .text p'));
        const img = [...document.querySelectorAll('.content.article .text img, .content.article .media img')].find((i) => i.offsetParent);
        return { net: document.getElementById('net').textContent.trim(), page: document.documentElement.dataset.page, bg: c.backgroundColor, text: x.color, card: img ? getComputedStyle(img).backgroundColor : 'no picture' };`);
      t.check('It\'s Offline, on a dark page with light text', /^Offline/.test(look.net) && look.page === 'dark' && look.bg === 'rgb(27, 31, 39)' && look.text === 'rgb(217, 221, 229)', JSON.stringify(look));
      t.check('…and its pictures have their light card', look.card === 'rgb(243, 243, 239)' || look.card === 'no picture', look.card);
      await t.shot('library-article-dark');
    },
  },
  {
    name: 'reading-new-install', group: 'Reading', title: 'A new install: no What\'s New, a light page; Options › Reset All Settings puts a dark page back to Light',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 15000);
      await t.sleep(3500);   // What's New would show 1.2 seconds after start
      t.check('A new install: no What\'s New', !(await t.js('return !!document.querySelector(".dialog.whatsnew");')));
      t.check('…and the page is Light', (await t.js('return document.documentElement.dataset.page;')) === 'light');
      await t.js('localStorage.setItem("e2k.readingPage", "\\"dark\\""); localStorage.setItem("e2k.articleFont", "\\"hyper\\""); E2K.applyPrefs();');
      await t.js('E2KOptions.open(E2K, "Privacy"); await new Promise((r) => setTimeout(r, 800));');
      await t.js('[...document.querySelectorAll(".options .go")].find((b) => /Reset All Settings/.test(b.textContent)).click(); await new Promise((r) => setTimeout(r, 400));');
      await t.js('[...document.querySelectorAll(".overlay:last-child .go")].find((b) => b.textContent === "Reset").click(); await new Promise((r) => setTimeout(r, 1200));');
      const after = await t.js('return { page: document.documentElement.dataset.page, font: document.documentElement.dataset.font, saved: localStorage.getItem("e2k.readingPage") };');
      t.check('Reset All Settings: back to a light page and the classic font', after.page === 'light' && after.font === 'serif' && !after.saved, JSON.stringify(after));
    },
  },
  {
    name: 'reading-dark-article', group: 'Reading', title: 'Dark pages: Wikipedia\'s own colors, pictures, math, and printing',
    route: 'article/Periodic table',
    async run(t) {
      await t.waitFor('document.querySelector(".content.article .text table")', 30000);
      await t.sleep(2000);
      // A colored cell, as it is on the light page.
      const before = await t.js(`const td = [...document.querySelectorAll('.content.article .text table td')].find((c) => { const m = /rgb\\((\\d+), (\\d+), (\\d+)\\)$/.exec(getComputedStyle(c).backgroundColor); return m && c.textContent.trim() && +m[1] + +m[2] + +m[3] > 480 && +m[1] + +m[2] + +m[3] < 740; });
        td.id = 'probe'; return getComputedStyle(td).backgroundColor;`);
      await t.js('localStorage.setItem("e2k.readingPage", "\\"dark\\""); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 500));');
      const dark = await t.js(`const td = document.getElementById('probe'), m = /rgb\\((\\d+), (\\d+), (\\d+)\\)/.exec(getComputedStyle(td).backgroundColor);
        return { bg: getComputedStyle(td).backgroundColor, sum: +m[1] + +m[2] + +m[3], text: getComputedStyle(td).color, marked: document.querySelectorAll('.content.article [data-dk~="bg"]').length };`);
      t.check('Colored cells become dark colors (the same hues), and many are done', dark.sum < 300 && dark.marked > 50, `${before} → ${dark.bg}; ${dark.marked} recolored`);
      t.check('…with light text in them', /rgb\((1[5-9]\d|2\d\d)/.test(dark.text), dark.text);
      await t.shot('dark-table');
      const card = await t.js('const i = [...document.querySelectorAll(".content.article .text img")].find((x) => x.offsetParent); return getComputedStyle(i).backgroundColor;');
      t.check('Pictures have a light card behind them (for transparent drawings)', card === 'rgb(243, 243, 239)', card);
      await t.js('localStorage.setItem("e2k.readingPage", "\\"light\\""); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 300));');
      t.check('Back to Light: the cell has its own color again', (await t.js('return getComputedStyle(document.getElementById("probe")).backgroundColor;')) === before);
      // Printing a dark page: white paper, dark text.
      await t.js('localStorage.setItem("e2k.readingPage", "\\"dark\\""); E2K.applyPrefs();');
      const d = t.win.webContents.debugger;
      if (!d.isAttached()) d.attach('1.3');
      await d.sendCommand('Emulation.setEmulatedMedia', { media: 'print' });
      await t.sleep(400);
      const print = await t.js('return { bg: getComputedStyle(document.querySelector(".content.article")).backgroundColor, text: getComputedStyle(document.querySelector(".content.article .text p")).color, cell: getComputedStyle(document.getElementById("probe")).backgroundColor };');
      t.check('Printed, a dark page is on white with dark text, and the cells keep their own colors', print.bg === 'rgb(255, 255, 255)' && print.text === 'rgb(28, 28, 28)' && print.cell === before, JSON.stringify(print));
      await d.sendCommand('Emulation.setEmulatedMedia', { media: '' });
      // Find in Article on a dark page: matches have dark text on yellow.
      await t.command('Find in Article…', 'f');
      await t.waitFor('document.querySelector(".findbar input")', 4000);
      await t.js('const i = document.querySelector(".findbar input"); i.value = "element"; i.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 600));');
      const mark = await t.js('const m = document.querySelector("mark.fh:not(.cur)") || document.querySelector("mark.fh"); return m && { text: getComputedStyle(m).color, bg: getComputedStyle(m).backgroundColor };');
      t.check('Find in Article\'s matches have dark text on yellow on a dark page', mark && mark.text === 'rgb(26, 16, 0)', JSON.stringify(mark));
      await t.key('Escape');
      await t.js('E2K.go(E2K.route("article", "Pythagorean theorem"));');
      // Formulas are MathML, drawn as text: on a dark page they're light like the words around them.
      const mathOk = await t.waitFor('document.querySelector(".content.article .text math")', 30000);
      await t.sleep(800);
      const math = mathOk ? await t.js('return getComputedStyle(document.querySelector(".content.article .text math")).color;') : 'no math found';
      t.check('Math formulas are light on a dark page', math === 'rgb(217, 221, 229)', math);
      // Colors that mean something keep their colors: a Tube line's Yellow, and Web colors' empty swatches.
      const kept = async (title, find) => {
        await t.js(`localStorage.setItem("e2k.readingPage", "\\"light\\""); E2K.applyPrefs(); E2K.go(E2K.route("article", ${JSON.stringify(title)}));`);
        await t.waitFor(`(${find}) && !document.querySelector('.content.article .loading')`, 30000);
        await t.sleep(800);
        const light = await t.js(`const e = ${find}; e.id = 'kept'; return getComputedStyle(e).backgroundColor;`);
        await t.js('localStorage.setItem("e2k.readingPage", "\\"dark\\""); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 400));');
        const dark = await t.js('const e = document.getElementById("kept"); return { bg: getComputedStyle(e).backgroundColor, text: getComputedStyle(e).color };');
        return { light, ...dark };
      };
      const tube = await kept('London Underground', `[...document.querySelectorAll('.content.article .text td')].find((c) => c.textContent.trim() === 'Yellow')`);
      t.check('London Underground: the Circle line\'s Yellow stays yellow, with dark text', tube.bg === tube.light && tube.text === 'rgb(17, 17, 17)', JSON.stringify(tube));
      const swatch = await kept('Web colors', `[...document.querySelectorAll('.content.article .text th, .content.article .text td')].find((c) => !c.textContent.trim() && getComputedStyle(c).backgroundColor === 'rgb(255, 255, 255)')`);
      t.check('Web colors: the White swatch stays white', swatch.bg === swatch.light && swatch.bg === 'rgb(255, 255, 255)', JSON.stringify(swatch));
      await t.js('localStorage.removeItem("e2k.readingPage"); E2K.applyPrefs();');
    },
  },
  {
    name: 'reading-auto', group: 'Reading', title: 'Automatic page: follows the computer\'s dark mode, and changes with it',
    route: 'article/Moon',
    async run(t) {
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      const d = t.win.webContents.debugger;
      if (!d.isAttached()) d.attach('1.3');
      const scheme = (v) => d.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] });
      await scheme('light');
      await t.js('localStorage.setItem("e2k.readingPage", "\\"auto\\""); E2K.applyPrefs();');
      await t.sleep(300);
      t.check('Automatic, with the computer in light mode: a light page', (await t.js('return document.documentElement.dataset.page;')) === 'light');
      await scheme('dark'); await t.sleep(500);
      t.check('The computer switches to dark mode: the page turns dark by itself', (await t.js('return document.documentElement.dataset.page;')) === 'dark');
      await t.js('document.getElementById("rdbtn").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await new Promise((r) => setTimeout(r, 300));');
      const menu = await t.js('const p = document.querySelector(".readpop"); return { on: p.querySelectorAll(".sw .mi.on").length, note: p.querySelector(".auto")?.textContent || "" };');
      t.check('The menu says it\'s Automatic (dark now), with no swatch chosen', menu.on === 0 && /Automatic.*dark now/.test(menu.note), JSON.stringify(menu));
      await t.shot('auto-menu');
      await t.js('document.querySelector(".readpop .sw .light").click();');
      await scheme('dark'); await t.sleep(300);
      t.check('Picking Light in the menu stops following the computer', (await t.js('return document.documentElement.dataset.page + localStorage.getItem("e2k.readingPage");')) === 'light"light"');
      await scheme('light'); await d.sendCommand('Emulation.setEmulatedMedia', { features: [] });
      await t.js('localStorage.removeItem("e2k.readingPage"); E2K.applyPrefs();');
    },
  },
  {
    name: 'reading-options', group: 'Reading', title: 'Options › Reading: the page color (with Automatic) and the third font',
    route: 'article/Moon',
    async run(t) {
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      await t.js('E2KOptions.open(E2K, "Reading"); await new Promise((r) => setTimeout(r, 800));');
      const o = await t.js(`const g = (n) => [...document.querySelectorAll('.options input[name="' + n + '"]')].map((i) => i.closest('label').textContent.trim());
        return { fonts: g('o-font'), pages: g('o-page') };`);
      t.check('Font: Classic serif, Clean sans-serif, and Easy to read (Atkinson Hyperlegible)', o.fonts.length === 3 && /Atkinson Hyperlegible/.test(o.fonts[2]), JSON.stringify(o.fonts));
      t.check('Page: Light, Sepia, Dark, and Automatic (follows the computer\'s dark mode)', o.pages.length === 4 && /^Light$/.test(o.pages[0]) && /Automatic/.test(o.pages[3]), JSON.stringify(o.pages));
      await t.js(`const pick = (n, i) => document.querySelectorAll('.options input[name="' + n + '"]')[i].click(); pick('o-page', 2); pick('o-font', 2); await new Promise((r) => setTimeout(r, 200));`);
      const sample = await t.js('const s = document.querySelector(".options .osample"); return { page: s.dataset.page, font: s.dataset.font, bg: getComputedStyle(s).backgroundColor, family: getComputedStyle(s).fontFamily };');
      t.check('The sample shows the dark page in Atkinson Hyperlegible before saving', sample.page === 'dark' && sample.bg === 'rgb(27, 31, 39)' && /Atkinson/.test(sample.family), JSON.stringify(sample));
      t.check('…and the article doesn\'t change until OK or Apply', (await t.js('return document.documentElement.dataset.page;')) === 'light');
      await t.shot('options-reading');
      await t.js('[...document.querySelectorAll(".options .df .go")].find((b) => b.textContent === "OK").click(); await new Promise((r) => setTimeout(r, 400));');
      t.check('OK: the article is dark, in Atkinson Hyperlegible, and it\'s saved', await t.js('return document.documentElement.dataset.page === "dark" && document.documentElement.dataset.font === "hyper" && localStorage.getItem("e2k.readingPage") === "\\"dark\\"";'));
      await t.js('localStorage.removeItem("e2k.readingPage"); localStorage.removeItem("e2k.articleFont"); E2K.applyPrefs();');
    },
  },
  {
    // Manual (--only reading-shots): screenshots of the reading options for a person to look over at each release.
    name: 'reading-shots', group: 'Reading', title: 'Reading options, screenshots: fonts, every page in each color, Dark in every theme, the narrowest window, Print Preview, a downloaded article offline', manual: true,
    route: 'home', size: '1280x860', env: { E2K_TEST_TIMEOUT: '1800000' },
    async run(t) {
      const sleep = t.sleep;
      const set = (prefs) => t.js(`for (const [k, v] of Object.entries(${JSON.stringify(prefs)})) localStorage.setItem('e2k.' + k, JSON.stringify(v)); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 600));`);
      const go = async (r, ready, ms = 30000) => { await t.js(`E2K.go(${JSON.stringify(r)});`); const ok = await t.waitFor(ready, ms); await sleep(1800); return ok; };
      const ARTICLE = 'document.querySelector(".content.article .text p") && !document.querySelector(".content.article .loading")';
      // Fonts, on a light page.
      await go('article/Moon', ARTICLE);
      for (const f of ['serif', 'sans', 'hyper']) { await set({ articleFont: f, readingPage: 'light' }); await t.js('await document.fonts.ready;'); await t.shot(`font-${f}`); }
      await set({ articleFont: 'serif' });
      // Every page in each color.
      const PAGES = [['article/Moon', ARTICLE], ['search/Moon', 'document.querySelector(".results .res")'], ['explore', 'document.querySelectorAll(".cards .card:not(.ghost)").length === 8'],
        ['onthisday', 'document.querySelector(".tl-item")'], ['gallery', 'document.querySelector(".potd figure img")'], ['activities', 'document.querySelector(".gcard")'],
        ['myarticles/history', 'document.querySelector(".myart .mrow")'], ['myarticles/favorites', 'document.querySelector(".myart .content")']];
      for (const page of ['light', 'sepia', 'dark']) {
        await set({ readingPage: page });
        for (const [r, ready] of PAGES) {
          const ok = await go(r, ready);
          t.check(`${r} opens (${page})`, ok);
          await t.shot(`${page}-${r.replace(/\W+/g, '-')}`);
        }
      }
      // Dark in all seven themes, and the narrowest window (980 pixels) in each.
      for (const theme of ['bloom', 'aurora', 'sunset', 'disc', 'ocean', 'library', 'classic']) {
        await set({ theme, readingPage: 'dark' });
        await go('article/Moon', ARTICLE);
        await t.shot(`dark-theme-${theme}`);
        t.win.setSize(980, 700); await sleep(900);
        const fits = await t.js('const sb = document.querySelector(".statusbar"); const a = document.querySelector("#rdbtn .aa"); return { fits: sb.scrollWidth <= sb.clientWidth, aa: getComputedStyle(a).color, bg: getComputedStyle(sb).backgroundColor };');
        t.check(`${theme}: the status bar fits at 980 pixels, Aa Reading readable`, fits.fits, JSON.stringify(fits));
        await t.shot(`narrow-${theme}`);
        t.win.setSize(1280, 860); await sleep(700);
      }
      await set({ theme: 'bloom' });
      // Print Preview from a dark page: white paper.
      await go('article/Moon', ARTICLE);
      await t.command('Print Preview…', 'p');
      let preview = null;
      for (let i = 0; i < 40 && !preview; i++) { await sleep(250); preview = t.windows().find((w) => w !== t.win); }
      t.check('Print Preview opens from a dark page', !!preview);
      if (preview) { await sleep(4000); await t.shot('print-preview-from-dark', preview); preview.close(); await sleep(500); }
      // A downloaded article, read offline on a dark page.
      await t.js('E2K.openArticle("Io (moon)");');
      // (Once the article has loaded: a click before that doesn't start the download.)
      await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Download for Offline" && document.querySelectorAll(".content.article .text p").length > 3', 40000);
      await sleep(1500);
      await t.js('document.querySelector(".bsplit .dmain").click();');
      t.check('Io (moon) downloads', await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Downloaded"', 180000));
      await t.js('window.e2k.net.setOffline(true); E2K.updateNet(); E2K.go("home"); setTimeout(() => E2K.openArticle("Io (moon)"), 300);');
      t.check('Offline, it opens on a dark page', await t.waitFor('document.querySelector(".band h1")?.textContent === "Io (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 20000)
        && (await t.js('return document.documentElement.dataset.page;')) === 'dark');
      await sleep(2500);
      await t.shot('dark-downloaded-offline');
      await t.js('window.e2k.net.setOffline(false); E2K.updateNet(); localStorage.removeItem("e2k.readingPage"); E2K.applyPrefs();');
    },
  },
  {
    // Manual (--only reading-system-dark, best in the lab): the system's own dark mode switched while the app is open,
    // with the page on Automatic. Restores the system's setting afterwards.
    name: 'reading-system-dark', group: 'Reading', title: 'Automatic follows the system\'s real dark mode while the app is open (Windows, macOS, Linux), then the setting is restored', manual: true,
    route: 'article/Moon',
    async run(t) {
      const { execSync } = require('child_process');
      const sh = (c) => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }).trim(); } catch (e) { return 'ERR ' + (e.stderr || e.message || '').trim().slice(0, 200); } };
      const P = process.platform;
      const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
      // Windows: the apps' theme in the registry, then the broadcast Settings sends so programs notice.
      const winBroadcast = `powershell -NoProfile -Command "Add-Type -Namespace W -Name M -MemberDefinition '[DllImport(\\"user32.dll\\",CharSet=CharSet.Auto)] public static extern System.IntPtr SendMessageTimeout(System.IntPtr h,uint m,System.UIntPtr w,string l,uint f,uint t,out System.UIntPtr r);'; $r=[System.UIntPtr]::Zero; [W.M]::SendMessageTimeout([System.IntPtr]0xffff,0x1A,[System.UIntPtr]::Zero,'ImmersiveColorSet',2,5000,[ref]$r) | Out-Null"`;
      const get = { win32: () => /0x0/.test(sh(`reg query ${KEY} /v AppsUseLightTheme`)) ? 'dark' : 'light',
        darwin: () => (sh(`osascript -e 'tell application "System Events" to tell appearance preferences to get dark mode'`) === 'true' ? 'dark' : 'light'),
        linux: () => (/dark/.test(sh('gsettings get org.gnome.desktop.interface color-scheme')) ? 'dark' : 'light') }[P];
      const put = { win32: (m) => { sh(`reg add ${KEY} /v AppsUseLightTheme /t REG_DWORD /d ${m === 'dark' ? 0 : 1} /f`); sh(winBroadcast); },
        darwin: (m) => sh(`osascript -e 'tell application "System Events" to tell appearance preferences to set dark mode to ${m === 'dark'}'`),
        linux: (m) => sh(`gsettings set org.gnome.desktop.interface color-scheme ${m === 'dark' ? "'prefer-dark'" : "'default'"}`) }[P];
      if (!get) return t.skip('This system', 'not Windows, macOS, or Linux');
      await t.waitFor('document.querySelector(".content.article .text p")', 30000);
      const before = get();
      await t.js('localStorage.setItem("e2k.readingPage", "\\"auto\\""); E2K.applyPrefs();');
      const page = () => t.js('return document.documentElement.dataset.page;');
      try {
        for (const m of ['dark', 'light', 'dark']) {
          put(m);
          const ok = await t.waitFor(`document.documentElement.dataset.page === ${JSON.stringify(m)}`, 8000);
          t.check(`The system switched to ${m} mode: the page turns ${m} by itself`, ok, `system says ${get()}, page ${await page()}`);
          if (m === 'dark') await t.shot(`system-dark-${P}`);
        }
      } finally {
        put(before);
        await t.js('localStorage.removeItem("e2k.readingPage"); E2K.applyPrefs();');
      }
      t.check(`The system's setting is back as it was (${before})`, get() === before);
    },
  },
  {
    name: 'lang-facts', group: 'Languages', title: 'Fact boxes in other languages become Quick facts, and none is left in the introduction',
    route: 'home',
    async run(t) {
      // [article, a fact it must have, a value that must be one fact by itself]
      const LIST = [['fr:Tigre', 'Ordre', 'Carnivora'], ['fr:The Beatles', "Pays d'origine", 'Royaume-Uni'], ['fr:France', 'Devise', 'Liberté'], ['fr:La Joconde', 'Artiste', 'Vinci'],
        ['de:London Underground', 'Stadt', 'London'], ['de:Tiger', 'Ordnung', 'Raubtiere'], ['de:Titanic (Schiff)', 'Schiffstyp', 'Passagier'], ['pt:Cafeína', 'CAS', '58-08-2'], ['pt:Lua', 'Adjetivos', 'Lunar'], ['it:Chicago', 'Stato', 'Stati Uniti']];
      for (const [ref, key, value] of LIST) {
        await t.js(`E2K.openArticle(${JSON.stringify(ref)});`);
        const title = ref.slice(3);
        await t.waitFor(`document.querySelector(".band.article h1")?.textContent === ${JSON.stringify(title)} && document.querySelectorAll(".content.article .text p").length > 5`, 40000);
        const r = await t.js('return { facts: [...document.querySelectorAll(".facts .r")].map((x) => [...x.children].map((c) => c.textContent)), left: [...document.querySelectorAll(".content.article .text .infobox")].filter((b) => { const h2 = document.querySelector(".content.article .text h2"); return !h2 || (b.compareDocumentPosition(h2) & 4); }).length };');
        const f = r.facts.find((x) => x[0] === key);
        t.check(`${ref}: "${key}" is a quick fact`, !!f && f[1].includes(value), JSON.stringify(r.facts).slice(0, 700));
        t.check(`${ref}: no fact is only a joining word`, !r.facts.some((x) => /^(ou|o|oder|y|e|et|und)$/i.test(x[1])), JSON.stringify(r.facts).slice(0, 400));
        t.check(`${ref}: no fact box is left in the introduction`, r.left === 0, r.left);
        await t.shot(ref.replace(/\W+/g, '-'));
        await t.sleep(1200);
      }
    },
  },
  {
    name: 'reading-boxes', group: 'Reading', title: 'Sound boxes ("Listen") and galleries on the dark and sepia pages: dark boxes, readable links',
    route: 'home',
    async run(t) {
      for (const [title, sel] of [['The Beatles', '.sounds'], ['Flag of the United States', 'ul.gallery']]) {
        await t.js(`E2K.openArticle(${JSON.stringify(title)});`);
        await t.waitFor(`document.querySelector(".band.article h1")?.textContent === ${JSON.stringify(title)} && document.querySelectorAll(".content.article .text p").length > 10`, 40000);
        if (!(await t.js(`return !!document.querySelector(".content.article .text ${sel}");`))) { t.skip(title, 'has no ' + sel + ' now'); continue; }
        for (const page of ['dark', 'sepia']) {
          await t.js(`localStorage.setItem('e2k.readingPage', '"${page}"'); E2K.applyPrefs(); document.querySelector(".content.article .text ${sel}").scrollIntoView({ block: "center" });`);
          await t.sleep(1800); await t.shot(`${page}-${title.replace(/ /g, '-')}`);
          const r = await t.js(CONTRAST);
          const mine = r.worst.filter((w) => /gallery|adesc|^a$|h6/.test(w.el) && w.text !== 'Quick facts');
          t.check(`${title}, ${page}: its ${sel} and links are readable`, !mine.length, JSON.stringify(mine));
        }
      }
      await t.js("localStorage.setItem('e2k.readingPage', '\"light\"'); E2K.applyPrefs();");
    },
  },
  {
    // A long, manual sweep (run it with --only reading-sweep): many kinds of articles in each page color. In every one,
    // the contrast of all the article's text is measured, on the light page and then dark and sepia; text that's hard
    // to read only on the new pages is listed. Screenshots at each article's trickiest place, for a person to look at.
    name: 'reading-sweep', group: 'Reading', title: 'Reading options: page colors and fonts across many kinds of articles', manual: true,
    route: 'home', size: '1280x860', env: { E2K_TEST_TIMEOUT: '3600000' },
    async run(t) {
      // [title, where to look: a selector (and text it contains), what it tests]
      const ARTICLES = [
        ['Moon', '.facts', 'infobox facts, photos'],
        ['Periodic table', 'table', 'a table colored by group'],
        ['Pythagorean theorem', '.mwe-math-element', 'math, diagrams'],
        ['Quadratic formula', '.mwe-math-element', 'display math'],
        ['Photosynthesis', 'figure', 'transparent diagrams, chemical equations'],
        ['Caffeine', 'figure', 'chemical structures'],
        ['Tiger', 'table', 'taxonomy colors'],
        ['2022 FIFA World Cup', 'table', 'sports tables, flags, colored rows'],
        ['List of countries and dependencies by population', 'table', 'a large sortable table'],
        ['Chicago', 'table', 'a climate table colored by temperature'],
        ['Geologic time scale', 'table', 'a table colored by period'],
        ['Python (programming language)', 'pre', 'code with syntax colors'],
        ['London Underground', 'table', 'line colors'],
        ['Climate change', 'figure', 'charts'],
        ['Albert Einstein', 'blockquote', 'quotations, signature'],
        ['Japanese language', 'table', 'Japanese script, ruby text'],
        ['Arabic alphabet', 'table', 'right-to-left script in tables'],
        ['Mona Lisa', 'figure', 'paintings'],
        ['Chess', 'table', 'chessboard diagrams'],
        ['Flag of the United States', 'figure', 'flags with white parts'],
        ['Web colors', 'table', 'color swatches that must keep their colors'],
        ['Morse code', 'table', 'symbol tables'],
        ['The Raven', 'blockquote', 'poetry'],
        ['Mercury', 'ul', 'a disambiguation page'],
        ['Symphony No. 5 (Beethoven)', 'figure', 'music notation'],
        ['DNA', 'figure', 'scientific diagrams'],
        ['Hurricane Katrina', 'figure', 'storm maps with color scales'],
        ['Electromagnetic spectrum', 'table', 'colored diagrams and tables'],
        ['Ancient Egypt', 'figure', 'hieroglyphs, timelines'],
        ['Rainbow', 'figure', 'color photographs'],
      ];
      const FONT_ARTICLES = ['Moon', 'Japanese language', 'Python (programming language)', 'Morse code', 'The Raven', 'Arabic alphabet'];
      const slug = (x) => x.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40);
      const setPrefs = (page, font = 'serif') => t.js(`localStorage.setItem('e2k.readingPage', ${JSON.stringify(JSON.stringify(page))});
        localStorage.setItem('e2k.articleFont', ${JSON.stringify(JSON.stringify(font))}); E2K.applyPrefs(); await new Promise((r) => setTimeout(r, 400));`);
      async function open(title) {
        await t.js(`E2K.go(E2K.route('article', ${JSON.stringify(title)}));`);
        const ok = await t.waitFor(`document.querySelector('.content.article .text p') && !document.querySelector('.content.article .loading')`, 30000);
        await t.sleep(2500);   // pictures
        return ok;
      }
      async function spot(sel) {
        return t.js(`const c = document.querySelector('.content.article'); const el = [...c.querySelectorAll(${JSON.stringify('.text ' + sel + ', .media ' + sel)})].find((e) => e.offsetParent);
          c.scrollTop = 0; if (el) c.scrollTop = el.getBoundingClientRect().top - c.getBoundingClientRect().top - 70; await new Promise((r) => setTimeout(r, 900)); return !!el;`);
      }
      // Every piece of text in the article (not only what's on screen): its color against what's behind it.
      const scan = () => t.js(CONTRAST);
      const summary = [];
      for (const [title, sel, what] of ARTICLES) {
        await setPrefs('light');
        if (!(await open(title))) { t.check(`${title}: opens`, false); continue; }
        const light = await scan();
        const dup = await t.js(`const file = (u) => (/\\/(?:thumb\\/)?[0-9a-f]\\/[0-9a-f]{2}\\/([^/?#]+)/.exec(u || '') || [])[1] || '';
          const lead = file(document.querySelector('.content.article .media .frame img')?.getAttribute('src')); if (!lead) return 0;
          const opening = []; for (const el of document.querySelector('.content.article .text').children) { if (el.tagName === 'H2' || el.querySelector('h2')) break; opening.push(el); }
          return opening.flatMap((el) => [...el.querySelectorAll('img'), ...(el.matches('img') ? [el] : [])]).filter((i) => file(i.getAttribute('src')) === lead).length;`);
        t.check(`${title}: the top picture isn't repeated in the opening section`, dup === 0, `${dup} copies`);
        const row = { title, what, light: light.bad };
        for (const page of ['dark', 'sepia']) {
          await setPrefs(page);
          const r = await scan();
          row[page] = r.bad; row[page + 'Worst'] = r.worst; if (page === 'dark') row.recolored = r.recolored;
          // Hard-to-read text that the light page doesn't have. A few are allowed: Wikipedia's own hard-to-read cells
          // (counted on the light page too) shift a little with each page's link color.
          t.check(`${title} (${what}): ${page} page has no hard-to-read text the light page doesn't`, r.bad <= light.bad + Math.max(2, Math.ceil(light.bad * 0.25)),
            `${r.n} pieces of text; under 3:1: light ${light.bad}, ${page} ${r.bad}. ${JSON.stringify(r.worst.slice(0, 3))}`);
          await spot(sel);
          await t.shot(`${page}-${slug(title)}`);
        }
        if (FONT_ARTICLES.includes(title)) {
          await setPrefs('light', 'hyper');
          await t.sleep(300);
          const font = await t.js(`await document.fonts.load('16px "Atkinson Hyperlegible Next"'); await document.fonts.ready; return { loaded: document.fonts.check('16px "Atkinson Hyperlegible Next"'), family: getComputedStyle(document.querySelector('.content.article .text p')).fontFamily };`);
          t.check(`${title}: Atkinson Hyperlegible is used and loaded`, font.loaded && /Atkinson/.test(font.family), JSON.stringify(font));
          await spot(sel);
          await t.shot(`hyper-${slug(title)}`);
        }
        summary.push(row);
      }
      // Library's warm dark page, on two colorful articles.
      await t.js(`localStorage.setItem('e2k.theme', '"library"'); E2K.applyPrefs();`);
      for (const [title, sel] of [['Chicago', 'table'], ['Periodic table', 'table']]) {
        await setPrefs('dark'); await open(title); await spot(sel); await t.shot(`library-dark-${slug(title)}`);
      }
      require('fs').writeFileSync(require('path').join(t.out, 'sweep.json'), JSON.stringify(summary, null, 2));
      await setPrefs('light');
    },
  },

  {
    name: 'whats-new', group: 'General', title: 'What\'s New after an update, once',
    route: 'home',
    async run(t) {
      const { ver, own, shown } = await whatsNewOpen(t);
      const text = shown ? await t.js('return document.querySelector(".dialog.whatsnew").innerText;') : '';
      t.check(own ? 'What\'s New shows after an update' : 'What\'s New opens from the Help menu', shown);
      t.check(`It names the release it's for (${WHATS_NEW_FOR})`, text.includes(WHATS_NEW_FOR), `${ver}: ${text.slice(0, 80)}`);
      t.check('"Aa Reading" is drawn as it looks in the status bar', await t.js('const c = document.querySelector(".dialog.whatsnew .sbchip"); return !!c && /Reading/.test(c.innerText) && getComputedStyle(c).backgroundColor === "rgb(0, 0, 0)";'));
      const pics = await t.js(`const im = [...document.querySelectorAll(".dialog.whatsnew .wnpics img")];
        await Promise.all(im.map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
        return im.map((i) => ({ ok: i.naturalWidth === 480, alt: i.alt, w: Math.round(i.getBoundingClientRect().width) }));`);
      t.check('Three pictures, each loaded, described for screen readers, and side by side', pics.length === 3 && pics.every((p) => p.ok && p.alt && p.w > 150 && p.w < 300), JSON.stringify(pics));
      t.check('…with a name and a line under each, then "Also new"', await t.js('return document.querySelectorAll(".dialog.whatsnew figcaption b").length === 3 && /Also new/.test(document.querySelector(".dialog.whatsnew .wnalso")?.innerText || "");'));
      await t.sleep(1200);   // past its fade-in
      await t.shot('whats-new');
      t.win.webContents.reload();
      await t.sleep(4000);
      t.check('It doesn\'t show again', !(await t.js('return !!document.querySelector(".dialog.whatsnew");')));
    },
  },

  // ---------- offline library: downloading ----------
  {
    name: 'library-window', group: 'Offline library', title: 'The Offline Library window and Kiwix\'s catalog',
    route: 'home', env: { E2K_LIBRARY_TEST: '1' },
    async run(t) {
      await openLibrary(t);
      t.check('With no library, the walkthrough opens', await t.js('return !!document.querySelector(".wz") && !document.querySelector(".offline");'));
      t.check('Kiwix\'s catalog loads', await catalogIn(t));
      const names = Object.fromEntries((await t.lib()).packs.filter((p) => p.size).map((p) => [p.id, Math.round(p.size / 1e8) / 10]));
      t.check('…with every English library\'s size, and no other language\'s', ['top_maxi', 'top_nopic', 'all_maxi', 'all_nopic'].every((p) => names[p] > 1) && !Object.keys(names).some((n) => n.includes(':')), JSON.stringify(names));
      await t.js(`${label('Next ›')}.click();`);
      const rows = await t.js('return [...document.querySelectorAll(".wz .o")].map((o) => o.innerText.replace(/\\s+/g, " "));');
      t.check('Essentials and Everything are offered with their sizes', /Essentials.*GB/.test(rows[0]) && /Everything.*7 million.*GB/.test(rows[1]), rows.join(' / '));
      // The other languages, for real: each is in Kiwix's catalog under the name the app expects.
      const all = await t.js(`const out = {}; for (const l of ['es', 'fr', 'de', 'it', 'pt']) { const s = await window.e2k.library.catalog(l); out[l] = s.packs.filter((p) => p.lang === l && p.kind !== 'test' && p.size > 5e8 && p.url).length; } return out;`);
      t.check('Kiwix has all four libraries in each of the other five languages', Object.values(all).every((n) => n === 4), JSON.stringify(all));
      await t.shot('offline-library');
    },
  },
  {
    name: 'download', group: 'Offline library', title: 'Download a library (Ray Charles, 3 MB) and read from it',
    route: 'home', env: { E2K_LIBRARY_TEST: '1' },
    async run(t) {
      await openLibrary(t);
      await catalogIn(t);
      const r = await t.js('return await window.e2k.library.download("test");');
      t.check('The download starts', !r.error, r.error || '');
      const s = await waitInstalled(t);
      t.check('It finishes and installs', s.current && s.current.pack === 'test', s.download ? `${s.download.status} ${s.download.error || ''}` : '');
      if (!s.current) return;
      const file = path.join(s.dir, s.current.file);
      t.check('The file is complete', fs.existsSync(file) && fs.statSync(file).size === s.current.size, `${fs.existsSync(file) ? fs.statSync(file).size : 'missing'} of ${s.current.size}`);
      t.check('No partial file is left', !libFiles(s.dir).some((f) => f.endsWith('.part')));
      t.check('The library opens', s.open && s.open.articles > 0, JSON.stringify(s.open));
      t.check('Its article is found', !!(await t.js('return await window.e2k.library.find("Ray Charles");')));
      await t.shot('installed');
      t.result = s;
    },
    after(ctx) {
      // Keep the library for the scenarios that need one (saves downloading it again and again).
      const lib = JSON.parse(fs.readFileSync(path.join(ctx.profile, 'library.json'), 'utf8'));
      if (!lib.current) return;
      const dir = lib.dir ? path.resolve(ctx.profile, lib.dir) : path.join(ctx.profile, 'Library');
      fs.mkdirSync(ctx.fixtures, { recursive: true });
      fs.copyFileSync(path.join(dir, lib.current.file), path.join(ctx.fixtures, lib.current.file));
      fs.writeFileSync(path.join(ctx.fixtures, 'fixture.json'), JSON.stringify(lib.current));
    },
  },
  {
    name: 'pause', group: 'Offline library', title: 'Pause a download, quit, and start again: it stays paused',
    route: 'home', env: { E2K_LIBRARY_TEST: KNOTS },
    async run(t) {
      await openLibrary(t);
      await catalogIn(t);
      await t.js('window.e2k.library.download("test");');
      if (!(await whenPartway(t))) return t.skip('Paused partway', 'the download finished before it could be paused (fast connection)');
      await t.js('await window.e2k.library.pause();');
      const s = await t.lib();
      // On a fast connection the last bytes can arrive between "partway" and the pause.
      if (s.current && !s.download) return t.skip('Paused partway', 'the download finished before the pause reached it (fast connection)');
      t.check('It pauses', s.download && s.download.status === 'paused', s.download && s.download.status);
      await t.shot('paused');
    },
  },
  {
    name: 'pause-restart', group: 'Offline library', title: '…after the restart: still paused, then Resume finishes it',
    route: 'home', reuse: 'pause', env: { E2K_LIBRARY_TEST: KNOTS },
    async run(t) {
      let s = await t.lib();
      if (!s.download) return t.skip('Still paused', 'nothing was paused (see "pause")');
      await t.sleep(6000);                    // an interrupted download would resume after 4 seconds; a paused one mustn't
      s = await t.lib();
      t.check('It stays paused', s.download && s.download.status === 'paused', s.download && s.download.status);
      await openLibrary(t);
      await t.shot('still-paused');
      await t.js('window.e2k.library.download("test");');
      s = await waitInstalled(t);
      t.check('Resume finishes it', s.current && !s.download);
      t.check('No partial file is left', !libFiles(s.dir).some((f) => f.endsWith('.part')));
    },
  },
  {
    // Kiwix's catalog as it was (linking to the .meta4 list) and as it's been since December 2026 (linking to the library
    // itself), and answers that aren't a list at all: from a stand-in for Kiwix, updating the library that's installed.
    name: 'kiwix-links', group: 'Offline library', title: 'A library update from either kind of Kiwix catalog; a bad answer never costs you the library you have',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1', E2K_LIBRARY_CATALOG: 'http://127.0.0.1:18763/catalog' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')) }),
    async run(t) {
      const http = require('http'), crypto = require('crypto');
      const dir = path.join(t.profile, 'Library'), first = libFiles(dir).find((f) => /\.zim$/.test(f));
      const data = fs.readFileSync(path.join(dir, first)), P = 4 * 1024 * 1024, base = 'http://127.0.0.1:18763/zim/';
      const hashes = []; for (let i = 0; i < data.length; i += P) hashes.push(crypto.createHash('sha1').update(data.subarray(i, i + P)).digest('hex'));
      let mode = '', edition = '', asked = [];
      const name = () => `wikipedia_en_ray-charles_maxi_${edition}.zim`;
      const server = http.createServer((q, r) => {
        asked.push(q.url);
        if (q.url.startsWith('/catalog')) return r.end(`<feed><entry><name>wikipedia_en_ray-charles</name><flavour>maxi</flavour><updated>${edition}-01T00:00:00Z</updated><link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="${base}${name()}${mode === 'list' ? '.meta4' : ''}" length="${data.length}" /></entry></feed>`);
        if (q.url.endsWith('.meta4')) {
          if (mode === 'page') return r.end('<html><title>Moved</title></html>');
          if (mode === 'gone') { r.statusCode = 404; return r.end(); }
          return r.end(`<metalink><file><size>${data.length}</size><pieces length="${P}" type="sha-1">${hashes.map((x) => `<hash>${x}</hash>`).join('')}</pieces><url priority="1">${base}${name()}</url></file></metalink>`);
        }
        const m = /bytes=(\d+)-(\d+)/.exec(q.headers.range || '');
        if (!m) return r.end(data);
        r.statusCode = 206; r.end(data.subarray(+m[1], +m[2] + 1));
      });
      await new Promise((ok) => server.listen(18763, '127.0.0.1', ok));
      const update = async (how, ed) => {
        mode = how; edition = ed; asked = [];
        await t.js('await window.e2k.library.cancel(); await window.e2k.library.catalog(); await window.e2k.library.download("test", {});');
        let s = await t.lib();
        for (let i = 0; i < 80 && s.download && s.download.status !== 'error'; i++) { await t.sleep(250); s = await t.lib(); }
        return { file: s.current?.file, open: !!s.open, error: s.download?.error || '', whole: asked.some((u) => /\.zim$/.test(u)), files: libFiles(dir).filter((f) => /\.zim$/.test(f)).join() };
      };
      const ok = (r, f) => r.file === f && r.open && r.files === f && fs.statSync(path.join(dir, f)).size === data.length;
      try {
        for (const [how, ed, why] of [['page', '2027-01', 'a web page instead of the list'], ['gone', '2027-02', 'no list there']]) {
          const r = await update(how, ed);
          t.check(`${why}: it says so, and the library you have stays, open`, ok(r, first) && !!r.error && !r.whole, JSON.stringify(r));
        }
        const now = await update('library', '2027-03');
        t.check('The catalog as it is now (linking to the library): the new edition installs, and replaces the old', ok(now, 'wikipedia_en_ray-charles_maxi_2027-03.zim'), JSON.stringify(now));
        const then = await update('list', '2027-04');
        t.check('…and as it was (linking to the list): too', ok(then, 'wikipedia_en_ray-charles_maxi_2027-04.zim'), JSON.stringify(then));
      } finally { server.closeAllConnections?.(); server.close(); }
    },
  },
  {
    // An empty file taken for the installed library. (0.6.3 left one only with a library under 512 MB, so only in tests: a
    // real one stopped with an error, after reading all of it.)
    name: 'kiwix-empty', group: 'Offline library', title: 'An empty library file: Forget… and download it again',
    route: 'home', env: { E2K_LIBRARY_TEST: '1' }, needs: 'network',
    setup: (ctx) => {
      const dir = path.join(ctx.profile, 'Library'), file = 'wikipedia_en_ray-charles_maxi_2026-10.zim';
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, file), '');
      return { library: { current: { pack: 'test', file, date: '2026-10-31' } } };
    },
    async run(t) {
      const s = await t.lib();
      t.check('It isn\'t passed off as a library', !s.open && !!s.missing, JSON.stringify({ open: s.open, missing: s.missing }));
      await t.js('await window.e2k.library.remove();');
      await t.sleep(500);
      await t.js('await window.e2k.library.catalog(); window.e2k.library.download("test", {});');
      let n = await t.lib();
      for (let i = 0; i < 160 && (!n.current || n.download) && n.download?.status !== 'error'; i++) { await t.sleep(250); n = await t.lib(); }
      t.check('After Forget…, it downloads again and opens', !!n.open && !n.missing && n.current?.size > 1e6, JSON.stringify({ current: n.current, open: !!n.open, download: n.download }));
    },
  },
  {
    name: 'interrupt', group: 'Offline library', title: 'The app closes mid-download (like a crash)…',
    route: 'home', env: { E2K_LIBRARY_TEST: KNOTS },
    async run(t) {
      await openLibrary(t);
      await catalogIn(t);
      await t.js('window.e2k.library.download("test");');
      if (!(await whenPartway(t))) return t.skip('Closed partway', 'the download finished first (fast connection)');
      t.check('The app closed partway through', true);
      t.crash();
    },
  },
  {
    name: 'interrupt-restart', group: 'Offline library', title: '…and picks up where it left off by itself',
    route: 'home', reuse: 'interrupt', env: { E2K_LIBRARY_TEST: KNOTS },
    async run(t) {
      let s = await t.lib();
      if (!s.download) return t.skip('Resumes by itself', 'nothing was interrupted (see "interrupt")');
      const resumed = await t.waitFor('(async () => { const s = await window.e2k.library.state(); return s.download && s.download.status === "downloading" || s.current; })()', 12000);
      t.check('It resumes by itself within a few seconds', resumed);
      s = await waitInstalled(t);
      t.check('It finishes', s.current && !s.download, s.download && s.download.status);
      t.check('No partial file is left', !libFiles(s.dir).some((f) => f.endsWith('.part')));
    },
  },
  {
    name: 'cancel', group: 'Offline library', title: 'Cancel a download',
    route: 'home', env: { E2K_LIBRARY_TEST: KNOTS },
    async run(t) {
      await openLibrary(t);
      await catalogIn(t);
      await t.js('window.e2k.library.download("test");');
      if (!(await whenPartway(t))) return t.skip('Cancelled partway', 'the download finished first (fast connection)');
      // The window redraws on the download's next progress report, a moment later on a slow computer.
      const shown = await t.waitFor(`${label('Pause')} && ${label('Cancel Download')} && document.querySelector('.wz .on')?.textContent.includes('Download')`, 3000);
      // The 14 MB test pack can finish during those waits on a fast connection (it did on the lab's Windows PC).
      const now = await t.lib();
      if (now.current && !now.download) return t.skip('Cancelled partway', 'the download finished first (fast connection)');
      t.check('The walkthrough goes to its Download step, with Pause and Cancel Download', shown);
      await t.shot('downloading');
      await t.js('await window.e2k.library.cancel();');
      await t.sleep(500);
      const s = await t.lib();
      t.check('The download is gone', !s.download);
      t.check('The walkthrough goes back to the folder', /Where should it go/.test(await t.js('return document.querySelector(".wz h2").textContent;')));
      t.check('Its partial file is deleted', !libFiles(s.dir).some((f) => f.endsWith('.part')), libFiles(s.dir).join(', '));
    },
  },
  {
    name: 'low-space', group: 'Offline library', title: 'Not enough space: the walkthrough says why on its Folder step, and what would help',
    route: 'home', env: { E2K_LIBRARY_TEST: '1', E2K_FAKE_FREE: String(3e9) },
    async run(t) {
      await openLibrary(t);
      await catalogIn(t);
      await t.js(`${label('Next ›')}.click();`);
      await t.js(`${label('Next ›')}.click();`);
      const r = await t.js(`return { why: [...document.querySelectorAll('.wz .why')].filter((e) => !e.hidden).map((e) => e.textContent).join(), off: ${label('Download')}.disabled };`);
      t.check('A drive too small for it: it says so, and what to do', /^Too big for this drive, which holds 8\.0 GB\. (Try|Change)/.test(r.why), r.why);
      t.check('Download is grayed', r.off);
      await t.js(`${label('‹ Back')}.click(); document.querySelector('.wz .im input').click(); ${label('Next ›')}.click();`);
      const less = await t.js(`return [...document.querySelectorAll('.wz .why')].filter((e) => !e.hidden).map((e) => e.textContent).join();`);
      t.check('Without images: how much it needs, and how much is free', /^Needs 3\.\d GB free; 3\.0 GB is free here\./.test(less), less);
      await t.shot('low-space');
    },
  },
  {
    name: 'unwritable', group: 'Offline library', title: 'A folder files can\'t be saved in is refused',
    route: 'home',
    env: { E2K_LIBRARY_TEST: '1', E2K_TEST_CHOOSE_DIR: process.platform === 'win32' ? 'C:\\' : '/' },
    async run(t) {
      await openLibrary(t);
      const r = await t.js('return await window.e2k.library.chooseDir();');
      t.check('It says files can\'t be saved there', /can’t save files/.test(r.error || ''), r.error || 'no error');
    },
  },

  // ---------- offline library: the windows, and other languages (0.7) ----------
  {
    name: 'setup-walk', group: 'Offline library', title: 'The walkthrough in German: each step, closing it mid-download, coming back, pausing, and Go Offline Now',
    route: 'home', env: { E2K_LIBRARY_CATALOG: 'http://127.0.0.1:18771/catalog' },
    async run(t) {
      const kiwix = await standIn(18771, germanCatalog(t.profile), 1.5e6);
      const h2 = () => t.js('return document.querySelector(".wz h2")?.textContent || "";');
      const press = async (q) => { await t.js(`${label(q)}.click();`); await t.sleep(300); };
      try {
        await t.js('localStorage.setItem("e2k.wikiLang", "\\"de\\""); E2K.applyPrefs();');
        await openLibrary(t);
        t.check('It opens on the language chosen for Wikipedia', await t.js('return document.querySelector("#wz-lang").value;') === 'de' && await h2() === 'Take Wikipedia offline');
        t.check('Kiwix is asked only for that language', kiwix.asked.length === 2 && kiwix.asked.every((n) => n.startsWith('wikipedia_de_')), kiwix.asked.join());
        const mid = await t.js('const r = document.querySelector(".wz").getBoundingClientRect(); return [r.left + r.width / 2 - innerWidth / 2, r.top + r.height / 2 - innerHeight / 2].map(Math.round);');
        t.check('It\'s in the middle of the window', mid.every((n) => Math.abs(n) <= 1), mid.join());
        await t.shot('1-language');
        await press('Next ›');
        const two = await t.js('return document.querySelector(".wz .pg").innerText.replace(/\\s+/g, " ");');
        t.check('Step 2: Essentials and Everything, with sizes and German Wikipedia\'s count', /3\.2 million/.test(two) && /50 GB/.test(two) && /1\.3 GB without them/.test(two), two);
        await t.shot('2-articles');
        await t.js('document.querySelector(".wz .im input").click();');
        t.check('Without images: Everything is 20 GB', /20 GB/.test(await t.js('return document.querySelectorAll(".wz .o")[1].innerText;')));
        await t.js('document.querySelector(".wz .im input").click();');
        await press('Next ›');
        t.check('Step 3: the folder and what will be downloaded', /German Essentials, with images/.test(await t.js('return document.querySelector(".wz .sum").innerText;')));
        await t.shot('3-folder');
        await press('‹ Back'); await press('‹ Back'); await press('Next ›'); await press('Next ›');
        t.check('Back and Next keep the choices', /German Essentials, with images/.test(await t.js('return document.querySelector(".wz .sum").innerText;')));
        await press('Download');
        t.check('Step 4: it downloads', await t.waitFor('/^Downloading German Essentials$/.test(document.querySelector(".wz h2").textContent)', 5000), await h2());
        await whenPartway(t);
        await t.sleep(900);
        await t.shot('4-download');
        await press('Close');
        t.check('Close leaves it downloading', !(await t.js('return E2KLibrary.isOpen();')) && (await t.lib()).download?.status === 'downloading');
        await openLibrary(t);
        t.check('Opening it again comes back to the download', /^Downloading German/.test(await h2()), await h2());
        await press('Pause');
        t.check('Pause, then Resume', !!(await t.waitFor(`${label('Resume')}`, 3000)) && (await t.lib()).download?.status === 'paused');
        await press('Cancel Download');
        t.check('Cancel Download asks first', !!(await t.js(`return !!${label('Keep downloading')};`)));
        await press('Keep downloading');
        await press('Resume');
        t.check('The last page says it\'s ready', await t.waitFor('document.querySelector(".wz h2").textContent === "Your library is ready"', 30000), await h2());
        const s = await t.lib();
        t.check('German Essentials is installed, and known to be German', s.current?.pack === 'de:top_maxi' && s.current.label === 'German Essentials' && s.open?.lang === 'de', JSON.stringify(s.current));
        await t.shot('5-ready');
        await press('Go Offline Now');
        t.check('Go Offline Now does', await t.waitFor('window.e2k.net.offline() && !document.querySelector(".wz")', 5000));
        await t.sleep(1500);
        t.check('…and nothing asks about it again', !(await t.js('return !!document.querySelector(".overlay");')));
      } finally { kiwix.close(); }
    },
  },
  {
    name: 'setup-closed', group: 'Offline library', title: 'A first library that finishes with the walkthrough closed: a word in the status bar; Offline picked first: it asks',
    route: 'home', env: { E2K_LIBRARY_CATALOG: 'http://127.0.0.1:18772/catalog' },
    async run(t) {
      const kiwix = await standIn(18772, germanCatalog(t.profile, 2), 3e6);
      try {
        await t.js('await window.e2k.library.catalog("de"); await window.e2k.library.download("de:top_maxi", {});');
        await waitInstalled(t);
        t.check('The status bar says it\'s ready', await t.waitFor('/German Essentials is ready to read offline/.test(document.querySelector(".statusbar").textContent)', 4000), await t.js('return document.querySelector(".statusbar").textContent;'));
        t.check('…and no window opens', !(await t.js('return !!document.querySelector(".overlay");')));
        await t.js('await window.e2k.library.remove(); localStorage.setItem("e2k.offlineWhenReady", "true"); await window.e2k.library.download("de:top_maxi", {});');
        await waitInstalled(t);
        t.check('After picking Offline, it asks whether to switch', await t.waitFor(`${label('Switch to Offline')}`, 4000));
      } finally { kiwix.close(); }
    },
  },
  {
    name: 'setup-problems', group: 'Offline library', title: 'The walkthrough when Kiwix can\'t be reached (Try again), and when a download stops',
    route: 'home', env: { E2K_LIBRARY_CATALOG: 'http://127.0.0.1:18773/catalog' },
    async run(t) {
      const press = async (q) => { await t.js(`${label(q)}.click();`); await t.sleep(400); };
      const why = () => t.js('return [...document.querySelectorAll(".wz .why")].filter((e) => !e.hidden).map((e) => e.textContent).join(" ");');
      await openLibrary(t);
      await t.sleep(2500);
      await press('Next ›');
      t.check('No catalog: it says so on the step with the sizes, and Next is grayed', /couldn’t be reached/.test(await why()) && await t.js(`return ${label('Next ›')}.disabled;`), await why());
      await t.shot('no-catalog');
      const libs = germanCatalog(t.profile, 2);
      libs.push({ name: 'wikipedia_en_top', flavour: 'mini', size: 1 });
      const kiwix = await standIn(18773, libs, 1e6);
      try {
        await press('Try again');
        t.check('Try again gets it', await t.waitFor(`!${label('Next ›')}.disabled`, 5000) && !(await why()), await why());
        await press('Next ›');
        await press('Download');   // English Essentials: in the stand-in's catalog, with nothing behind it
        t.check('A download that stops says why, with Try again', await t.waitFor('/stopped/.test(document.querySelector(".wz h2").textContent)', 8000) && !!(await why()) && !!(await t.js(`return !!${label('Try again')};`)), await why());
        await t.shot('stopped');
        await press('Cancel Download'); await press('Cancel download');
        t.check('Cancelled, it goes back to the folder', /Where should it go/.test(await t.js('return document.querySelector(".wz h2").textContent;')));
        await press('Cancel');
        t.check('Cancel closes the walkthrough', !(await t.js('return E2KLibrary.isOpen();')));
      } finally { kiwix.close(); }
    },
  },
  {
    name: 'library-switch', group: 'Offline library', title: 'The Offline Library window: choosing a language, what switching means, progress in place, and the new library read in German',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_CATALOG: 'http://127.0.0.1:18774/catalog' },
    setup: (ctx) => {
      // The test library as if it were English Essentials.
      const l = ctx.fixtureIn(path.join(ctx.profile, 'Library')); l.current = { ...l.current, pack: 'top_maxi' };
      return { library: l };
    },
    async run(t) {
      const kiwix = await standIn(18774, germanCatalog(t.profile), 1.5e6), dir = path.join(t.profile, 'Library'), old = (await t.lib()).current.file;
      const press = async (q) => { await t.js(`${label(q)}.click();`); await t.sleep(300); };
      const text = () => t.js('return document.querySelector(".offline").innerText.replace(/\\s+/g, " ");');
      try {
        await openLibrary(t);
        t.check('It opens on the library installed', /English Essentials is installed/.test(await text()) && /Installed/.test(await t.js('return document.querySelector(".lact .go").textContent;')) && await t.js('return document.querySelector(".lact .go").disabled;') || !!(await t.js(`return !!${label('Update')};`)), await text());
        const r = await t.js('const r = document.querySelector(".offline").getBoundingClientRect(); return [r.left + r.width / 2 - innerWidth / 2, r.top + r.height / 2 - innerHeight / 2].map(Math.round);');
        t.check('In the middle of the window', Math.abs(r[0]) <= 1 && Math.abs(r[1]) <= 12, r.join());
        await t.shot('window');
        await t.js('const s = document.querySelector("#ol-lang"); s.value = "de"; s.dispatchEvent(new Event("change"));');
        await catalogIn(t, 'de:top_maxi');
        await t.sleep(300);
        t.check('German: its own sizes and count', /all 3\.2 million articles/.test(await text()) && /50 GB/.test(await text()) && /without them: 1\.3 GB/.test(await text()), await text());
        await press('▸More options');
        t.check('More options has the library-first choices and Open library file…', /Use the offline library first/.test(await text()) && !!(await t.js(`return !!${label('Open library file…')};`)));
        await t.shot('german-more-options');
        await press('Switch to this…');
        const q = await t.js('return document.querySelector(".dialog:not(.offline) .db").innerText;');
        t.check('It says what switching means', /English Essentials .* will be removed once German Essentials finishes/.test(q) && /reads and searches in German/.test(q) && /English articles still work online/.test(q), q);
        await t.shot('switch');
        await press('Switch to German Essentials');
        await whenPartway(t);
        await t.sleep(600);
        t.check('The choices give way to the download; focus is on Pause', await t.js(`return !document.querySelector('.pick').getClientRects().length && document.activeElement === ${label('Pause')};`), await t.js('return document.activeElement.textContent;'));
        t.check('Change… and Remove… are grayed, and it says why', await t.js(`return ${label('Change…')}.disabled && ${label('Remove…')}.disabled && /cancel the download or let it finish/.test(document.querySelector('.offline').innerText);`));
        await t.shot('downloading');
        // Only the progress changes while it goes on.
        await t.js(`window.__o = []; new MutationObserver((rs) => { for (const r of rs) { const el = r.target.nodeType === 1 ? r.target : r.target.parentElement; if (!el.closest('.bar, .prog')) window.__o.push((el.className || el.tagName) + ' ' + r.type + ' ' + (r.attributeName || '')); } }).observe(document.querySelector('.offline'), { subtree: true, childList: true, attributes: true, characterData: true });`);
        await t.sleep(1500);
        const other = (await t.lib()).download ? await t.js('return window.__o;') : [];
        t.check('Nothing but the progress changes', !other.length, [...new Set(other)].join(', '));
        t.check('It finishes', await t.waitFor('/German Essentials is installed/.test(document.querySelector(".offline")?.innerText || "")', 40000), await text());
        t.check('The English library\'s file is gone, and only the German one is there', libFiles(dir).filter((f) => /zim/.test(f)).join() === 'wikipedia_de_top_maxi_2026-12.zim' && old !== 'x', libFiles(dir).join());
        await press('Remove…'); await press('Remove');
        await t.sleep(500);
        t.check('Remove… closes the window, and the library is gone', !(await t.js('return E2KLibrary.isOpen();')) && !(await t.lib()).current && !libFiles(dir).some((f) => /\.zim$/.test(f)));
      } finally { kiwix.close(); }
    },
  },
  {
    name: 'setup-guide', group: 'Offline library', title: 'Guide me step by step…: the walkthrough for someone who has a library already',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_CATALOG: 'http://127.0.0.1:18775/catalog' },
    setup: (ctx) => { const l = ctx.fixtureIn(path.join(ctx.profile, 'Library')); l.current = { ...l.current, pack: 'top_maxi', file: l.current.file }; return { library: l }; },
    async run(t) {
      const libs = germanCatalog(t.profile);
      const kiwix = await standIn(18775, libs, 1.5e6);
      const press = async (q) => { await t.js(`${label(q)}.click();`); await t.sleep(300); };
      const page = () => t.js('return document.querySelector(".wz .pg")?.innerText.replace(/\\s+/g, " ") || "";');
      try {
        await openLibrary(t);
        await press('Guide me step by step…');
        t.check('It takes the window\'s place, and says what happens to the library there', await t.js('return !document.querySelector(".offline");') && /You have English Essentials\. A new library replaces it/.test(await page()), await page());
        await t.shot('1-guide');
        await t.js('const s = document.querySelector("#wz-lang"); s.value = "de"; s.dispatchEvent(new Event("change"));');
        await catalogIn(t, 'de:top_maxi');
        await press('Next ›'); await press('Next ›');
        t.check('The Folder step names both libraries; the folder stays', /German Essentials, with images/.test(await page()) && /Replaces English Essentials/.test(await page()) && !(await t.js(`return !!${label('Change…')};`)), await page());
        await t.shot('3-guide');
        await press('Download');
        t.check('It asks before replacing it', /will be removed once/.test(await t.js('return document.querySelector(".dialog:not(.wz) .db")?.innerText || "";')));
        await press('Cancel');
        t.check('Cancel there: nothing happens, still on the step', !(await t.lib()).download && /Where should it go/.test(await page()));
        await press('Download'); await press('Switch to German Essentials');
        await whenPartway(t); await t.sleep(500);
        t.check('While it downloads: the old library stays available', /English Essentials stays available until this finishes/.test(await page()), await page());
        await t.shot('4-guide');
        t.check('Ready, with the new library', await t.waitFor('/library is ready/.test(document.querySelector(".wz h2").textContent)', 40000) && /German Essentials is on this computer/.test(await page()), await page());
        await press('Finish');
        t.check('One library is left', libFiles(path.join(t.profile, 'Library')).filter((f) => /\.zim$/.test(f)).join() === 'wikipedia_de_top_maxi_2026-12.zim');
      } finally { kiwix.close(); }
    },
  },
  {
    name: 'library-german', group: 'Offline library', title: 'Offline with a German library: search, articles, random, Home, and what it says about articles in other languages',
    route: 'home', setup: (ctx) => ({ library: germanIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      const h1 = () => t.js('return [...document.querySelectorAll(".page h1")].at(-1)?.textContent || "";');
      t.check('Offline mode stays on', await t.js('return window.e2k.net.offline();'));
      t.check('Home\'s discovery comes from it', await t.waitFor('/Mond|Loch|Österreich|Berlin|Katze/.test(document.querySelector(".home .disc")?.innerText || "")', 15000), await t.js('return document.querySelector(".home .disc")?.innerText || "";'));
      await t.shot('home');
      await t.js('document.querySelector(".home .disc .more").click();');
      t.check('…and opens', await t.waitFor('document.querySelector(".content.article .text")?.lang === "de"', 10000), await t.js('return E2K.route ? location.hash : "";'));
      // (Wikipedia's language is English here: the library's own language is used all the same.)
      for (const [q, want] of [['schwarzes loch', 'Schwarzes Loch'], ['österreich', 'Österreich'], ['erdmond', 'Mond']]) {
        const r = await t.js(`return (await Wiki.searchTitles(${JSON.stringify(q)})).pages.map((p) => p.ref);`);
        t.check(`Search: "${q}" finds ${want}`, r[0] === `de:${want}`, r.join());
      }
      await t.js('E2K.go("search/schwarzes");');
      t.check('The results page', await t.waitFor('/Schwarzes Loch/.test(document.querySelector(".results .res")?.innerText || "")', 8000));
      await t.js('document.querySelector(".results .res").click();');
      t.check('A result opens, marked Deutsch', await t.waitFor('document.querySelector(".band.article .lgtag")?.textContent === "Deutsch" && document.querySelector(".content.article .text p")', 10000), await h1());
      const pic = await t.waitFor('[...document.querySelectorAll(".content.article img, .media img")].some((i) => /^e2k-zim:/.test(i.src) && i.naturalWidth)', 6000);
      t.check('…with its picture, from the library', pic);
      await t.shot('article');
      const ran = await t.js('return (await Wiki.random()).ref;');
      t.check('Random is one of its articles', /^de:/.test(ran), ran);
      await t.js('E2K.openArticle("Berlin");');
      t.check('The English "Berlin" isn\'t mistaken for the German one', await t.waitFor('/isn’t in the offline library/.test(document.querySelector(".errbox")?.innerText || "")', 8000));
      t.check('…and it says why', /This article is in English, and the library is in German/.test(await t.js('return document.querySelector(".errbox").innerText;')), await t.js('return document.querySelector(".errbox").innerText;'));
      await t.shot('not-in-library');
      await t.js('E2K.command("language");');
      const note = await t.js('return document.querySelector("#lg-note")?.textContent || "";');
      t.check('The language menu says Offline mode is in German', /offline library, in German/.test(note), note);
    },
  },
  {
    // Manual (about 1.1 GB from Kiwix; deleted afterward): npm run test:app -- --only library-real
    name: 'library-real', group: 'Offline library', title: 'A real library in another language: Portuguese Essentials, text only, downloaded with the walkthrough and read offline', manual: true,
    route: 'home', env: { E2K_TEST_TIMEOUT: '3600000' },
    setup: () => { const dir = path.join(os.tmpdir(), 'e2k-library-real'); fs.mkdirSync(dir, { recursive: true }); return { library: { dir } }; },
    after: () => fs.rmSync(path.join(os.tmpdir(), 'e2k-library-real'), { recursive: true, force: true }),
    async run(t) {
      const press = async (q) => { await t.js(`${label(q)}.click();`); await t.sleep(400); };
      await t.js('localStorage.setItem("e2k.wikiLang", "\\"pt\\""); E2K.applyPrefs();');
      await openLibrary(t);
      await catalogIn(t, 'pt:top_nopic');
      await press('Next ›');
      await t.js('document.querySelector(".wz .im input").click();');
      await press('Next ›'); await t.shot('folder');
      await press('Download');
      const began = Date.now();
      await whenPartway(t); await t.sleep(5000); await t.shot('downloading');
      const s = await waitInstalled(t, 3500000);
      if (!t.check('It downloads and opens', s.current?.pack === 'pt:top_nopic' && s.open?.lang === 'pt', JSON.stringify(s.download || s.current))) return;
      t.check('How long it took, and its articles', s.open.articles > 1000, `${Math.round((Date.now() - began) / 1000)} s; ${s.open.articles} articles; ${s.current.size} bytes`);
      await press('Go Offline Now');
      t.check('Home has a discovery from it', await t.waitFor('(document.querySelector(".home .disc p")?.textContent || "").length > 60', 30000), await t.js('return document.querySelector(".home .disc")?.innerText || "";'));
      await t.shot('home');
      for (const q of ['buraco negro', 'são paulo', 'água', 'lua', 'segunda guerra mundial']) {
        const r = await t.js(`return (await Wiki.searchTitles(${JSON.stringify(q)})).pages.map((p) => p.ref);`);
        t.check(`Search: ${q}`, r.length && r[0].toLowerCase() === 'pt:' + q, r.join(' | '));
      }
      for (const a of ['Lua', 'São Paulo (cidade)', 'Albert Einstein', 'Brasil']) {
        await t.js(`E2K.openArticle(${JSON.stringify('pt:' + a)});`);
        const ok = await t.waitFor('document.querySelectorAll(".content.article .text p").length > 5 && document.querySelector(".content.article .text").lang === "pt"', 15000);
        await t.sleep(1200);
        const m = await t.js('const x = document.querySelector(".content.article .text"); return { h1: [...document.querySelectorAll(".page h1")].at(-1)?.textContent, p: x?.querySelectorAll("p").length, h2: [...(x?.querySelectorAll("h2") || [])].map((e) => e.textContent.trim()).slice(-3), links: x?.querySelectorAll("a[data-title]").length, facts: document.querySelectorAll(".facts .r").length, blank: [...(x?.querySelectorAll("img") || [])].filter((i) => /^data:image.svg/.test(i.src)).length };');
        t.check(`Article: ${a}`, ok && m.links > 10 && !m.blank, JSON.stringify(m));
        await t.shot(a.replace(/\W/g, '-'));
      }
      const link = await t.js('const a = document.querySelector(".content.article .text a[data-title]"); a.click(); return a.dataset.title;');
      t.check('A link in an article is to a Portuguese article', /^pt:/.test(link), link);
      await t.js('E2K.go("explore");');
      t.check('Browse fills with its articles', await t.waitFor('document.querySelectorAll(".page .card").length >= 6', 20000));
      await t.sleep(1500); await t.shot('browse');
    },
  },
  {
    name: 'library-file-language', group: 'Offline library', title: 'A German file of the user\'s own is recognized; one in another language is refused, with the languages it can be',
    route: 'home',
    async run(t) {
      const mine = path.join(t.profile, 'Mine'), l = germanIn(mine), odd = path.join(mine, 'wikipedia_nl_top_maxi_2026-12.zim');
      makeZim(odd, { ...GERMAN, lang: 'nld', name: 'wikipedia_nl_top' });
      await openLibrary(t);
      process.env.E2K_TEST_OPEN_FILE = odd;
      await t.js(`${label('Use my file…')}.click();`);
      t.check('A Dutch library is refused', await t.waitFor('/It reads Wikipedia in English, Spanish, French, German, Italian, and Portuguese/.test(document.querySelector(".wz .why")?.textContent || "")', 4000), await t.js('return document.querySelector(".wz .why")?.textContent || "";'));
      await t.shot('refused');
      process.env.E2K_TEST_OPEN_FILE = path.join(mine, l.current.file);
      await t.js(`${label('Use my file…')}.click();`);
      t.check('A German one is used', await t.waitFor('/library is ready/.test(document.querySelector(".wz h2").textContent)', 6000));
      const s = await t.lib();
      t.check('…as German Essentials, the user\'s own', s.current?.label === 'German Essentials' && s.current.own && s.open.lang === 'de', JSON.stringify(s.current));
    },
  },
  {
    name: 'library-looks', group: 'Offline library', title: 'Both windows in all seven themes: nothing cut off, even buttons, readable (axe), and at the smallest window size',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_CATALOG: 'http://127.0.0.1:18776/catalog' },
    setup: (ctx) => { const l = ctx.fixtureIn(path.join(ctx.profile, 'Library')); l.current = { ...l.current, pack: 'top_maxi' }; return { library: l }; },
    async run(t) {
      const kiwix = await standIn(18776, germanCatalog(t.profile, 1));
      const measure = () => t.js(`const b = document.querySelector('.offline, .wz'), r = b.getBoundingClientRect(), pg = b.querySelector('.ob, .pg');
        const f = b.querySelector('.main .df')?.getBoundingClientRect(), g = [...b.querySelectorAll('.main .df .go')].map((x) => x.getBoundingClientRect());
        return { out: r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth, over: pg.scrollHeight - pg.clientHeight, wide: pg.scrollWidth - pg.clientWidth,
          row: f ? [g[0].top - f.top - 1, f.bottom - g[0].bottom, ...g.slice(1).map((x, i) => x.left - g[i].right)].map(Math.round) : null };`);
      const themes = await t.js('return E2KThemes.list.map((x) => x.id || x[0] || x);'), bad = [], axe = [];
      const look = async (name, i) => {
        await t.sleep(250);
        const m = await measure();
        if (m.out || m.over > 0 || m.wide > 0 || (m.row && (Math.abs(m.row[0] - m.row[1]) > 1 || m.row.slice(2).some((x) => x !== 8)))) bad.push(`${name}: ${JSON.stringify(m)}`);
        axe.push(...(await t.axe()).map((x) => `${name}: ${x}`));
        await t.shot(name);
      };
      try {
        t.check('There are seven themes', themes.length === 7, themes.join());
        for (const [i, th] of themes.entries()) {
          await t.js(`localStorage.setItem('e2k.theme', JSON.stringify(${JSON.stringify(th)})); E2K.applyPrefs();`);
          await openLibrary(t);
          await look(`${th}-window`);
          await t.js(`${label('Guide me step by step…')}.click();`);
          for (let n = 0; n < i % 3; n++) { await t.sleep(400); if (n === 1) await t.js('document.querySelector(".wz input[value=all]").click();'); await t.js(`${label('Next ›')}.click();`); }
          await look(`${th}-guide`);
          await t.js(`${label('Cancel')}.click();`);
        }
        t.win.setContentSize(980, 640);
        await openLibrary(t);
        await t.js(`${label('▸More options')}.click();`);
        await t.sleep(300);
        const m = await measure();
        t.check('At the smallest window size, with More options open, it stays inside the window', !m.out && m.wide <= 0, JSON.stringify(m));
        await t.shot('smallest');
      } finally { kiwix.close(); }
      t.check('Nothing is cut off, and the walkthrough\'s buttons are even, in every theme', !bad.length, bad.join(' / '));
      t.check('No serious accessibility problems in any theme', !axe.length, [...new Set(axe)].slice(0, 6).join(' / '));
    },
  },

  // ---------- offline library: moving ----------
  {
    name: 'move', group: 'Offline library', title: 'Move the library to another folder on the same drive',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')) }),
    async run(t) {
      const to = path.join(t.profile, 'Moved here');
      fs.mkdirSync(to, { recursive: true });
      process.env.E2K_TEST_CHOOSE_DIR = to;  // read by library.js in this process
      const before = await t.lib();
      const r = await t.js('return await window.e2k.library.chooseDir();');
      t.check('No error', !r.error, r.error || '');
      t.check('The folder is the new one', path.resolve(r.dir) === path.resolve(to), r.dir);
      t.check('The file moved', fs.existsSync(path.join(to, before.current.file)) && !fs.existsSync(path.join(before.dir, before.current.file)));
      t.check('The library still opens', !!r.open && !!(await t.js('return await window.e2k.library.find("Ray Charles");')));
    },
  },
  {
    name: 'move-copy', group: 'Offline library', title: 'Move to another drive (copied in the background)',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1', E2K_TEST_COPY_MOVE: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')) }),
    async run(t) {
      const to = path.join(t.profile, 'Other drive');
      fs.mkdirSync(to, { recursive: true });
      process.env.E2K_TEST_CHOOSE_DIR = to;
      const before = await t.lib();
      await openLibrary(t);
      await t.js('window.e2k.library.chooseDir();');
      const ok = await t.waitFor('(async () => { const s = await window.e2k.library.state(); return !s.move && s.dir.endsWith("Other drive"); })()', 30000);
      const s = await t.lib();
      t.check('The move finishes', ok, s.dir);
      t.check('The library is in the new folder, and the old copy is gone', fs.existsSync(path.join(to, before.current.file)) && !fs.existsSync(path.join(before.dir, before.current.file)));
      t.check('No temporary copy is left', !libFiles(to).some((f) => f.endsWith('.moving')));
      t.check('The library still opens', !!s.open);
      await t.shot('moved');
    },
  },
  {
    name: 'move-fail', group: 'Offline library', title: 'A move that fails leaves the library where it was',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1', E2K_TEST_COPY_MOVE: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')) }),
    async run(t) {
      const to = path.join(t.profile, 'Blocked');
      const before = await t.lib();
      fs.mkdirSync(path.join(to, before.current.file + '.moving'), { recursive: true });   // a folder in the way of the copy
      process.env.E2K_TEST_CHOOSE_DIR = to;
      await openLibrary(t);
      await t.js('window.e2k.library.chooseDir();');
      const shown = await t.waitFor('/couldn’t be moved/.test(document.querySelector(".offline .oerr")?.textContent || "")', 15000);
      const s = await t.lib();
      t.check('It says the library couldn\'t be moved', shown);
      t.check('The library stays where it was, and still opens', path.resolve(s.dir) === path.resolve(before.dir) && !!s.open);
      await t.shot('move-failed');
    },
  },

  // ---------- offline library: missing ----------
  {
    name: 'missing-at-launch', group: 'Offline library', title: 'Start with the library\'s drive missing, then Forget it',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: { ...ctx.fixtureIn(null), dir: path.join(ctx.profile, 'Unplugged drive') }, settings: { offlineMode: true } }),
    async run(t) {
      t.check('The light says the library can\'t be found', await t.waitFor('/Library not found/.test(document.getElementById("net").textContent)', 8000), await t.net());
      t.check('Offline mode stays on', await t.js('return window.e2k.net.offline();'));
      t.check('Home says the library can\'t be found', await t.waitFor('/can’t be found/.test(document.querySelector(".home")?.innerText || "")', 10000));
      await t.shot('home-missing');
      await openLibrary(t);
      const text = await t.js('return document.querySelector(".offline").innerText;');
      t.check('The window says it can\'t be found, with Forget…', /can’t be found/.test(text) && /Forget…/.test(text));
      await t.shot('window-missing');
      await t.js(`${label('Forget…')}.click();`);
      await t.sleep(400);
      await t.js(`${label('Forget')}.click();`);
      await t.sleep(800);
      const s = await t.lib();
      t.check('Forget leaves no library', !s.current && !s.missing);
      t.check('…and the walkthrough opens, to download another', await t.waitFor('document.querySelector(".wz")', 4000));
      t.check('…and the app goes back online', !(await t.js('return window.e2k.net.offline();')), await t.net());
    },
  },
  {
    name: 'unplug', group: 'Offline library', title: 'The library\'s drive is unplugged and plugged back in',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'USB stick')), settings: { offlineMode: true } }),
    async run(t) {
      const s = await t.lib();
      const file = path.join(s.dir, s.current.file);
      await t.sleep(1500);
      fs.renameSync(file, file + '.away');
      t.check('Unplugged: the light shows it within a few seconds', await t.waitFor('/Library not found/.test(document.getElementById("net").textContent)', 8000), await t.net());
      await t.shot('unplugged');
      fs.renameSync(file + '.away', file);
      t.check('Plugged back in: it opens again by itself', await t.waitFor('(async () => { const s = await window.e2k.library.state(); return !!s.open && !s.missing; })()', 10000));
      t.check('The light is back to Offline', await t.waitFor('document.getElementById("net").textContent.trim() === "Offline"', 4000), await t.net());
    },
  },
  {
    name: 'found-elsewhere', group: 'Offline library', title: 'A missing library found in another folder with Change…',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => {
      ctx.fixtureIn(path.join(ctx.profile, 'Moved by hand'));
      return { library: { ...ctx.fixtureIn(null), dir: path.join(ctx.profile, 'Where it was') } };
    },
    async run(t) {
      process.env.E2K_TEST_CHOOSE_DIR = path.join(t.profile, 'Moved by hand');
      t.check('It starts out missing', !!(await t.lib()).missing);
      const r = await t.js('return await window.e2k.library.chooseDir();');
      t.check('Change… finds it there', !r.missing && !!r.open && r.dir.endsWith('Moved by hand'), r.error || r.dir);
    },
  },

  {
    name: 'offline-use-my-file', group: 'Offline library', title: 'Offline mode with no library offers “Use my file…” beside “Download one…”; choosing a .zim uses it and goes offline',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'My Kiwix files')); return {}; },
    async run(t) {
      const mine = path.join(t.profile, 'My Kiwix files');
      process.env.E2K_TEST_OPEN_FILE = path.join(mine, libFiles(mine).find((f) => f.endsWith('.zim')));   // read by library.js
      await t.waitFor('window.E2K && document.querySelector(".home")', 15000);
      await t.js('E2K.command("offline");');
      t.check('Offline mode without a library asks, with “Use my file…” and “Download one…”', await t.waitFor('[...document.querySelectorAll(".overlay .go")].some((b) => b.textContent === "Use my file…") && [...document.querySelectorAll(".overlay .go")].some((b) => b.textContent === "Download one…")', 4000));
      await t.sleep(600);   // the dialog fades in
      await t.shot('offline-ask');
      await t.js('[...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "Use my file…").click();');
      t.check('It opens the Offline Library and uses the chosen file where it is', await t.waitFor('(async () => { const s = await window.e2k.library.state(); return !!(s.open && s.current && s.current.own); })()', 10000));
      t.check('…and Offline mode comes on', await t.waitFor('window.e2k.net.offline()', 8000));
    },
  },

  {
    name: 'open-file', group: 'Offline library', title: 'Open library file…: use your own file where it is, then Stop using it',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'My Kiwix files')); return {}; },
    async run(t) {
      const mine = path.join(t.profile, 'My Kiwix files'), before = await t.lib();
      const file = libFiles(mine).find((f) => f.endsWith('.zim'));
      process.env.E2K_TEST_OPEN_FILE = path.join(mine, file);  // read by library.js in this process
      await openLibrary(t);
      t.check('No library yet: the walkthrough, with Use my file…', !!(await t.js(`return !!${label('Use my file…')};`)));
      await t.js(`${label('Use my file…')}.click();`);
      t.check('It\'s installed', await t.waitFor('(async () => !!(await window.e2k.library.state()).open)()', 8000));
      const s = await t.lib();
      t.check('It\'s marked as your own file', !!(s.current && s.current.own));
      t.check('It\'s used where it is (the folder is yours; nothing copied)', path.resolve(s.dir) === path.resolve(mine) && !libFiles(before.dir).some((f) => f.endsWith('.zim')), s.dir);
      t.check('Its article is found', !!(await t.js('return await window.e2k.library.find("Ray Charles");')));
      t.check('The walkthrough says it\'s ready', await t.waitFor('/library is ready/.test(document.querySelector(".wz h2")?.textContent || "")', 4000));
      await t.js(`${label('Finish')}.click();`);
      await openLibrary(t);
      const text = await t.js('return document.querySelector(".offline").innerText;');
      t.check('The window says it\'s your own file, with Stop using…', /your own file/.test(text) && /Stop using…/.test(text) && !/Remove…/.test(text));
      t.check('The folder is labeled Library folder', /Library folder/.test(text));
      await t.shot('your-file');
      await t.js(`${label('Stop using…')}.click();`);
      await t.sleep(400);
      await t.js(`${label('Stop using')}.click();`);
      await t.sleep(800);
      const after = await t.lib();
      t.check('The window closes', !(await t.js('return E2KLibrary.isOpen();')));
      t.check('Stop using leaves no library', !after.current && !after.open);
      t.check('…and your file is still there', fs.existsSync(path.join(mine, file)));
      t.check('…and downloads go back to the app\'s folder', path.resolve(after.dir) === path.resolve(before.dir), after.dir);
    },
  },
  {
    name: 'open-file-replace', group: 'Offline library', title: 'Open your own file instead of a library the app downloaded (asks first)',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'My Kiwix files')); return { library: ctx.fixtureIn(path.join(ctx.profile, 'Library')) }; },
    async run(t) {
      const mine = path.join(t.profile, 'My Kiwix files'), before = await t.lib();
      const old = path.join(before.dir, before.current.file);
      process.env.E2K_TEST_OPEN_FILE = path.join(mine, before.current.file);
      await openLibrary(t);
      await t.js(`${label('▸More options')}.click();`);
      await t.sleep(300);
      await t.js(`${label('Open library file…')}.click();`);
      t.check('It asks first', await t.waitFor(`!!${label('Use my file')}`, 4000), await t.js('return document.querySelector(".dialog:not(.offline) h2")?.textContent || "";'));
      await t.sleep(400);
      await t.shot('asks');
      await t.js(`${label('Use my file')}.click();`);
      t.check('Your file is used', await t.waitFor('(async () => { const s = await window.e2k.library.state(); return !!(s.current && s.current.own && s.open); })()', 8000));
      t.check('The downloaded copy is deleted', !fs.existsSync(old));
      t.check('Your file is still there', fs.existsSync(path.join(mine, before.current.file)));
    },
  },
  {
    name: 'open-file-bad', group: 'Offline library', title: 'A file that isn\'t a library is refused',
    route: 'home', env: { E2K_LIBRARY_TEST: '1' },
    async run(t) {
      const bad = path.join(t.profile, 'notes.zim');
      fs.writeFileSync(bad, 'Not a library.');
      process.env.E2K_TEST_OPEN_FILE = bad;
      await openLibrary(t);
      await t.js(`${label('Use my file…')}.click();`);
      t.check('It says why', await t.waitFor('/can’t be opened as a library/.test(document.querySelector(".wz .why")?.textContent || "")', 4000));
      t.check('Nothing changes', !(await t.lib()).current);
      await t.shot('refused');
    },
  },
  {
    name: 'other-library', group: 'Offline library', title: 'A Wikipedia library that isn\'t one of the app\'s own choices is named from its file',
    // Without E2K_LIBRARY_TEST the Ray Charles library isn't one of the packs.
    route: 'home', needs: 'fixture',
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'My Kiwix files')); return {}; },
    async run(t) {
      const mine = path.join(t.profile, 'My Kiwix files');
      process.env.E2K_TEST_OPEN_FILE = path.join(mine, libFiles(mine).find((f) => f.endsWith('.zim')));
      await openLibrary(t);
      await t.js(`${label('Use my file…')}.click();`);
      t.check('It\'s installed', await t.waitFor('(async () => !!(await window.e2k.library.state()).open)()', 8000));
      const s = await t.lib();
      t.check('It\'s named from the file', s.current && s.current.pack === 'other' && s.current.label === 'Wikipedia: Ray Charles', JSON.stringify(s.current));
      await t.sleep(500);
      await t.js(`${label('Finish')}.click();`);
      await openLibrary(t);
      const text = await t.js('return document.querySelector(".offline").innerText;');
      t.check('The window shows it installed', /Wikipedia: Ray Charles is installed/.test(text), text.slice(0, 300));
      await t.shot('other-library');
    },
  },
  ...[['update-own-delete', 'Delete it when done', false], ['update-own-keep', 'Keep it', true]].map(([name, answer, kept]) => ({
    name, group: 'Offline library', title: `Update your own file to a newer edition: “${answer}”`,
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    // Your own copy of an older edition (the test library under an earlier date), so an update is offered.
    setup: (ctx) => {
      const mine = path.join(ctx.profile, 'My Kiwix files'), f = ctx.fixtureIn(mine).current;
      const older = f.file.replace(/_\d{4}-\d{2}\.zim$/, '_2020-01.zim');
      fs.renameSync(path.join(mine, f.file), path.join(mine, older));
      return { library: { dir: mine, current: { ...f, file: older, date: '2020-01-01', own: true }, download: null, checked: 0 } };
    },
    async run(t) {
      const before = await t.lib(), old = path.join(before.dir, before.current.file);
      await openLibrary(t);
      t.check('An update is offered', await t.waitFor(`!!${label('Update')}`, 20000));
      await t.js(`${label('Update')}.click();`);
      t.check('It asks about your old file', await t.waitFor(`!!${label(answer)}`, 4000));
      await t.sleep(400);
      await t.shot('asks');
      await t.js(`${label(answer)}.click();`);
      const s = await waitInstalled(t);
      t.check('The new edition is installed', !!(s.current && !/2020-01/.test(s.current.file) && s.open), JSON.stringify(s.current));
      t.check(kept ? 'Your old file is kept' : 'Your old file is deleted', fs.existsSync(old) === kept);
    },
  })),
  {
    name: 'folder-has-library', group: 'Offline library', title: 'Change… picks a folder that already has a library: it\'s used',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'Old library')); return {}; },
    async run(t) {
      process.env.E2K_TEST_CHOOSE_DIR = path.join(t.profile, 'Old library');
      const r = await t.js('return await window.e2k.library.chooseDir();');
      t.check('The library in it is used', !!(r.current && r.open) && r.dir.endsWith('Old library'), r.error || JSON.stringify(r.current));
    },
  },

  {
    name: 'usb-library', group: 'Offline library', title: 'USB edition: a library beside the portable app is used at the first start, saved relative to the drive; Stop using…',
    route: 'home', needs: 'fixture', env: (profile) => ({ E2K_LIBRARY_TEST: '1', PORTABLE_EXECUTABLE_DIR: path.join(profile, '..', 'stick') }),
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, '..', 'stick')); return {}; },
    async run(t) {
      const s = await t.lib();
      t.check('The library beside the app is in use', !!(s.current && s.open), JSON.stringify(s.current));
      t.check('…where it is, as the user’s own file (Stop using… never deletes it)', s.current?.own === true && path.resolve(s.dir) === path.resolve(t.profile, '..', 'stick'), s.dir);
      const saved = JSON.parse(fs.readFileSync(path.join(t.profile, 'library.json'), 'utf8'));
      t.check('Its folder is saved relative to the app, so a new drive letter doesn’t lose it', saved.dir && !path.isAbsolute(saved.dir), saved.dir);
      t.check('Its article is found', !!(await t.js('return await window.e2k.library.find("Ray Charles");')));
      await openLibrary(t);
      await t.shot('usb-library');
      const r = await t.js('return await window.e2k.library.remove();');
      t.check('Stop using… leaves the file on the drive', !r.current && fs.existsSync(path.join(t.profile, '..', 'stick', s.current.file)));
    },
  },
  {
    name: 'usb-library-restart', group: 'Offline library', title: '…after the restart: the library the user stopped using isn’t picked up again',
    route: 'home', reuse: 'usb-library', env: (profile) => ({ E2K_LIBRARY_TEST: '1', PORTABLE_EXECUTABLE_DIR: path.join(profile, '..', 'stick') }),
    async run(t) {
      const s = await t.lib();
      t.check('No library is in use', !s.current, JSON.stringify(s.current));
    },
  },
  {
    name: 'library-folder-at-start', group: 'Offline library', title: 'Portable: a library already in its library folder is used at the first start (the installed app doesn’t look)',
    route: 'home', needs: 'fixture', env: (profile) => ({ E2K_LIBRARY_TEST: '1', PORTABLE_EXECUTABLE_DIR: path.join(profile, '..', 'stick') }),
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'Library')); fs.mkdirSync(path.join(ctx.profile, '..', 'stick'), { recursive: true }); return {}; },
    async run(t) {
      const s = await t.lib();
      t.check('The library in the library folder is in use', !!(s.current && s.open) && path.resolve(s.dir) === path.resolve(t.profile, 'Library'), JSON.stringify({ dir: s.dir, current: s.current }));
    },
  },
  {
    name: 'installed-no-nearby', group: 'Offline library', title: 'The installed app doesn’t pick up a library left in its library folder',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'Library')); return {}; },
    async run(t) {
      const s = await t.lib();
      t.check('No library is in use', !s.current, JSON.stringify(s.current));
    },
  },

  {
    name: 'portable-readonly', group: 'Offline library', title: 'The portable version in a folder it can’t save to',
    route: 'home', env: { E2K_LIBRARY_TEST: '1', PORTABLE_EXECUTABLE_DIR: process.platform === 'win32' ? process.env.WINDIR : '/' },
    async run(t) {
      const s = await t.lib();
      t.check('It falls back to the computer’s app-data folder', s.portableFallback === true);
      await openLibrary(t);
      await catalogIn(t);
      t.check('The walkthrough says so, on its Folder step', await t.js('document.querySelector(".wz .go.primary").click(); await new Promise((r) => setTimeout(r, 200)); const next = document.querySelector(".wz .go.primary"); if (next.disabled) return false; next.click(); await new Promise((r) => setTimeout(r, 200)); return /can’t save to its own folder/.test(document.querySelector(".wz").innerText);'));
      await t.shot('portable-fallback');
    },
  },

  // ---------- notices from encyclopedia2000.com ----------
  {
    name: 'notices', group: 'General', title: 'News on Home and an important banner from a notice file; closing them, the one-time hint, and its link to Options',
    route: 'home', env: (profile) => ({ E2K_NOTICE_FILE: path.join(profile, 'notice-test.json') }),
    setup: (ctx) => {
      fs.writeFileSync(path.join(ctx.profile, 'notice-test.json'), JSON.stringify({
        news: { id: 'test-news', text: 'The USB Offline Edition is here: all of Wikipedia on a stick.', link: { label: 'Learn more ›', url: 'https://encyclopedia2000.com/usb' } },
        important: { id: 'test-important', text: 'Version 0.5.5 fixes a problem updating the portable version.', link: { label: 'Get the Fix', url: 'https://github.com/sburton0/encyclopedia-2000/releases/latest' } },
      }));
      return { settings: { autoUpdate: true } };   // the important notice comes with update checks
    },
    async run(t) {
      t.check('The news shows above Explore', await t.waitFor('/USB Offline Edition/.test(document.querySelector(".home .news")?.textContent || "")', 8000));
      const news = await t.js('const n = document.querySelector(".home .news"), s = document.querySelector(".home .shelf").getBoundingClientRect(), r = n.getBoundingClientRect(); return { link: n.querySelector(".more")?.textContent, above: r.bottom <= s.top, label: n.getAttribute("aria-label") };');
      t.check('…with its link, in the gap above Explore, as a named region', news.link === 'Learn more ›' && news.above && news.label === 'News', JSON.stringify(news));
      // 0.6.1: a long featured title (two lines or more) and a long summary made Today's discovery reach down into the news.
      const disc = await t.js(`const d = document.querySelector(".home .disc"), b = d?.querySelector("b"), p = d?.querySelector("p");
        if (!d || !b || !p) return { missing: true };
        b.textContent = "Can't Let Go (Mariah Carey song), with a title long enough to wrap onto three lines or more in this box";
        p.textContent = "A long summary. ".repeat(40);
        const r = d.getBoundingClientRect(), n = document.querySelector(".home .news").getBoundingClientRect();
        return { bottom: Math.round(r.bottom), news: Math.round(n.top) };`);
      t.check('With a long title and summary, Today’s discovery still ends above the news', !disc.missing && disc.bottom <= disc.news, JSON.stringify(disc));
      // …in every theme, at this size and maximized (a theme redraws Home, so the long text goes in again each time).
      const themes = await t.js('return E2KThemes.list.map((x) => x.id);');
      const original = await t.js('return localStorage.getItem("e2k.theme");');
      const overlaps = [];
      for (const max of [false, true]) {
        if (max) { t.win.maximize(); await t.sleep(800); }
        for (const theme of themes) {
          await t.js(`localStorage.setItem('e2k.theme', JSON.stringify(${JSON.stringify(theme)})); E2K.applyPrefs();`);
          await t.sleep(250);
          const m = await t.js('const e = document.querySelector(".home .disc"); e.querySelector("b").textContent = "Can\'t Let Go (Mariah Carey song), with a title long enough to wrap onto three lines or more in this box"; e.querySelector("p").textContent = "A long summary. ".repeat(40); const d = e.getBoundingClientRect(), n = document.querySelector(".home .news").getBoundingClientRect(); return { long: /long enough/.test(e.textContent), bottom: Math.round(d.bottom), news: Math.round(n.top) };');
          if (!m.long || m.bottom > m.news) overlaps.push(`${theme}${max ? ' maximized' : ''} ${m.long ? `${m.bottom}>${m.news}` : 'long title gone'}`);
        }
      }
      t.check(`…in all ${themes.length} themes, at 1024×740 and maximized`, themes.length === 7 && !overlaps.length, overlaps.join(', ') || `${themes.length} themes × 2 sizes`);
      t.win.unmaximize(); await t.sleep(800);
      await t.js(`${original === null ? 'localStorage.removeItem("e2k.theme")' : `localStorage.setItem("e2k.theme", ${JSON.stringify(original)})`}; E2K.applyPrefs();`);
      t.check('…and Tab reaches it before Explore (it comes first in the page)', await t.js('return !!(document.querySelector(".home .news").compareDocumentPosition(document.querySelector(".home .shelf")) & Node.DOCUMENT_POSITION_FOLLOWING);'));
      t.check('The important notice shows under the toolbar', await t.js('return /fixes a problem/.test(document.getElementById("notice")?.textContent || "") && document.getElementById("notice").nextElementSibling?.classList.contains("stage");'));
      await t.sleep(600);                     // the news fades in
      await t.shot('notices-home');
      await t.js('E2K.openArticle("Moon");');
      await t.waitFor(`${pageOf('Moon')}`, 20000);
      t.check('The important notice stays on other screens; news is only on Home', await t.js('return !!document.getElementById("notice") && !document.querySelector(".news");'));
      await t.js('E2K.go("home");');
      await t.waitFor('document.querySelector(".home .news")', 8000);
      // Closing the news: it goes, and the hint takes its place once, with a link to Options › Privacy › News.
      await t.js('document.querySelector(".home .news .x").click();');
      await t.sleep(400);
      const hint = await t.js('const h = document.querySelector(".home .newshint"); return { news: !!document.querySelector(".home .news"), text: h?.textContent || "", role: h?.getAttribute("role") };');
      t.check('Closing the news shows where it can be turned off, in its place', !hint.news && /You can turn off news anytime in Options/.test(hint.text) && hint.role === 'status', JSON.stringify(hint));
      await t.shot('news-hint');
      await t.js('document.querySelector(".home .newshint a").click();');
      await t.waitFor('document.querySelector(".options")', 4000);
      await t.sleep(600);                     // the hint fades out
      const opt = await t.js(`const tab = document.querySelector(".options .otab.on")?.textContent; const g = [...document.querySelectorAll(".options .ogroup")].find((g) => g.querySelector("legend")?.textContent === "News");
        return { tab, news: !!g, checked: g?.querySelector("input")?.checked, hint: !!document.querySelector(".home .newshint") };`);
      t.check('Its Options link opens Privacy, at Show news (on), and the hint goes', opt.tab === 'Privacy' && opt.news && opt.checked === true && !opt.hint, JSON.stringify(opt));
      await t.shot('options-news');
      await t.js(`[...document.querySelectorAll(".options .go")].find((b) => b.textContent === "Cancel").click();`);
      await t.js('document.querySelector("#notice .nx").click();');
      t.check('Closing the important notice removes it', !(await t.js('return !!document.getElementById("notice");')));
    },
  },
  {
    name: 'notices-restart', group: 'General', title: '…after a restart: closed notices stay closed, and the hint isn’t shown again',
    route: 'home', reuse: 'notices', env: (profile) => ({ E2K_NOTICE_FILE: path.join(profile, 'notice-test.json') }),
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(2500);
      t.check('Neither notice comes back', !(await t.js('return !!(document.querySelector(".home .news") || document.getElementById("notice"));')));
      // A new news item (a new id) does show, and closing it now just closes it.
      const file = path.join(t.profile, 'notice-test.json');
      fs.writeFileSync(file, JSON.stringify({ news: { id: 'test-news-2', text: 'Encyclopedia 2000 is on Discord.' } }));
      await t.js('window.e2k.notice.refresh();');
      t.check('A new news item shows (no link is fine)', await t.waitFor('/on Discord/.test(document.querySelector(".home .news")?.textContent || "") && !document.querySelector(".home .news .more")', 5000));
      await t.js('document.querySelector(".home .news .x").click();');
      await t.sleep(400);
      t.check('Closing it again doesn’t show the hint a second time', !(await t.js('return !!document.querySelector(".home .newshint") || !!document.querySelector(".home .news");')));
    },
  },
  {
    name: 'notices-rules', group: 'General', title: 'Notice rules: HTML, other sites, past dates, other platforms and versions are ignored; Show news off and Offline mode hide them',
    route: 'home', env: (profile) => ({ E2K_NOTICE_FILE: path.join(profile, 'notice-test.json') }),
    setup: (ctx) => { fs.writeFileSync(path.join(ctx.profile, 'notice-test.json'), JSON.stringify({ news: { id: 'n1', text: 'News for this copy.' }, important: { id: 'i1', text: 'Important for this copy.' } })); return { settings: { autoUpdate: true } }; },
    async run(t) {
      const { pick, due } = require(path.join(process.env.E2K_TEST_APP, 'notices.js'));
      const H = 3600 * 1000, now = Date.now();
      t.check('With nothing showing, it checks once a day', due(now - 23 * H, false, now, true) === false && due(now - 25 * H, false, now, false) === true);
      t.check('With a notice showing, it checks at every start and every 3 hours (a removal goes quickly)', due(now - 1 * H, true, now, true) === true && due(now - 1 * H, true, now, false) === false && due(now - 4 * H, true, now, false) === true);
      t.check('Never checked: it checks', due(0, false, now, false) === true);
      const semver = require(path.join(process.env.E2K_TEST_APP, 'node_modules', 'semver'));
      const env = { platform: 'win32', edition: 'installed', version: '0.5.4-beta', today: '2026-11-01', satisfies: (v, r) => semver.satisfies(semver.coerce(v).version, r) };
      const one = (x) => pick({ news: { id: 'a', text: 'Hello.', ...x } }, env).news;
      t.check('A plain item is shown', one({})?.text === 'Hello.');
      t.check('Text with HTML is ignored', one({ text: 'Hi <b>there</b>' }) === null);
      t.check('A link to another site is ignored', one({ link: { label: 'Go', url: 'https://example.com/' } }) === null);
      t.check('A plain-http link is ignored', one({ link: { label: 'Go', url: 'http://encyclopedia2000.com/' } }) === null);
      t.check('A link to someone else’s GitHub is ignored', one({ link: { label: 'Go', url: 'https://github.com/someone/else' } }) === null);
      t.check('Links to the website and the app’s GitHub page are allowed', !!one({ link: { label: 'Go', url: 'https://encyclopedia2000.com/usb' } }) && !!one({ link: { label: 'Go', url: 'https://github.com/sburton0/encyclopedia-2000/releases' } }));
      t.check('After its end date it isn’t shown', one({ until: '2026-10-31' }) === null && !!one({ until: '2026-11-01' }));
      t.check('Only on the platforms it names', one({ platforms: ['linux'] }) === null && !!one({ platforms: ['win32', 'darwin'] }));
      t.check('Only for the editions it names', one({ editions: ['portable'] }) === null && !!one({ editions: ['installed'] }) && !!one({ editions: ['portable', 'installed'] }));
      t.check('…and the portable sees the portable’s', !!pick({ news: { id: 'a', text: 'Hi.', editions: ['portable'] } }, { ...env, edition: 'portable' }).news
        && pick({ news: { id: 'a', text: 'Hi.', editions: ['installed'] } }, { ...env, edition: 'portable' }).news === null);
      t.check('An editions field that isn’t a list is ignored (nothing shown)', one({ editions: 'portable' }) === null && one({ editions: 'installed' }) === null);
      t.check('Only for the versions it names (0.5.4 Beta counts as 0.5.4)', one({ versions: '<0.5.4' }) === null && !!one({ versions: '<=0.5.4' }) && !!one({ versions: '<0.6' }) && one({ versions: 'nonsense!!' }) === null);
      t.check('A broken file shows nothing', JSON.stringify(pick('oops', env)) === '{"news":null,"important":null}' && JSON.stringify(pick(null, env)) === '{"news":null,"important":null}');
      t.check('An id that isn’t simple is ignored', one({ id: '<x>' }) === null && one({ id: '' }) === null);
      // From 0.6.2: "usedBefore" is only for people who used the app before that version.
      const { firstVersion } = require(path.join(process.env.E2K_TEST_APP, 'notices.js'));
      const as = (first, x) => pick({ news: { id: 'a', text: 'Hello.', ...x } }, { ...env, first }).news;
      t.check('usedBefore: shown to someone who started earlier, not to someone who started with it or later',
        !!as('0.5.6-beta', { usedBefore: '0.6.0' }) && as('0.6.0-beta', { usedBefore: '0.6.0' }) === null && as('0.6.2-beta', { usedBefore: '0.6' }) === null);
      t.check('…a copy from before it was recorded ("<0.6.2-beta") counts as an earlier one, and so does one with nothing recorded',
        !!as('<0.6.2-beta', { usedBefore: '0.6.0' }) && !!as(undefined, { usedBefore: '0.6.0' }));
      t.check('…a usedBefore that isn’t a version is ignored (nothing shown)', as('0.5.6-beta', { usedBefore: 'soon' }) === null && as('0.5.6-beta', { usedBefore: 6 }) === null);
      t.check('The first version: this one on a fresh start, "<this one" in a folder already in use, and a recorded one kept',
        firstVersion(null, '0.6.2-beta', false) === '0.6.2-beta' && firstVersion(undefined, '0.6.2-beta', true) === '<0.6.2-beta' && firstVersion('0.6.0-beta', '0.6.2-beta', true) === '0.6.0-beta');
      // From 0.6.1: a button that opens a screen in the app ({ label, route }), from a short list or a game or activity id.
      t.check('A link to a screen in the app is allowed', one({ link: { label: 'Go to Activities', route: 'activities' } })?.link?.route === 'activities'
        && !!one({ link: { label: 'Play', route: 'game/passport' } }) && !!one({ link: { label: 'History', route: 'myarticles/history' } }));
      t.check('A route that isn’t on the list, or a route with a url, is ignored', one({ link: { label: 'Go', route: 'options' } }) === null
        && one({ link: { label: 'Go', route: 'game/../x' } }) === null && one({ link: { label: 'Go', route: 'activities', url: 'https://encyclopedia2000.com/' } }) === null
        && one({ link: { label: 'Go', route: 7 } }) === null);
      // In the app: both show; Show news off hides the news; Offline mode hides both.
      t.check('Both show in the app', await t.waitFor('document.querySelector(".home .news") && document.getElementById("notice")', 8000));
      await t.js('await window.e2k.settings.set({ showNews: false }); window.e2k.notice.refresh();');
      t.check('Show news off: no news, the important notice stays', await t.waitFor('!document.querySelector(".home .news") && document.getElementById("notice")', 4000));
      await t.js('await window.e2k.settings.set({ showNews: true, autoUpdate: false }); window.e2k.notice.refresh();');
      t.check('Update checks off: no important notice, news is back', await t.waitFor('document.querySelector(".home .news") && !document.getElementById("notice")', 4000));
      await t.js('await window.e2k.settings.set({ autoUpdate: true }); window.e2k.notice.refresh();');
      await t.waitFor('document.getElementById("notice")', 4000);
      await t.js('window.e2k.net.setOffline(true); window.e2k.notice.refresh();');
      t.check('Offline mode hides both', await t.waitFor('!document.querySelector(".home .news") && !document.getElementById("notice")', 4000));
      await t.js('window.e2k.net.setOffline(false); window.e2k.notice.refresh();');
      t.check('…and they come back online', await t.waitFor('document.querySelector(".home .news") && document.getElementById("notice")', 4000));
      // The banner's in-app button opens that screen and closes the banner (for good).
      fs.writeFileSync(path.join(t.profile, 'notice-test.json'), JSON.stringify({ news: null, important: { id: 'i2', text: 'Games have moved to Activities.', link: { label: 'Go to Activities', route: 'activities' } } }));
      await t.js('window.e2k.notice.refresh();');
      t.check('A banner with an in-app button shows it', await t.waitFor('document.querySelector("#notice .nl")?.textContent === "Go to Activities"', 4000));
      await t.js('document.querySelector("#notice .nl").click();');
      t.check('…which opens Activities and closes the banner', await t.waitFor('document.querySelectorAll(".act-group").length > 0 && !document.getElementById("notice")', 4000)
        && (await t.js('return JSON.parse(localStorage.getItem("e2k.noticeSeen") || "[]").includes("i2");')));
    },
  },

  // ---------- USB edition: the portable version updating itself ----------
  {
    name: 'notices-first-version', group: 'General', title: 'A fresh start records its first version; a notice for people who used an earlier version isn’t shown to it, and one in an existing folder records "<this version"',
    route: 'home',
    // Its own empty folder (the runner's profile already has a settings.json, as a copy in use would).
    env: (profile) => ({ E2K_PROFILE: path.join(profile, 'fresh'), E2K_NOTICE_FILE: path.join(profile, 'notice-test.json') }),
    setup: (ctx) => {
      fs.mkdirSync(path.join(ctx.profile, 'fresh'), { recursive: true });
      fs.writeFileSync(path.join(ctx.profile, 'notice-test.json'), JSON.stringify({
        news: { id: 'n-new', text: 'News for everyone.', usedBefore: '99.0' },
        important: { id: 'i-old', text: 'Games have moved to Activities.', usedBefore: '0.6.0' },
      }));
      return {};
    },
    async run(t) {
      const version = require(path.join(process.env.E2K_TEST_APP, 'package.json')).version;
      const fresh = t.profile;   // (E2K_PROFILE, the empty folder)
      const read = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).firstVersion; } catch { return null; } };
      t.check('A fresh start records this version as its first', read(fresh) === version, read(fresh));
      t.check('A notice for people who used an earlier version isn’t shown; one for everyone is', await t.waitFor('document.querySelector(".home .news")', 8000)
        && await t.js('return !document.getElementById("notice") && /everyone/.test(document.querySelector(".home .news").textContent);'));
      // A folder with a settings.json and no firstVersion, as a copy from before 0.6.2 has.
      const old = path.join(t.profile, '..', 'existing');
      fs.mkdirSync(old, { recursive: true });
      fs.writeFileSync(path.join(old, 'settings.json'), JSON.stringify({ showSplash: false }));
      const { spawnSync } = require('child_process');
      const r = spawnSync(require(path.join(process.env.E2K_TEST_APP, 'node_modules', 'electron')), [process.env.E2K_TEST_APP, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
        { env: { ...process.env, E2K_PROFILE: old, E2K_NOSPLASH: '1', E2K_MUTE: '1', E2K_CAPTURE: path.join(old, 'shot.png'), E2K_DELAY: '1500', E2K_TEST_SCENARIO: '' }, timeout: 90000 });
      t.check('In a folder already in use, it records "<this version"', read(old) === `<${version}`, `${read(old)} (exit ${r.status})`);
    },
  },
  {
    name: 'portable-update', group: 'USB edition', title: 'Portable self-update: download, checks, swap, and cleanup; a stick pulled out, a bad download, a read-only drive, a damaged update, a failed swap',
    route: 'home',
    async run(t) {
      const http = require('http'), crypto = require('crypto');
      const pu = require(path.join(process.env.E2K_TEST_APP, 'portable-update.js'));
      // A stand-in for GitHub's release files: portable.yml and the new version (random bytes), or a broken copy.
      const body = crypto.randomBytes(3 * 1024 * 1024), sha512 = crypto.createHash('sha512').update(body).digest('base64');
      let mode = 'good';
      const server = http.createServer((req, res) => {
        if (req.url.endsWith('/portable.yml')) return res.end(`version: 0.5.5-beta\nfile: Encyclopedia-2000-Portable-0.5.5-beta.exe\nsha512: ${sha512}\nsize: ${body.length}\n`);
        res.writeHead(200, { 'content-length': body.length });
        if (mode === 'cut') { res.write(body.subarray(0, body.length / 2)); return setTimeout(() => res.destroy(), 50); }
        res.end(mode === 'bad' ? crypto.randomBytes(body.length) : body);
      });
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${server.address().port}/v0.5.5-beta`;
      try {
        const m = await pu.manifest('0.5.5-beta', base);
        t.check('The release’s portable.yml is read', m && m.size === body.length && m.sha512 === sha512 && m.url.endsWith('/Encyclopedia-2000-Portable-0.5.5-beta.exe'), JSON.stringify(m));
        const stick = path.join(t.out, 'stick'), exe = path.join(stick, 'Encyclopedia-2000-Portable-0.5.4-beta.exe');
        fs.mkdirSync(stick, { recursive: true });
        fs.writeFileSync(exe, 'old version');
        const left = () => fs.readdirSync(stick).sort();
        const opts = { signature: false };   // the stand-in isn't signed; the signature check is tested below

        // A stick pulled out partway, and a download that doesn't match: an error, and nothing left behind.
        for (const [how, want] of [['cut', /disconnected|stopped/], ['bad', /didn’t match/]]) {
          mode = how;
          const err = await pu.download(exe, m, opts).then(() => '', (e) => e.message);
          t.check(`${how === 'cut' ? 'A download cut off partway' : 'A download that doesn’t match'} fails, and leaves only the current version`, want.test(err) && left().join() === path.basename(exe), `${err} · ${left().join(', ')}`);
        }
        // A good download: ready, and offered again later (checked again), but nothing swapped yet.
        mode = 'good';
        let pct = 0;
        await pu.download(exe, m, { ...opts, onProgress: (p) => { pct = p; } });
        t.check('A good download is ready beside the current version, which is untouched', fs.existsSync(pu.readyOf(exe)) && fs.readFileSync(exe, 'utf8') === 'old version' && pct === 100, left().join(', '));
        t.check('…and the ready update can’t be started by double-clicking (no .exe name)', !/\.exe$/.test(pu.readyOf(exe)));
        t.check('…and is found again at the next start', pu.ready(exe, opts)?.version === '0.5.5-beta');
        const plain = path.join(stick, 'Encyclopedia 2000.exe');
        // The swap itself is done by a PowerShell helper after the app has closed (Windows only, like the portable).
        if (process.platform === 'win32') {
          const until = async (fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await t.sleep(250)) if (fn()) return true; return !!fn(); };
          // Restart Now while the portable's launcher still holds its .exe (a process that has it open without sharing
          // it for renaming, like the real launcher): nothing changes until it lets go, then the swap.
          const { spawn } = require('child_process');
          const holder = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${exe.replace(/'/g, "''")}', 'Open', 'Read', 'Read'); 'held'; Start-Sleep 4; $f.Close()`], { windowsHide: true });
          await new Promise((r) => holder.stdout.once('data', r));
          const target = pu.swapAfterExit(exe, '0.5.4-beta', { ...opts, wait: 30 });
          t.check('Restart Now names the new version after itself', path.basename(target) === 'Encyclopedia-2000-Portable-0.5.5-beta.exe', target);
          await t.sleep(2000);
          t.check('While the launcher still holds the .exe, nothing changes (0.5.4 and 0.5.5 failed here, “EBUSY”)', fs.readFileSync(exe, 'utf8') === 'old version' && fs.existsSync(pu.readyOf(exe)) && !fs.existsSync(target), left().join(', '));
          await until(() => fs.existsSync(target) && !fs.existsSync(pu.readyOf(exe)));
          t.check('Once it lets go, the new version is swapped in under its name', fs.existsSync(target) && fs.readFileSync(target).equals(body), left().join(', '));
          t.check('…and the old version is kept, runnable, as “(previous version)”', fs.readFileSync(pu.previousOf(exe), 'utf8') === 'old version');
          t.check('…and the helper’s script is gone from the temporary folder', await until(() => !fs.readdirSync(os.tmpdir()).some((f) => f.startsWith(`encyclopedia-2000-update-${process.pid}-`)), 5000));
          // From here on it's the new version doing the work, from its own path and name (as the real one does).
          pu.cleanupPending(target);
          t.check('At the next start, before the new version has started, the previous one is still there', fs.existsSync(pu.previousOf(exe)));
          pu.removePrevious(target, { current: '0.5.5-beta' });
          t.check('Once the new version has started, the previous one is deleted (named after the old version)', left().join() === path.basename(target), left().join(', '));

          // A copy named without a version keeps its name.
          fs.writeFileSync(plain, 'plain old');
          await pu.download(plain, m, opts);
          const t2 = pu.swapAfterExit(plain, '0.5.4-beta', opts);
          await until(() => !fs.existsSync(pu.readyOf(plain)));
          t.check('A copy named “Encyclopedia 2000.exe” keeps its name', t2 === plain && fs.readFileSync(plain).equals(body));
          pu.removePrevious(t2, { current: '0.5.5-beta' });
          t.check('…and its previous version is deleted too', !fs.existsSync(pu.previousOf(plain)));

          // A swap whose second step fails puts the current version back.
          fs.writeFileSync(exe, 'old version');
          await pu.download(exe, m, opts);
          fs.rmSync(target, { force: true });
          fs.mkdirSync(target);                // a folder where the new version would go: the rename fails
          pu.swapAfterExit(exe, '0.5.4-beta', opts);
          await until(() => false, 4000);
          t.check('A swap that fails halfway puts the current version back under its name', fs.readFileSync(exe, 'utf8') === 'old version' && !fs.existsSync(pu.previousOf(exe)) && fs.existsSync(pu.readyOf(exe)), left().join(', '));
          fs.rmSync(target, { recursive: true, force: true });
          pu.discard(exe);
        } else t.skip('Restart Now and Update on Close (the swap)', 'Windows only, like the portable');

        // Months later: an update that was damaged on the stick isn't used, and is deleted.
        fs.writeFileSync(plain, 'plain old');
        await pu.download(plain, m, opts);
        fs.appendFileSync(pu.readyOf(plain), 'x');
        t.check('A downloaded update damaged since is not offered, and is deleted', pu.ready(plain, opts) === null && !fs.existsSync(pu.readyOf(plain)));
        const err = (() => { try { pu.swapAfterExit(plain, '0.5.4-beta', opts); return ''; } catch (e) { return e.message; } })();
        t.check('…and Restart Now then changes nothing', /missing or damaged/.test(err) && fs.readFileSync(plain, 'utf8') === 'plain old', err);

        // A drive that can't be written to (Windows' own folder stands in for a locked stick).
        if (process.platform === 'win32') {
          const ro = path.join(process.env.WINDIR, 'Encyclopedia 2000.exe');
          const e2 = await pu.download(ro, m, opts).then(() => '', (e) => e.message);
          t.check('On a drive it can’t write to, nothing is downloaded', !pu.writable(ro) && /can’t be written/.test(e2), e2);
        }
        // The signature: the stand-in (unsigned) is refused; a real signed release passes, if one is built here.
        await pu.download(plain, m, opts);
        t.check('An unsigned download is refused', /isn’t signed by Scott Burton/.test(pu.check(pu.readyOf(plain), m)));
        pu.discard(plain);
        t.check('Discard deletes a downloaded update', !fs.existsSync(pu.readyOf(plain)) && !fs.existsSync(path.join(stick, 'Encyclopedia 2000 update.json')));
        const dist = path.join(process.env.E2K_TEST_APP, 'dist');
        const signed = fs.existsSync(dist) && fs.readdirSync(dist).find((f) => /-Portable-.+\.exe$/.test(f));
        if (signed && process.platform === 'win32') {
          const b = fs.readFileSync(path.join(dist, signed));
          t.check('A signed release passes every check', pu.check(path.join(dist, signed), { size: b.length, sha512: crypto.createHash('sha512').update(b).digest('base64') }) === '', signed);
        } else t.skip('A signed release passes every check', 'no signed portable build in dist');
      } finally { server.close(); }
    },
  },
  {
    name: 'portable-update-window', group: 'USB edition', title: 'Portable self-update in the window: Download and ✕, downloading, Restart Now and Update on Close, a failure told; other copies unchanged',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(1000);
      const send = async (s) => { t.win.webContents.send('update', s); await t.sleep(250); };
      const bar = () => t.js('const b = document.getElementById("updatebar"); return b.hidden ? "" : [...b.childNodes].map((n) => n.textContent).join(" | ");');
      const dlg = () => t.js('return document.querySelector(".overlay .dialog")?.innerText || "";');
      const buttons = () => t.js('return [...document.querySelectorAll(".overlay .dialog .df .go")].map((b) => b.textContent);');
      const press = (label) => t.js(`[...document.querySelectorAll(".overlay .dialog .go")].find((b) => b.textContent === ${JSON.stringify(label)})?.click();`);
      // The installed app, and a portable copy whose release has no portable.yml, are exactly as before.
      await send({ state: 'available', version: '0.5.5-beta', kind: 'portable', file: '' });
      t.check('A copy that can’t update itself still offers Download (the website)', /is available \| Download$/.test(await bar()), await bar());
      await send({ state: 'ready', version: '0.5.5-beta' });
      t.check('The installed app’s ready message is as before (Restart Now only)', /is ready \| Restart Now$/.test(await bar()), await bar());
      await send({ state: 'downloading', version: '0.5.5-beta', percent: 0 });
      t.check('…its downloading message before the size is known', /^Downloading version .*…$/.test(await bar()), await bar());
      await send({ state: 'downloading', version: '0.5.5-beta', percent: 42, received: 53.4e6, size: 126.9e6 });
      t.check('…and then with the amount downloaded', /^Downloading version .* · 53 of 127 MB$/.test(await bar()), await bar());
      // The portable version.
      const avail = { state: 'available', version: '0.5.5-beta', kind: 'portable', self: true, size: 98 * 1048576, readonly: false };
      await send(avail);
      t.check('Portable: Download and ✕ in the status bar', /is available \| Download \| ✕$/.test(await bar()), await bar());
      await send({ state: 'downloading', version: '0.5.5-beta', percent: 0, received: 0, size: 115780040, self: true });
      t.check('Downloading starts at 0 of the size (no buttons, like the installed app)', /^Downloading version .* · 0 of 116 MB$/.test(await bar()), await bar());
      await send({ state: 'downloading', version: '0.5.5-beta', percent: 0, received: 1.1e6, size: 115780040, self: true });
      t.check('…and moves before the first whole percent, for slow connections', /· 1 of 116 MB$/.test(await bar()), await bar());
      t.win.setSize(980, 700); await t.sleep(500);
      const slim = await t.js('const sb = document.querySelector(".statusbar"), n = document.getElementById("netbtn").getBoundingClientRect(), u = document.getElementById("updatebar"); return { sb: sb.scrollWidth <= sb.clientWidth, net: Math.round(n.right) <= innerWidth, u: u.scrollWidth <= u.clientWidth };');
      t.check('…and it all fits in the narrowest window, beside the language button', slim.sb && slim.net && slim.u, JSON.stringify(slim));
      await t.shot('downloading-narrow');
      t.win.setSize(1260, 900); await t.sleep(300);
      await send({ state: 'ready', version: '0.5.5-beta', self: true });
      t.check('Ready: Restart Now and Update on Close', /is ready \| Restart Now \| Update on Close$/.test(await bar()), await bar());
      await t.shot('portable-ready');
      await send({ state: 'ready', version: '0.5.5-beta', self: true, onQuit: true });
      t.check('After Update on Close, the notice goes away', (await bar()) === '');
      // ✕ hides the notice until the next version.
      await send(avail);
      await t.js('document.querySelector("#updatebar .ux").click();');
      t.check('✕ hides the notice', (await bar()) === '');
      await send(avail);
      t.check('…and it stays hidden for that version', (await bar()) === '');
      await send({ ...avail, version: '0.5.6-beta' });
      t.check('…but the next version shows again', /0\.5\.6 Beta is available/.test(await bar()), await bar());
      // A failure is told, and says nothing changed.
      await send({ ...avail, version: '0.5.6-beta', failed: 'The drive was disconnected, or the download stopped, before the new version finished downloading.' });
      const f = await dlg();
      t.check('A failure is told, and says nothing has changed', /couldn’t be finished/.test(f) && /Nothing has changed/.test(f), f.slice(0, 200));
      await press('OK');
      // A read-only drive: Download explains and offers the download page.
      await send({ ...avail, version: '0.5.6-beta', readonly: true });
      await t.js('[...document.querySelectorAll("#updatebar button")].find((b) => b.textContent === "Download").click();');
      await t.sleep(300);
      const ro = await dlg();
      t.check('On a read-only drive, Download explains and offers the download page', /can’t be updated/.test(ro) && /Open the Download Page/.test(ro), ro.slice(0, 200));
      await press('Not Now');
    },
  },
  {
    name: 'portable-first-run', group: 'USB edition', only: 'win32', title: 'Portable first run: the update question with its checkbox; the answer goes to Options; asked once',
    route: 'home',
    env: (profile) => ({ PORTABLE_EXECUTABLE_DIR: path.join(profile, '..', 'stick'), PORTABLE_EXECUTABLE_FILE: path.join(profile, '..', 'stick', 'Encyclopedia 2000.exe'), E2K_TEST_SELF_UPDATE: '1', E2K_NOTICE_FILE: path.join(profile, 'notice-test.json') }),
    setup: (ctx) => {
      fs.mkdirSync(path.join(ctx.profile, '..', 'stick'), { recursive: true });
      fs.writeFileSync(path.join(ctx.profile, 'notice-test.json'), JSON.stringify({ news: { id: 'first-run-news', text: 'News for the first-run test.' } }));
      return { settings: { autoUpdate: true } };
    },
    async run(t) {
      const ask = await t.waitFor('/Check for updates automatically\\?/.test(document.querySelector(".overlay .dialog")?.innerText || "")', 8000);
      t.check('The portable asks about updates on its first run', ask);
      if (!ask) return;
      const d = await t.js(`const d = document.querySelector('.overlay .dialog'), l = d.querySelector('.askauto span'), r = l.getBoundingClientRect();
        return { text: d.innerText, buttons: [...d.querySelectorAll('.df .go')].map((b) => b.textContent), oneLine: r.height < 24, inside: r.right <= d.getBoundingClientRect().right - 8, checked: d.querySelector('.askauto input').checked };`);
      t.check('…saying news comes with it, with Help › Check for Updates mentioned, and Check for Updates / Don’t Check', /news and important notices/.test(d.text) && /Help › Check for Updates/.test(d.text) && d.buttons.join() === 'Check for Updates,Don’t Check', JSON.stringify(d.buttons));
      t.check('…and the checkbox on one line, inside the window, unticked', d.oneLine && d.inside && d.checked === false, JSON.stringify(d));
      await t.sleep(400);                     // the window fades in
      await t.shot('first-run-question');
      t.check('No update check happens until it’s answered', (await t.js('return (await window.e2k.settings.get()).updateAsked;')) === false);
      t.check('…and no news either: nothing is contacted before the answer', !(await t.js('return !!document.querySelector(".home .news");')));
      await t.js(`document.querySelector('.overlay .dialog .askauto input').click(); [...document.querySelectorAll('.overlay .dialog .go')].find((b) => b.textContent === 'Check for Updates').click();`);
      await t.sleep(500);
      const s = await t.js('return await window.e2k.settings.get();');
      t.check('Check for Updates with the box ticked: checks on, update automatically on, answered', s.autoUpdate === true && s.autoInstall === true && s.updateAsked === true, JSON.stringify(s));
      t.check('…and news is on: the news shows', s.showNews !== false && await t.waitFor('document.querySelector(".home .news")', 5000));
      await t.js('E2KOptions.open(E2K, "Privacy", "Updates");');
      await t.waitFor('document.querySelector(".options")', 4000);
      const o = await t.js(`const g = [...document.querySelectorAll('.options .ogroup')].find((g) => g.querySelector('legend')?.textContent === 'Updates');
        return [...g.querySelectorAll('label')].map((l) => l.querySelector('b').textContent + '=' + l.querySelector('input').checked);`);
      t.check('Options › Privacy shows both, as answered', o.join() === 'Check for updates automatically=true,Also update automatically=true', o.join());
      await t.shot('first-run-options');
    },
  },
  {
    name: 'portable-first-run-restart', group: 'USB edition', only: 'win32', title: '…after a restart: not asked again',
    route: 'home', reuse: 'portable-first-run',
    env: (profile) => ({ PORTABLE_EXECUTABLE_DIR: path.join(profile, '..', 'stick'), PORTABLE_EXECUTABLE_FILE: path.join(profile, '..', 'stick', 'Encyclopedia 2000.exe'), E2K_TEST_SELF_UPDATE: '1' }),
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(2500);
      t.check('The question isn’t asked again', !(await t.js('return /Check for updates automatically/.test(document.querySelector(".overlay .dialog")?.innerText || "");')));
    },
  },
  {
    name: 'portable-first-run-closed', group: 'USB edition', only: 'win32', title: 'Portable first run: a click outside leaves the question open; Escape counts as Don’t Check; the installed app never asks',
    route: 'home',
    env: (profile) => ({ PORTABLE_EXECUTABLE_DIR: path.join(profile, '..', 'stick'), PORTABLE_EXECUTABLE_FILE: path.join(profile, '..', 'stick', 'Encyclopedia 2000.exe'), E2K_TEST_SELF_UPDATE: '1', E2K_NOTICE_FILE: path.join(profile, 'notice-test.json') }),
    setup: (ctx) => {
      fs.mkdirSync(path.join(ctx.profile, '..', 'stick'), { recursive: true });
      fs.writeFileSync(path.join(ctx.profile, 'notice-test.json'), JSON.stringify({ news: { id: 'first-run-news', text: 'News for the first-run test.' } }));
      return { settings: { autoUpdate: true } };
    },
    async run(t) {
      await t.waitFor('document.querySelector(".overlay .dialog.askupdate")', 8000);
      // A click outside it (Scott, 2026-11-08: it used to close as Don't Check, and never asked again).
      await t.js(`const ov = document.querySelector('.overlay.stay'); for (const type of ['mousedown', 'mouseup', 'click']) ov.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));`);
      await t.sleep(500);
      const before = await t.js('return await window.e2k.settings.get();');
      t.check('A click outside leaves the question open, unanswered, with focus still in it',
        (await t.js('return !!document.querySelector(".overlay .dialog.askupdate") && !!document.activeElement.closest(".dialog.askupdate");')) && before.updateAsked === false, JSON.stringify(before));
      await t.js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));`);
      await t.sleep(500);
      const s = await t.js('return await window.e2k.settings.get();');
      t.check('Escape closes it as Don’t Check (checks off, answered)', s.autoUpdate === false && s.updateAsked === true && !(await t.js('return !!document.querySelector(".overlay .dialog.askupdate");')), JSON.stringify(s));
      t.check('Don’t Check turns news off too: nothing is contacted', s.showNews === false && !(await t.js('return !!document.querySelector(".home .news");')), JSON.stringify(s));
    },
  },

  {
    name: 'portable-check-ready', group: 'USB edition', title: 'Portable: Help › Check for Updates with an update downloaded offers Restart Now, Update on Close, and Delete Update',
    route: 'home', env: { E2K_FAKE_UPDATE: 'ready', E2K_FAKE_SELF: '1' },
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(800);
      await t.js('E2K.command("updates");');
      await t.waitFor('document.querySelector(".overlay .dialog")', 4000);
      const b = await t.js('return [...document.querySelectorAll(".overlay .dialog .df .go")].map((b) => b.textContent);');
      t.check('Restart Now, Update on Close, Delete Update', b.join() === 'Restart Now,Update on Close,Delete Update', b.join());
      t.check('The status bar shows Restart Now and Update on Close', await t.js('const b = document.getElementById("updatebar").innerText; return b.includes("Restart Now") && b.includes("Update on Close");'));
    },
  },
  {
    name: 'portable-check-available', group: 'USB edition', title: 'Portable: Help › Check for Updates with a new version offers Download, Download from Website…, and Later',
    route: 'home', env: { E2K_FAKE_UPDATE: 'available', E2K_FAKE_KIND: 'portable', E2K_FAKE_SELF: '1' },
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(800);
      await t.js('E2K.command("updates");');
      await t.waitFor('document.querySelector(".overlay .dialog")', 4000);
      const d = await t.js('const d = document.querySelector(".overlay .dialog"); return { b: [...d.querySelectorAll(".df .go")].map((b) => b.textContent), text: d.innerText };');
      t.check('Download, Download from Website…, Later, with the size and the manual route', d.b.join() === 'Download,Download from Website…,Later' && /98 MB/.test(d.text) && /Encyclopedia 2000 Data/.test(d.text), d.b.join());
      await t.shot('portable-check-available');
    },
  },

  // ---------- Linux: copies the computer updates (the apt repository, Flathub) ----------
  {
    name: 'linux-system-update', group: 'General', title: 'Linux apt/Flatpak copies: no update check of their own; Check for Updates explains; a version the system installs offers Restart Now',
    route: 'home', env: (profile) => ({ E2K_FAKE_SYSTEM: 'apt', E2K_FAKE_DPKG_STATUS: path.join(profile, 'dpkg-status') }),
    setup: (ctx) => {
      const v = require(path.join(process.env.E2K_TEST_APP || path.resolve(__dirname, '..', '..'), 'package.json')).version.replace(/-/g, '~');
      fs.writeFileSync(path.join(ctx.profile, 'dpkg-status'), `Package: other
Status: install ok installed
Version: 99.0

Package: encyclopedia-2000
Status: install ok installed
Version: ${v}
`);
      return { settings: { autoUpdate: true } };
    },
    async run(t) {
      const sys = require(path.join(process.env.E2K_TEST_APP, 'system-update.js'));
      const no = () => false;
      t.check('Detected: the Flatpak, the .deb with our repository; not a plain .deb, Windows, or the Mac',
        sys.detect({ platform: 'linux', env: { FLATPAK_ID: 'x' }, exists: no }) === 'flatpak'
        && sys.detect({ platform: 'linux', env: {}, exists: (f) => f === '/.flatpak-info' }) === 'flatpak'
        && sys.detect({ platform: 'linux', env: {}, exists: (f) => f === sys.APT_SOURCES[0] }) === 'apt'
        && sys.detect({ platform: 'linux', env: {}, exists: no }) === null
        && sys.detect({ platform: 'win32', env: {}, exists: () => true }) === null && sys.detect({ platform: 'darwin', env: {}, exists: () => true }) === null);
      const st = (status, v) => `Package: encyclopedia-2000
Status: ${status}
Version: ${v}
`;
      t.check('dpkg’s status file is read (0.6.2~beta is 0.6.2-beta; a package being removed doesn’t count)',
        sys.debVersion(`Package: x
Version: 1

${st('install ok installed', '0.6.2~beta')}`) === '0.6.2-beta'
        && sys.debVersion(st('deinstall ok config-files', '0.6.2~beta')) === null && sys.debVersion('') === null
        && sys.debVersion(st('install ok installed', '1:0.7.0')) === '0.7.0');

      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(800);
      t.check('Nothing in the status bar while it’s the newest installed', await t.js('return document.getElementById("updatebar").hidden;'));
      // Offline mode doesn't matter: nothing is checked online.
      await t.js('window.e2k.net.setOffline(true);');
      await t.sleep(300);
      await t.js('E2K.command("updates");');
      await t.waitFor('document.querySelector(".overlay .dialog")', 4000);
      let d = await t.js('const d = document.querySelector(".overlay .dialog"); return { h: d.querySelector("h2").textContent, text: d.innerText, b: [...d.querySelectorAll(".df .go")].map((b) => b.textContent) };');
      t.check('Check for Updates (even offline): “Updates come from your computer”, with OK', d.h === 'Updates come from your computer' && /Update Manager/.test(d.text) && d.b.join() === 'OK', JSON.stringify(d));
      await t.js('document.querySelector(".overlay .dialog .df .go").click(); window.e2k.net.setOffline(false);');

      // The system installs a newer version while the app is open.
      fs.writeFileSync(path.join(t.profile, 'dpkg-status'), st('install ok installed', '9.9.1~beta'));
      t.check('The status bar: “Version 9.9.1 Beta was installed”, Restart Now', await t.waitFor('(() => { const b = document.getElementById("updatebar"); return !b.hidden && /Version 9\\.9\\.1 Beta was installed/.test(b.innerText) && /Restart Now/.test(b.innerText); })()', 6000),
        await t.js('return document.getElementById("updatebar").innerText;'));
      await t.js('E2K.command("updates");');
      await t.waitFor('document.querySelector(".overlay .dialog")', 4000);
      d = await t.js('const d = document.querySelector(".overlay .dialog"); return { h: d.querySelector("h2").textContent, text: d.innerText, b: [...d.querySelectorAll(".df .go")].map((b) => b.textContent) };');
      t.check('Check for Updates: “Restart to finish updating”, Restart Now and Later', d.h === 'Restart to finish updating' && /version 9\.9\.1 Beta/.test(d.text) && d.b.join() === 'Restart Now,Later', JSON.stringify(d));
      await t.shot('linux-restart');
    },
  },
  {
    name: 'flatpak-publish', group: 'General', title: 'The Flatpak repository’s publish tool: the .flatpakref, the upload order, caching, and the GitHub release',
    route: 'home',
    async run(t) {
      const fp = require(path.resolve(__dirname, '..', 'flatpak-publish.js'));
      const asc = '-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmDMEaAAAABYJKwYBBAHaRw8BAQdA\nAAAA\n=abcd\n-----END PGP PUBLIC KEY BLOCK-----\n';
      t.check('The key in the .flatpakref is the armor’s body in base64, without the checksum', fp.armorToBase64(asc) === 'mDMEaAAAABYJKwYBBAHaRw8BAQdAAAAA');
      const ref = fp.refFile({ url: 'https://flatpak.encyclopedia2000.com/', gpgKey: 'KEY' });
      t.check('The .flatpakref: our app, the stable branch, our repository, the runtime from Flathub, and the key',
        /^\[Flatpak Ref\]\n/.test(ref) && /\nName=com\.encyclopedia2000\.Encyclopedia2000\n/.test(ref) && /\nBranch=stable\n/.test(ref)
        && /\nUrl=https:\/\/flatpak\.encyclopedia2000\.com\/\n/.test(ref) && /\nRuntimeRepo=https:\/\/dl\.flathub\.org\/repo\/flathub\.flatpakrepo\n/.test(ref)
        && /\nGPGKey=KEY\n/.test(ref) && /\nIsRuntime=false\n/.test(ref));
      t.check('The .flatpakrepo names the repository and its key', /^\[Flatpak Repo\]\n/.test(fp.repoFile({ url: 'u', gpgKey: 'K' })) && /\nGPGKey=K\n/.test(fp.repoFile({ url: 'u', gpgKey: 'K' })));
      const files = ['summary', 'summary.sig', 'config', 'refs/heads/app/x/stable', 'objects/ab/cd.filez', 'objects/ef/01.commit', 'deltas/aa/bb/superblock',
        'delta-indexes/xx.index', 'summaries/1.gz', 'summary.idx', 'summary.idx.sig', 'tmp/cache/x', 'state/y', 'encyclopedia-2000.flatpakref'];
      const plan = fp.uploadPlan(files, new Set(['objects/ab/cd.filez']));
      const at = (k) => plan.indexOf(k);
      t.check('Objects and deltas first (ones already uploaded skipped); refs and config next; the summary files last',
        at('objects/ab/cd.filez') < 0 && at('objects/ef/01.commit') < at('config') && at('deltas/aa/bb/superblock') < at('refs/heads/app/x/stable')
        && at('refs/heads/app/x/stable') < at('summaries/1.gz') && at('summaries/1.gz') < at('summary.idx') && at('summary.idx') < at('summary')
        && plan[plan.length - 1] === 'summary.sig' && at('tmp/cache/x') < 0 && at('state/y') < 0 && at('encyclopedia-2000.flatpakref') >= 0, plan.join(', '));
      t.check('Caching: objects and deltas forever; the summary, refs and the .flatpakref for a minute',
        /immutable/.test(fp.cacheControl('objects/ab/cd.filez')) && /immutable/.test(fp.cacheControl('deltas/a/b'))
        && fp.cacheControl('summary') === 'public, max-age=60' && fp.cacheControl('refs/heads/x') === 'public, max-age=60'
        && fp.contentType('encyclopedia-2000.flatpakref') === 'application/vnd.flatpak.ref');
      if (process.platform === 'win32') t.check('Windows paths go to WSL as /mnt/<drive>/…', fp.toWsl('C:\\Users\\Scott\\x.deb') === '/mnt/c/Users/Scott/x.deb');
      t.check('The .flatpakref goes on the GitHub release named by the .deb (v0.6.2-beta); a .deb without a version gets none',
        fp.releaseTag('dist\\Encyclopedia-2000-0.6.2-beta-linux-amd64.deb') === 'v0.6.2-beta' && fp.releaseTag('/x/Encyclopedia-2000-0.7-linux-amd64.deb') === 'v0.7'
        && fp.releaseTag('other.deb') === null, String(fp.releaseTag('dist\\Encyclopedia-2000-0.6.2-beta-linux-amd64.deb')));
    },
  },

  // ---------- macOS ----------
  {
    name: 'mac-wording', group: 'General', title: 'Mac: menu names, shortcut style, and paths', only: 'darwin',
    route: 'home', env: { E2K_LIBRARY_TEST: '1' },
    async run(t) {
      await whatsNewOpen(t);
      const wn = await t.js('return document.querySelector(".dialog.whatsnew")?.innerText || "";');
      t.check('What’s New names the Mac’s Settings, not Tools › Options, and no Ctrl shortcuts', /Settings › Reading/.test(wn) && !/Tools ›/.test(wn) && !/Ctrl\+/.test(wn), wn.slice(0, 300));
      await t.js('document.querySelector(".dialog.whatsnew .go:last-child")?.click();');
      await t.command('Keyboard Shortcuts', '/');
      await t.waitFor('document.querySelector(".dialog.keys")', 4000);
      const keys = await t.js('return [...document.querySelectorAll(".dialog.keys kbd")].map((k) => k.textContent);');
      if (keys.length) {
        t.check('Shortcuts are written the Mac way (⇧⌘P, ⌘F)', keys.includes('⇧⌘P') && keys.includes('⌘F'), keys.slice(0, 8).join(' '));
        t.check('No "+" between keys', !(await t.js('return [...document.querySelectorAll(".dialog.keys .kplus")].some((k) => k.textContent.trim() === "+");')));
        await t.shot('shortcuts');
      } else t.skip('Shortcuts dialog', 'couldn’t open it from the test (macOS shortcuts come from the menu bar)');
      await openLibrary(t);
      const where = await t.js('document.querySelectorAll(".wz .go.primary")[0].click(); await new Promise((r) => setTimeout(r, 200)); document.querySelector(".wz .go.primary").click(); await new Promise((r) => setTimeout(r, 200)); return document.querySelector(".wz .fr code").textContent;');
      t.check('The library folder starts with ~', where.startsWith('~/'), where);
    },
  },

  // ---------- reading offline ----------
  {
    name: 'no-connection', group: 'Reading offline', title: 'No connection (while Windows still says online): the library takes over',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    switches: ['host-resolver-rules=MAP * ~NOTFOUND'],
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')) }),
    async run(t) {
      await t.js('E2K.openArticle("Ray Charles");');
      t.check('An article opens from the library', await t.waitFor('/Ray Charles/.test(document.querySelector("h1")?.textContent || "") && document.querySelector(".page .text p")', 15000));
      t.check('The light says No connection · Library', await t.waitFor('/No connection · Library/.test(document.getElementById("net").textContent)', 5000), await t.net());
      await t.shot('no-connection');
      await t.js('const q = document.getElementById("q"); q.focus(); q.value = "ray"; q.dispatchEvent(new Event("input", { bubbles: true }));');
      t.check('Find suggests articles from the library', await t.waitFor('document.querySelectorAll("#suggest .si").length >= 1', 8000));
    },
  },
  {
    name: 'offline-mode', group: 'Reading offline', title: 'Offline mode loads nothing from the internet',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      const count = await t.countNetwork();
      t.check('The light says Offline', /^Offline$/.test((await t.net()).trim()), await t.net());
      await t.js('E2K.go("home");');
      t.check('Home picks from the library', await t.waitFor('/FROM YOUR OFFLINE LIBRARY|Today’s discovery/.test(document.querySelector(".home")?.innerText || "")', 15000));
      await t.shot('home-offline');
      await t.js('E2K.openArticle("Ray Charles");');
      t.check('An article opens from the library', await t.waitFor('/Ray Charles/.test(document.querySelector("h1")?.textContent || "") && document.querySelector(".page .text p")', 15000));
      await t.shot('article-offline');
      for (const r of ['game/starchart', 'activity/solar-system', 'activity/periodic-table', 'gallery']) { await t.js(`E2K.go(${JSON.stringify(r)});`); await t.sleep(2500); }
      const net = count();
      t.check('Nothing came from the internet', net.n === 0, net.n ? `${net.n}: ${net.urls.join(' ')}` : '');
    },
  },
  {
    name: 'not-in-library', group: 'Reading offline', title: 'An article that isn’t in the library links to related ones that are',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      await t.js('E2K.openArticle("Ray Charles fan club");');
      t.check('It says the article isn’t in the library', await t.waitFor('/isn’t in the offline library/.test(document.querySelector(".errbox")?.innerText || "")', 10000));
      t.check('Related articles in the library are listed', await t.waitFor('document.querySelectorAll(".errbox .inlib a").length >= 1', 8000));
      t.check('The old search button is gone', !(await t.js('return /Search the offline library/.test(document.querySelector(".errbox").innerText);')));
      await t.sleep(800);                     // the page fades in
      await t.shot('not-in-library');
      const first = await t.js('const a = document.querySelector(".errbox .inlib a"); a.click(); return a.textContent;');
      t.check('A related article opens', await t.waitFor('(document.querySelector("h1")?.textContent || "").trim() === ' + JSON.stringify(first), 10000), first);
    },
  },
  {
    name: 'right-click-offline', group: 'Reading offline', title: 'Save Picture As… with a picture from the offline library',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      await t.js('E2K.openArticle("Ray Charles");');
      t.check('The article opens from the library', await t.waitFor('document.querySelector(".content.article .text p") && [...document.querySelectorAll(".content.article img")].some((i) => i.src.startsWith("e2k-zim:") && i.complete && i.naturalWidth > 50)', 15000));
      const saved = path.join(t.out, 'saved-offline');
      t.saveTo(saved);
      await t.js(`const img = [...document.querySelectorAll(".content.article img")].find((i) => i.src.startsWith("e2k-zim:") && i.naturalWidth > 50);
        const r = img.getBoundingClientRect();
        img.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
        const m = [...document.querySelectorAll('.menu.ctx .mi')].find((m) => m.firstChild.textContent === 'Save Picture As…');
        m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); m.click();`);
      const pic = await savedFile(t, saved);
      t.check('Save Picture As… saves the library’s picture', pic.picture && pic.size > 1000, JSON.stringify(pic) + ' ' + (t.saveAsked || []).join());
    },
  },
  {
    name: 'section-pages', group: 'Reading offline', title: 'Library pages that only lead to a section of another article aren’t listed or opened as articles',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      // In the Ray Charles library, "Here We Go Again (Nancy Sinatra song)" and "(Norah Jones song)" are pages that lead
      // to sections of "Here We Go Again (Ray Charles song)"; "Eleanor Rigby (person)" to a section of "Eleanor Rigby".
      const found = await t.js('return (await window.e2k.library.titles("Here We Go Again", 8)).map((r) => r.title);');
      t.check('Suggestions list the article, not the pages leading to its sections',
        found.includes('Here We Go Again (Ray Charles song)') && !found.some((x) => /Sinatra|Norah/.test(x)), found.join(', '));
      const person = await t.js('return (await window.e2k.library.titles("Eleanor Rigby (person)", 8)).map((r) => r.title);');
      t.check('Typing such a page’s name suggests the article it leads to', person.join() === 'Eleanor Rigby', person.join(', '));
      await t.js('E2K.openArticle("Eleanor Rigby (person)");');
      t.check('Opening it opens the article', await t.waitFor('document.querySelector(".band h1")?.textContent === "Eleanor Rigby" && document.querySelectorAll(".content.article .text p").length > 3', 15000),
        await t.js('return document.querySelector(".band h1")?.textContent || document.querySelector(".errbox")?.innerText || "";'));
      // The heading of a section at the top of the article's scrolling area (within a few lines), not at the very top.
      const at = (heading) => `(() => { const c = document.querySelector(".content.article"); const h = c && [...c.querySelectorAll("h2, h3")].find((x) => x.textContent.trim() === ${JSON.stringify(heading)});
        if (!h) return false; const d = h.getBoundingClientRect().top - c.getBoundingClientRect().top; return c.scrollTop > 100 && d > -5 && d < 80; })()`;
      const where = 'return (() => { const c = document.querySelector(".content.article"); return c ? `scrolled ${Math.round(c.scrollTop)}` : "no article"; })();';
      t.check('…at the section it leads to', await t.waitFor(at('The real-life Eleanor Rigby'), 8000), await t.js(where));
      t.check('…with the focus on that section’s heading (read by screen readers)',
        await t.js('return document.activeElement?.textContent?.trim() === "The real-life Eleanor Rigby";'), await t.js('return document.activeElement?.outerHTML.slice(0, 120) || "";'));
      await t.sleep(2500);                    // pictures above it load (it stays at the section)
      t.check('…and stays there while the pictures above it load', await t.js('return ' + at('The real-life Eleanor Rigby') + ';'), await t.js(where));
      await t.js('E2K.openArticle("Here We Go Again (Nancy Sinatra song)");');
      t.check('Another such page opens its article at its section', await t.waitFor('document.querySelector(".band h1")?.textContent === "Here We Go Again (Ray Charles song)"', 15000)
        && await t.waitFor(at('Nancy Sinatra version'), 8000), await t.js(where));
      // A link to a section ("Eleanor Rigby#The_real-life_Eleanor_Rigby") opens the article there; the plain title at the top.
      await t.js('E2K.openArticle("Eleanor Rigby#The_real-life_Eleanor_Rigby");');
      t.check('A link to a section of an article opens it at that section', await t.waitFor('document.querySelector(".band h1")?.textContent === "Eleanor Rigby"', 15000)
        && await t.waitFor(at('The real-life Eleanor Rigby'), 8000), await t.js(where));
      t.check('…and the location bar names the article, not the section',
        await t.js('return document.querySelector("#crumbs .here")?.textContent === "Eleanor Rigby";'), await t.js('return document.querySelector("#crumbs .here")?.textContent || "";'));
      await t.js('E2K.openArticle("Eleanor Rigby");');
      t.check('The article on its own opens at the top', await t.waitFor('document.querySelector(".band h1")?.textContent === "Eleanor Rigby" && document.querySelectorAll(".content.article .text p").length > 3', 15000)
        && await t.js('await new Promise((r) => setTimeout(r, 800)); return document.querySelector(".content.article").scrollTop < 5;'), await t.js(where));
      // A link in the article to one of its own sections scrolls there, without opening the article again.
      const opened = await t.js('return performance.getEntriesByName("article:start").length;');
      await t.js('const a = document.createElement("a"); a.href = "#"; a.dataset.title = "Eleanor Rigby"; a.dataset.section = "The_real-life_Eleanor_Rigby"; a.id = "e2k-test-link"; a.textContent = "link"; document.querySelector(".content.article .text").prepend(a); a.click();');
      t.check('A link to a section of the article you’re reading just scrolls to it', await t.waitFor(at('The real-life Eleanor Rigby'), 5000)
        && await t.js(`return performance.getEntriesByName("article:start").length === ${opened};`), await t.js(where));
      await t.js('document.getElementById("e2k-test-link")?.remove();');
    },
  },
  // ---------- downloaded articles ----------
  {
    name: 'download-article', group: 'Downloaded articles', title: 'Download for Offline: an article downloads with its pictures, and opens in Offline mode without the internet',
    route: 'home',
    async run(t) {
      await t.js('E2K.openArticle("Io (moon)");');
      t.check('The article opens', await t.waitFor('document.querySelector(".band h1")?.textContent === "Io (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 40000));
      const button = 'return document.querySelector(".bsplit .dmain")?.textContent || "";';
      t.check('Its button says Download for Offline', await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Download for Offline"', 5000), await t.js(button));
      await t.js('document.querySelector(".bsplit .dmain").click();');
      t.check('Downloading, the button shows how far along it is', await t.waitFor('/Downloading…|Downloaded/.test(document.querySelector(".bsplit .dmain")?.textContent || "")', 10000), await t.js(button));
      t.check('…then says Downloaded', await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Downloaded"', 120000), await t.js(button));
      t.check('…and the status bar says it opens without the internet', /Downloaded “Io \(moon\)” \([\d.]+ MB\)\. It opens without the internet\./.test(await t.js('return document.getElementById("status").textContent;')),
        await t.js('return document.getElementById("status").textContent;'));
      const entry = await t.js('return await window.e2k.saved.get("Io (moon)");');
      t.check('The copy has its pictures', entry && entry.pictures >= 5 && entry.size > 100000, JSON.stringify(entry));
      // Offline mode, with no offline library: the downloaded article still opens, with its pictures, from this computer.
      await t.js('window.e2k.net.setOffline(true); E2K.updateNet();');
      const count = await t.countNetwork();
      await t.js('E2K.go("home"); setTimeout(() => E2K.openArticle("Io (moon)"), 300);');
      t.check('In Offline mode it opens', await t.waitFor('document.querySelector(".band h1")?.textContent === "Io (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 20000),
        await t.js('return document.querySelector(".errbox")?.innerText || document.querySelector(".band h1")?.textContent || "";'));
      await t.sleep(2500);
      // (Pictures further down load as the article scrolls, so each one's copy is read directly.)
      const pics = await t.js(`const imgs = [...document.querySelectorAll('.content.article img')].filter((i) => i.src.startsWith('e2k-saved:'));
        const ok = await Promise.all(imgs.map((i) => fetch(i.src).then((r) => r.ok && (r.headers.get('content-type') || '').startsWith('image/'), () => false)));
        return { all: document.querySelectorAll('.content.article img').length, local: imgs.length, readable: ok.filter(Boolean).length,
          lead: document.querySelector('.media .frame img')?.src || '', leadShown: document.querySelector('.media .frame img')?.naturalWidth > 0 };`);
      t.check('…with its pictures, from this computer', pics.local >= 5 && pics.readable === pics.local && pics.lead.startsWith('e2k-saved:') && pics.leadShown, JSON.stringify(pics));
      const net = count();
      t.check('Nothing came from the internet', net.n === 0, net.n ? `${net.n}: ${net.urls.join(' ')}` : '');
      await t.shot('downloaded-offline');
      await t.js('E2K.openArticle("Mars");');
      t.check('An article that isn’t downloaded says so', await t.waitFor('/“Mars” isn’t downloaded/.test(document.querySelector(".errbox")?.innerText || "")', 10000),
        await t.js('return document.querySelector(".errbox")?.innerText || "";'));
    },
  },
  {
    name: 'download-button-hover', group: 'Downloaded articles', title: 'The Download for Offline button is one control: hovering either part outlines all of it',
    route: 'article/Io (moon)',
    async run(t) {
      t.check('The article opens', await t.waitFor('document.querySelector(".bsplit .dmain") && document.querySelectorAll(".content.article .text p").length > 3', 40000));
      const look = `const s = (sel) => { const e = document.querySelector(sel), c = getComputedStyle(e); return { border: c.borderTopColor, color: c.color }; };
        return { main: s('.bsplit .dmain'), arrow: s('.bsplit .darrow') };`;
      const box = (sel) => t.js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
      const at = await box('.bsplit .dmain');
      await t.hover(at.x, at.y);
      const onMain = await t.js(look);
      t.check('Hovering the main part outlines the arrow too', onMain.main.border === onMain.arrow.border, JSON.stringify(onMain));
      t.check('…and only the main part lights up', onMain.main.color !== onMain.arrow.color, JSON.stringify(onMain));
      await t.shot('hover-main');
      const ar = await box('.bsplit .darrow');
      await t.hover(ar.x, ar.y);
      const onArrow = await t.js(look);
      t.check('Hovering the arrow outlines the main part too, and only the arrow lights up', onArrow.main.border === onArrow.arrow.border && onArrow.main.color !== onArrow.arrow.color, JSON.stringify(onArrow));
      await t.shot('hover-arrow');
    },
  },
  {
    name: 'download-offline-restart', group: 'Downloaded articles', title: '…and with downloaded articles but no offline library, Offline mode stays on after a restart',
    route: 'article/Io (moon)', reuse: 'download-article',
    async run(t) {
      t.check('Still in Offline mode', /^Offline$/.test((await t.net()).trim()), await t.net());
      t.check('The downloaded article opens', await t.waitFor('document.querySelector(".band h1")?.textContent === "Io (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 20000),
        await t.js('return document.querySelector(".errbox")?.innerText || "";'));
    },
  },
  {
    name: 'download-text-delete', group: 'Downloaded articles', title: 'An article downloads as text only, and Delete download removes the copy',
    route: 'home',
    async run(t) {
      await t.js('E2K.openArticle("Ganymede (moon)");');
      t.check('The article opens', await t.waitFor('document.querySelector(".band h1")?.textContent === "Ganymede (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 40000));
      await t.js('document.querySelector(".bsplit .darrow").click();');
      t.check('The arrow opens the download choices', await t.waitFor('/Download it as text only/.test(document.querySelector(".rmenu")?.innerText || "")', 3000));
      await t.shot('download-menu');
      await t.js('[...document.querySelectorAll(".rmenu .ri")].find((b) => /text only/.test(b.textContent)).click();');
      t.check('…as text only', await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Downloaded"', 60000));
      const entry = await t.js('return await window.e2k.saved.get("Ganymede (moon)");');
      t.check('The copy has no pictures', entry && entry.textOnly && entry.pictures === 0, JSON.stringify(entry));
      await t.js('document.querySelector(".bsplit .darrow").click();');
      await t.waitFor('/Delete download/.test(document.querySelector(".rmenu")?.innerText || "")', 3000);
      await t.js('[...document.querySelectorAll(".rmenu .ri")].find((b) => /Delete download/.test(b.textContent)).click();');
      t.check('Delete download removes the copy', await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Download for Offline"', 5000)
        && !(await t.js('return await window.e2k.saved.get("Ganymede (moon)");')));
    },
  },
  {
    name: 'my-articles-folders', group: 'My Articles', title: 'My Articles pane: favorites from 0.5 carry over; folders are made, renamed, filled, searched, and deleted',
    route: 'home',
    async run(t) {
      // Favorites as 0.5 saved them (a plain list), and a few recently viewed.
      await t.js(`localStorage.setItem('e2k.favorites', JSON.stringify([{ title: 'Moon', desc: 'Earth’s natural satellite' }, { title: 'Ray Charles', desc: '' }]));
        localStorage.setItem('e2k.recent', JSON.stringify(['Jupiter', 'Saturn']));`);
      await t.js('E2K.openArticle("Europa (moon)");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Europa (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 40000);
      t.check('The toolbar button is called My Articles', await t.js('return document.querySelector(".tbtn[data-cmd=favpane]").textContent.trim() === "My Articles";'));
      await t.command('My Articles', 'i');
      t.check('Ctrl+I opens the pane, titled My Articles', await t.waitFor('!document.getElementById("fpane").hidden && document.querySelector("#fpane .fh span")?.textContent === "My Articles"', 3000));
      const rows = () => t.js('return [...document.querySelectorAll("#fpane .fb [data-key]")].map((r) => r.dataset.key);');
      t.check('The favorites saved before folders are there, and Recently viewed', JSON.stringify(await rows()) === JSON.stringify(['a:Moon', 'a:Ray Charles', 'r:Europa (moon)', 'r:Jupiter', 'r:Saturn']), JSON.stringify(await rows()));
      t.check('Each favorite shows a button to download it', await t.js('return document.querySelectorAll("#fpane [data-key^=\'a:\'] button.mark.get").length === 2;'));
      // New folder: named in place.
      await t.js('[...document.querySelectorAll("#fpane .newf")].find((b) => b.textContent === "New folder").click();');
      t.check('New folder asks for its name in place', await t.waitFor('document.activeElement?.matches("#fpane input.ren") && document.activeElement.value === "New folder"', 2000));
      await t.js('document.activeElement.value = "Space";');
      await t.key('Enter');
      t.check('…and keeps the name typed', await t.waitFor('document.querySelector("#fpane .fold .t")?.textContent === "Space"', 2000));
      const space = await t.js('return JSON.parse(localStorage.getItem("e2k.favorites")).find((n) => n.items)?.id;');
      t.check('The folder comes before the favorites', (await rows())[0] === 'f:' + space, JSON.stringify(await rows()));
      // The arrow beside Add to Favorites: add this article straight into the folder.
      await t.js('document.querySelector("#fpane .addto").click();');
      t.check('The arrow beside Add offers the folders', await t.waitFor('[...document.querySelectorAll(".menu.ctx .mi")].some((m) => m.textContent.trim() === "Space")', 2000));
      await t.js('[...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.trim() === "Space").click();');
      t.check('…and adds the article to that folder', await t.waitFor(`JSON.parse(localStorage.getItem("e2k.favorites"))[0].items.some((n) => n.title === "Europa (moon)")`, 2000));
      t.check('The article’s Add to Favorites button says it’s in Favorites', await t.js('return [...document.querySelectorAll(".band .bbtn")].some((b) => b.textContent === "In Favorites");'));
      // Right-click › Move To… a favorite into the folder.
      const ctx = async (key) => t.js(`const r = [...document.querySelectorAll("#fpane [data-key]")].find((x) => x.dataset.key === ${JSON.stringify(key)}); const b = r.getBoundingClientRect();
        r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5, button: 2 })); return true;`);
      const pick = (label) => t.js(`const m = [...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.trim().replace(/\\s+/g, ' ').startsWith(${JSON.stringify(label)})); if (m) m.click(); return !!m;`);
      await ctx('a:Moon');
      t.check('A favorite’s right-click menu offers Move To…', await pick('Move To…'));
      t.check('…which lists the folders', await t.waitFor('[...document.querySelectorAll(".menu.ctx .mi")].some((m) => m.textContent.trim() === "Space")', 2000));
      await pick('Space');
      t.check('…and moves it there', await t.waitFor(`JSON.parse(localStorage.getItem("e2k.favorites"))[0].items.map((n) => n.title).join() === "Europa (moon),Moon"`, 2000),
        await t.js('return localStorage.getItem("e2k.favorites");'));
      t.check('The folder shows how many favorites it holds', await t.js('return document.querySelector("#fpane .fold .c").textContent === "2";'));
      // A folder inside it, then the third level is the deepest.
      await ctx('f:' + space);
      await pick('New Folder Inside');
      await t.waitFor('document.activeElement?.matches("#fpane input.ren")', 2000);
      await t.js('document.activeElement.value = "Moons";');
      await t.key('Enter');
      const moons = await t.js('return JSON.parse(localStorage.getItem("e2k.favorites"))[0].items.find((n) => n.items)?.id;');
      t.check('A folder can hold folders', !!moons && await t.waitFor('[...document.querySelectorAll("#fpane .fold .t")].map((x) => x.textContent).join() === "Space,Moons"', 2000));
      await ctx('f:' + moons);
      await pick('New Folder Inside');
      await t.waitFor('document.activeElement?.matches("#fpane input.ren")', 2000);
      await t.key('Enter');
      const third = await t.js('return JSON.parse(localStorage.getItem("e2k.favorites"))[0].items[0].items.find((n) => n.items)?.id;');
      await ctx('f:' + third);
      t.check('Three levels is the deepest: no New Folder Inside on the third', await t.js('return [...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.includes("New Folder Inside"))?.classList.contains("disabled");'));
      await t.key('Escape');
      // Closing a folder hides what's in it, and is remembered.
      await t.js(`[...document.querySelectorAll("#fpane .fold")].find((f) => f.dataset.key === "f:${space}").click();`);
      t.check('Clicking a folder closes it', await t.waitFor('!document.querySelector("#fpane [data-key=\'a:Moon\']") && document.querySelector("#fpane .fold").getAttribute("aria-expanded") === "false"', 2000));
      // Search: matches in closed folders too, under their folder's name, with the words marked.
      await t.js('const i = document.querySelector("#fpane .pfind input"); i.focus(); i.value = "moon"; i.dispatchEvent(new Event("input"));');
      const s = await t.js('return { text: document.querySelector("#fpane .fb").innerText, marks: document.querySelectorAll("#fpane .fb mark").length };');
      t.check('Searching finds favorites in folders, under the folder’s name', /Favorites\s*2 found/.test(s.text) && /Space\s*\n\s*Europa \(moon\)\s*\n\s*Moon/.test(s.text) && s.marks >= 3, JSON.stringify(s));
      t.check('…and in Recently viewed', /Recently viewed\s*1 found/.test(s.text), s.text);
      await t.shot('search');
      await t.js('const i = document.querySelector("#fpane .pfind input"); i.value = ""; i.dispatchEvent(new Event("input"));');
      // Ctrl+D removes and adds the article on screen.
      await t.command('Remove from Favorites', 'd');
      t.check('Ctrl+D removes the article on screen from Favorites', await t.waitFor('!JSON.stringify(JSON.parse(localStorage.getItem("e2k.favorites"))).includes("Europa (moon)")', 2000));
      await t.command('Add to Favorites', 'd');
      t.check('…and adds it again, at the top level below the folders', await t.waitFor('JSON.parse(localStorage.getItem("e2k.favorites"))[1]?.title === "Europa (moon)"', 2000),
        await t.js('return localStorage.getItem("e2k.favorites");'));
      await t.shot('folders');
      t.check('No serious accessibility problems in the pane', !(await t.axe()).some((v) => /#fpane/.test(v)), JSON.stringify(await t.axe()));
      // Deleting a folder with favorites in it asks first.
      await ctx('f:' + space);
      await pick('Delete Folder');
      t.check('Deleting a folder with favorites asks first, saying they go too', await t.waitFor('/The favorite in it will be removed/.test(document.querySelector(".overlay .dialog")?.innerText || "")', 2000),
        await t.js('return document.querySelector(".overlay .dialog")?.innerText || "";'));
      await t.js('[...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "Delete Folder").click();');
      t.check('…and removes it', await t.waitFor('JSON.stringify(JSON.parse(localStorage.getItem("e2k.favorites")).map((n) => n.title || n.folder)) === JSON.stringify(["Europa (moon)", "Ray Charles"])', 2000),
        await t.js('return localStorage.getItem("e2k.favorites");'));
    },
  },
  {
    name: 'my-articles-close-pin', group: 'My Articles', title: 'My Articles pane: a click outside closes it; pinned, it sits beside the page and stays open; its width can be dragged',
    route: 'home',
    async run(t) {
      await t.js('E2K.openArticle("Europa (moon)");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Europa (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 40000);
      const open = () => t.js('return !document.getElementById("fpane").hidden;');
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      t.check('The toolbar button opens the pane', await t.waitFor('!document.getElementById("fpane").hidden', 2000));
      t.check('…with the keyboard focus in its search box', await t.js('return document.activeElement === document.querySelector("#fpane .pfind input");'));
      const fb = await t.js('const r = document.querySelector("#fpane .fb").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };');
      await t.click(fb.x, fb.y);
      t.check('A click inside it doesn’t close it', await open());
      const page = await t.js('const r = document.querySelector(".content.article").getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + 200 };');
      await t.click(page.x, page.y);
      t.check('A click on the page closes it', !(await open()));
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      await t.waitFor('!document.getElementById("fpane").hidden', 2000);
      await t.key('Escape');
      t.check('Escape closes it', !(await open()));
      t.check('…and the focus goes back where it was', (await t.focused()).where !== 'none' && !(await t.js('return document.getElementById("fpane").contains(document.activeElement);')));
      // Pinned: beside the page, not over it.
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      await t.waitFor('!document.getElementById("fpane").hidden', 2000);
      await t.js('document.querySelector("#fpane .pin").click();');
      const side = await t.js('const p = document.getElementById("fpane").getBoundingClientRect(), v = document.getElementById("view").getBoundingClientRect(); return { pane: Math.round(p.right), view: Math.round(v.left), pressed: document.querySelector("#fpane .pin").getAttribute("aria-pressed") };');
      t.check('Pinned, the page moves over beside it', Math.abs(side.view - side.pane) <= 2 && side.pressed === 'true', JSON.stringify(side));
      const page2 = await t.js('const r = document.querySelector(".content.article").getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + 200 };');
      await t.click(page2.x, page2.y);
      t.check('…and a click on the page leaves it open', await open());
      await t.key('Escape');
      t.check('…and so does Escape', await open());
      await t.shot('pinned');
      // Its edge drags wider, within limits, and is remembered.
      const g = await t.js('const r = document.querySelector("#fpane .fgrip").getBoundingClientRect(); return { x: r.left + 3, y: r.top + 300 };');
      await t.js(`const g = document.querySelector("#fpane .fgrip");
        g.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: ${g.x}, clientY: ${g.y}, button: 0 }));
        dispatchEvent(new MouseEvent('mousemove', { clientX: ${g.x + 90}, clientY: ${g.y} }));
        dispatchEvent(new MouseEvent('mouseup', { clientX: ${g.x + 90}, clientY: ${g.y} }));`);
      const w = await t.js('return { w: Math.round(document.getElementById("fpane").getBoundingClientRect().width), saved: localStorage.getItem("e2k.paneWidth") };');
      t.check('Dragging its edge makes it wider (and it’s remembered)', Math.abs(w.w - 340) <= 2 && w.saved === '340', JSON.stringify(w));
      await t.js(`const g = document.querySelector("#fpane .fgrip");
        g.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 340, clientY: 300, button: 0 }));
        dispatchEvent(new MouseEvent('mousemove', { clientX: 900, clientY: 300 }));
        dispatchEvent(new MouseEvent('mouseup', { clientX: 900, clientY: 300 }));`);
      t.check('…up to 480 pixels', await t.js('return Math.round(document.getElementById("fpane").getBoundingClientRect().width) === 480;'));
      // The pane, pinned, stays pinned the next time.
      await t.js('location.reload();');
      await t.waitFor('document.querySelector(".tbtn[data-cmd=favpane]")', 20000);
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      t.check('Pinned is remembered', await t.waitFor('!document.getElementById("fpane").hidden && document.querySelector(".stage").classList.contains("pinned") && Math.round(document.getElementById("fpane").getBoundingClientRect().width) === 480', 3000));
      await t.js('document.querySelector("#fpane .pin").click();');
      t.check('Unpinned, the page is under it again', await t.js('return !document.querySelector(".stage").classList.contains("pinned") && Math.round(document.getElementById("view").getBoundingClientRect().left) === 0;'));
    },
  },
  {
    name: 'my-articles-downloads', group: 'My Articles', title: 'My Articles pane: each favorite’s download state (download it from there), Downloaded, Download all, and Recently viewed’s ✕ and Clear all',
    route: 'home',
    async run(t) {
      await t.js(`localStorage.setItem('e2k.favorites', JSON.stringify([{ folder: 'Moons', id: 'm1', open: true, items: [{ title: 'Deimos (moon)' }, { title: 'Phobos (moon)' }] }, { title: 'Callisto (moon)' }]));
        localStorage.setItem('e2k.recent', JSON.stringify(['Jupiter', 'Saturn']));`);
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      await t.waitFor('document.querySelector("#fpane [data-key=\'a:Deimos (moon)\'] .mark")', 5000);
      t.check('Download all is offered while some favorites aren’t downloaded', await t.js('return [...document.querySelectorAll("#fpane .newf")].some((b) => b.textContent === "Download all");'));
      await t.js('document.querySelector("#fpane [data-key=\'a:Deimos (moon)\'] button.mark").click();');
      t.check('A favorite’s download button downloads it, showing a ring meanwhile, then the check', await t.waitFor('document.querySelector("#fpane [data-key=\'a:Deimos (moon)\'] .mark.done")', 60000));
      t.check('It’s listed under Downloaded', await t.waitFor('document.querySelector("#fpane [data-key=\'d:Deimos (moon)\']")', 5000));
      t.check('…with the space downloads use', await t.js('return /Downloaded\\s*[\\d.]+ (MB|GB)/.test(document.querySelector("#fpane .fb").innerText);'));
      // Download Folder…: the confirmation, with the count, the size, and the free space.
      await t.js(`const r = document.querySelector("#fpane [data-key='f:m1']"); const b = r.getBoundingClientRect();
        r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5, button: 2 }));
        [...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.startsWith("Download Folder")).click();`);
      await t.waitFor('document.querySelector(".overlay .dialog.dlall")', 5000);
      const d = await t.js('return document.querySelector(".overlay .dialog.dlall")?.innerText || "";');
      t.check('Download Folder… asks first, with how many, about how big, and the free space', /1 of the 2 favorites in it isn’t downloaded yet/.test(d || '') && /Download size\s*About/.test(d) && /Free space on this drive/.test(d) && /Download 1 Article/.test(d), d);
      await t.shot('download-folder');
      await t.js('[...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "Download 1 Article").click();');
      t.check('…then downloads it in the background, with the status bar telling how far along', await t.waitFor('/Downloading articles: 1 of 1/.test(document.getElementById("status").textContent)', 5000)
        && await t.waitFor('document.querySelector("#fpane [data-key=\'a:Phobos (moon)\'] .mark.done") && /Downloaded 1 article/.test(document.getElementById("status").textContent)', 90000),
        await t.js('return document.getElementById("status").textContent;'));
      // Recently viewed: ✕ removes one; Clear all asks, then clears.
      await t.js('document.querySelector("#fpane [data-key=\'r:Saturn\'] .rx").click();');
      t.check('✕ removes an article from Recently viewed (and History)', await t.waitFor('!document.querySelector("#fpane [data-key=\'r:Saturn\']") && JSON.parse(localStorage.getItem("e2k.history")).map((e) => e.t).join() === "Jupiter"', 2000),
        await t.js('return localStorage.getItem("e2k.history");'));
      await t.js('[...document.querySelectorAll("#fpane .newf")].find((b) => b.textContent === "Clear all").click();');
      t.check('Clear all asks first: the last hour, today, or everything', await t.waitFor('/Clear your history/.test(document.querySelector(".overlay .dialog")?.innerText || "") && document.querySelectorAll(".overlay input[name=clearh]").length === 3', 2000));
      await t.js('document.querySelector(".overlay input[value=all]").click(); [...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "Clear History").click();');
      t.check('…then clears the list', await t.waitFor('localStorage.getItem("e2k.history") === "[]" && !document.querySelector("#fpane [data-key^=\'r:\']")', 2000));
      // Delete Download from the right-click menu.
      await t.js(`const r = document.querySelector("#fpane [data-key='d:Deimos (moon)']"); const b = r.getBoundingClientRect();
        r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5, button: 2 }));
        [...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.startsWith("Delete Download")).click();`);
      t.check('Delete Download removes the copy; the favorite gets its download button back', await t.waitFor('!document.querySelector("#fpane [data-key=\'d:Deimos (moon)\']") && document.querySelector("#fpane [data-key=\'a:Deimos (moon)\'] button.mark.get")', 5000));
      for (const x of ['Deimos (moon)', 'Phobos (moon)']) await t.js(`await window.e2k.saved.remove(${JSON.stringify(x)}); return true;`);
    },
  },
  {
    name: 'my-articles-show-drag', group: 'My Articles', title: 'Show in My Articles (the pane’s right-click menu) opens the page at the row, lit; dragging ticked rows moves them all',
    route: 'home',
    async run(t) {
      await t.js(`localStorage.setItem('e2k.favorites', JSON.stringify([{ folder: 'Space', id: 'sp', open: true, items: [{ title: 'Saturn' }, { title: 'Mars' }] },
        { folder: 'Moons', id: 'mo', open: true, items: [] }, { title: 'Moon' }, { title: 'Io (moon)' }, { title: 'Europa (moon)' }]));`);
      t.win.webContents.reload();
      await t.waitFor('document.querySelector(".home")', 15000);
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      await t.waitFor('document.querySelector("#fpane [data-key=\'a:Mars\']")', 5000);
      const ctx = (key) => `const r = document.querySelector("#fpane [data-key='${key}']"); const b = r.getBoundingClientRect();
        r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5, button: 2 }));
        return [...document.querySelectorAll(".menu.ctx .mi")].map((m) => m.textContent.trim());`;
      const items = await t.js(ctx('a:Mars'));
      t.check('A favorite’s right-click menu has Show in My Articles', items.some((x) => x.startsWith('Show in My Articles')), JSON.stringify(items));
      await t.js('[...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.startsWith("Show in My Articles")).click();');
      t.check('…which opens its folder on the page, with the row lit and focused, and the pane closed', await t.waitFor(`document.querySelector(".myart .mhead b")?.textContent === "Space" && document.querySelector(".myart .mrow.shown[data-key='a:Mars']")
        && document.activeElement?.closest(".mrow")?.dataset.key === "a:Mars" && document.getElementById("fpane").hidden`, 6000),
        await t.js('return JSON.stringify({ h1: document.querySelector(".myart .band h1")?.textContent, head: document.querySelector(".myart .mhead b")?.textContent, shown: !!document.querySelector(".myart .mrow.shown"), focus: document.activeElement?.outerHTML.slice(0, 80), pane: document.getElementById("fpane").hidden });'));
      await t.sleep(300);
      await t.shot('show-in-my-articles');
      // A folder goes to the folder itself.
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      await t.waitFor('document.querySelector("#fpane [data-key=\'f:mo\']")', 5000);
      await t.js(ctx('f:mo'));
      await t.js('[...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.startsWith("Show in My Articles")).click();');
      t.check('A folder’s Show in My Articles opens that folder', await t.waitFor('document.querySelector(".myart .mhead b")?.textContent === "Moons"', 6000));
      // Dragging several ticked rows onto a folder moves them all.
      await t.js('E2K.go("myarticles/favorites/loose");');
      await t.waitFor('document.querySelector(".myart .mrow[data-key=\'a:Io (moon)\']")', 6000);
      await t.js(`for (const k of ['a:Io (moon)', 'a:Europa (moon)']) document.querySelector('.myart .mrow[data-key="' + k + '"] input[type=checkbox]').click();`);
      const moved = await t.js(`const dt = new DataTransfer();
        const from = document.querySelector('.myart .mrow[data-key="a:Io (moon)"]');
        const to = [...document.querySelectorAll('.myart .rail .mfold')].find((x) => x.textContent.includes('Moons'));
        from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const text = dt.getData('text/plain');
        to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
        return text;`);
      t.check('Dragging a ticked row carries all the ticked rows', moved === 'Io (moon)\nEuropa (moon)', JSON.stringify(moved));
      t.check('…and dropping them on a folder moves them all there', await t.waitFor(`JSON.parse(localStorage.getItem("e2k.favorites")).find((n) => n.id === "mo").items.map((n) => n.title).join() === "Io (moon),Europa (moon)"`, 3000),
        await t.js('return localStorage.getItem("e2k.favorites");'));
      t.check('…saying so in the status bar, with the selection cleared', await t.waitFor('/Moved 2 articles to the folder “Moons”/.test(document.getElementById("status").textContent) && !document.querySelector(".myart .msel")', 3000),
        await t.js('return document.getElementById("status").textContent;'));
      t.check('Moon is the only favorite left outside a folder', await t.js('return JSON.parse(localStorage.getItem("e2k.favorites")).filter((n) => n.title).map((n) => n.title).join() === "Moon";'));
    },
  },
  {
    name: 'my-articles-page', group: 'My Articles', title: 'My Articles page: Favorites with its folders, the selection bar (Move to…, Remove), and the toolbar’s Manage menu',
    route: 'home',
    async run(t) {
      await t.js(`localStorage.setItem('e2k.favorites', JSON.stringify([{ folder: 'Space', id: 'sp', open: true, items: [{ title: 'Saturn' }, { title: 'Mars' }] }, { title: 'Moon' }]));`);
      // The toolbar's arrow: Manage.
      await t.js('document.querySelector(".tbtn[data-cmd=manage]").click();');
      t.check('The arrow beside My Articles opens Manage: Favorites, Downloaded Articles, History',
        await t.waitFor('[...document.querySelectorAll(".menu.manage .mi")].map((m) => m.firstChild.textContent).join("|") === "Favorites…|Downloaded Articles…|History…"', 2000));
      await t.shot('manage-menu');
      await t.js('[...document.querySelectorAll(".menu.manage .mi")][0].click();');
      t.check('Favorites… opens the page', await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "Favorites"', 5000));
      t.check('…with the location bar at My Articles › Favorites', await t.js('return /My Articles\\s*›\\s*Favorites$/.test(document.getElementById("crumbs").innerText.trim());'),
        await t.js('return document.getElementById("crumbs").innerText;'));
      t.check('The rail lists the views with counts, and the folders', await t.js(`const r = document.querySelector(".myart .rail").innerText;
        return /Favorites\\s*3/.test(r) && /All favorites\\s*3/.test(r) && /Space\\s*2/.test(r) && /Not in a folder\\s*1/.test(r);`), await t.js('return document.querySelector(".myart .rail").innerText;'));
      t.check('All favorites lists every favorite, with its folder', await t.js(`return [...document.querySelectorAll(".myart .mrow .mlink")].map((b) => b.textContent).join() === "Saturn,Mars,Moon"
        && /Space/.test(document.querySelector('.myart .mrow[data-title="Saturn"] .mwhere')?.textContent || "");`));
      t.check('Pictures and descriptions are filled in', await t.waitFor('document.querySelectorAll(".myart .mrow .th:not(.ph)").length === 3 && [...document.querySelectorAll(".myart .mrow .md")].every((d) => d.textContent)', 20000));
      // A folder from the rail.
      await t.js('[...document.querySelectorAll(".myart .rail .mfold")].find((b) => b.textContent.includes("Space")).click();');
      t.check('A folder in the rail shows what’s in it', await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "Space" && document.querySelectorAll(".myart .mrow").length === 2', 5000));
      t.check('…and the location bar adds it', await t.js('return /Favorites\\s*›\\s*Space/.test(document.getElementById("crumbs").innerText);'), await t.js('return document.getElementById("crumbs").innerText;'));
      // Select both, then Move to… the top level.
      await t.js('document.querySelectorAll(".myart .mrow .chk input").forEach((c) => c.click());');
      t.check('Ticking keeps the keyboard where it was (the list isn’t redrawn)', await t.js('return document.querySelectorAll(".myart .mrow.sel").length === 2;'));
      t.check('Ticking rows shows the selection bar', await t.waitFor('/2 selected/.test(document.querySelector(".myart .msel")?.innerText || "")', 2000));
      await t.sleep(1000);
      await t.shot('selected');
      await t.js('[...document.querySelectorAll(".myart .msel .go")].find((b) => b.textContent === "Move to…").click();');
      await t.waitFor('document.querySelector(".menu.ctx .mi")', 2000);
      await t.js('[...document.querySelectorAll(".menu.ctx .mi")].find((m) => m.textContent.trim() === "Favorites (no folder)").click();');
      t.check('Move to… moves them', await t.waitFor(`(() => { const f = JSON.parse(localStorage.getItem("e2k.favorites")); return f[0].items.length === 0 && f.filter((n) => n.title).length === 3; })()`, 2000),
        await t.js('return localStorage.getItem("e2k.favorites");'));
      t.check('…and the folder’s page updates', await t.waitFor('!document.querySelector(".myart .mrow") && /empty/.test(document.querySelector(".myart .mempty")?.textContent || "")', 2000));
      // ✕ removes one; New Folder in the band.
      await t.js('[...document.querySelectorAll(".myart .rail .mfold")].find((b) => b.textContent.includes("Not in a folder")).click();');
      await t.waitFor('document.querySelectorAll(".myart .mrow").length === 3', 3000);
      await t.js('document.querySelector(\'.myart .mrow[data-title="Moon"] .rx\').click();');
      t.check('✕ removes a favorite', await t.waitFor('!document.querySelector(\'.myart .mrow[data-title="Moon"]\') && !localStorage.getItem("e2k.favorites").includes("Moon")', 2000));
      await t.js('[...document.querySelectorAll(".myart .band .bbtn")].find((b) => b.textContent === "New Folder").click();');
      t.check('New Folder makes one, named in place', await t.waitFor('document.activeElement?.matches(".myart input.ren")', 2000));
      await t.js('document.activeElement.value = "Planets";');
      await t.key('Enter');
      t.check('…which appears in the rail', await t.waitFor('[...document.querySelectorAll(".myart .rail .mfold .t")].some((x) => x.textContent === "Planets")', 2000));
      // Search
      await t.js('const i = document.querySelector(".myart .msearch"); i.value = "sat"; i.dispatchEvent(new Event("input"));');
      t.check('Search finds favorites', await t.waitFor('[...document.querySelectorAll(".myart .mrow .mlink")].map((b) => b.textContent).join() === "Saturn"', 2000));
      await t.sleep(800);
      const axePage = await t.axe();
      t.check('No serious accessibility problems on the page', !axePage.length, JSON.stringify(axePage));
      await t.command('Manage Favorites…', 'b');
      t.check('Ctrl+B opens it too', await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "Favorites"', 3000));
    },
  },
  {
    name: 'my-articles-history', group: 'My Articles', title: 'History: every article read, by day with times; ✕, Clear History (last hour, today, everything), and Pause history',
    route: 'home',
    async run(t) {
      // 0.5's recently viewed (no times), then History as this version keeps it.
      await t.js(`localStorage.setItem('e2k.recent', JSON.stringify(['Moon', 'Mars']));`);
      await t.js('E2K.openArticle("Europa (moon)");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Europa (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 40000);
      const hist = await t.js('return JSON.parse(localStorage.getItem("e2k.history"));');
      t.check('0.5’s recently viewed carries into History, the article just read on top', hist.map((e) => e.t).join() === 'Europa (moon),Moon,Mars' && hist[0].at > 0 && hist[1].at === 0, JSON.stringify(hist));
      // Days: today, yesterday, three days ago, and earlier.
      await t.js(`const now = Date.now(), d = new Date(); d.setHours(0, 0, 0, 0); const today = d.getTime();
        const h = JSON.parse(localStorage.getItem('e2k.history'));
        h.splice(1, 0, { t: 'Jupiter', at: now - 120000 }, { t: 'Saturn', at: today - 3600e3 }, { t: 'Venus', at: today - 3 * 864e5 + 3600e3 });
        localStorage.setItem('e2k.history', JSON.stringify(h));`);
      await t.command('History…', 'y');
      t.check('Ctrl+Y opens History', await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "History"', 5000));
      const days = await t.js('return [...document.querySelectorAll(".myart .mday b")].map((b) => b.textContent);');
      t.check('Grouped by day: Today, Yesterday, the weekday, Earlier', days.length === 4 && days[0] === 'Today' && days[1] === 'Yesterday' && /day, /.test(days[2]) && days[3] === 'Earlier', JSON.stringify(days));
      t.check('Each with the time it was read', await t.js('return /\\d:\\d\\d [AP]M/.test(document.querySelector(".myart .mrow .mtime").textContent);'));
      t.check('The rail says how many', await t.js('return /5\\s*articles this week/.test(document.querySelector(".myart .rail").innerText) || /4\\s*articles this week/.test(document.querySelector(".myart .rail").innerText);'),
        await t.js('return document.querySelector(".myart .rail").innerText;'));
      await t.sleep(1000);
      await t.shot('history');
      // ✕
      await t.js('document.querySelector(\'.myart .mrow[data-title="Venus"] .rx\').click();');
      t.check('✕ removes an article from History', await t.waitFor('!document.querySelector(\'.myart .mrow[data-title="Venus"]\') && !localStorage.getItem("e2k.history").includes("Venus")', 2000));
      // Clear History: the last hour only.
      await t.js('[...document.querySelectorAll(".myart .band .bbtn")].find((b) => b.textContent === "Clear History…").click();');
      await t.waitFor('document.querySelector(".overlay .dialog.clearh")', 2000);
      await t.js('[...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "Clear History").click();');
      t.check('Clear History › The last hour clears only that', await t.waitFor('JSON.parse(localStorage.getItem("e2k.history")).map((e) => e.t).join() === "Saturn,Moon,Mars"', 2000),
        await t.js('return localStorage.getItem("e2k.history");'));
      // Pause history: reading doesn't add to it.
      await t.js('[...document.querySelectorAll(".myart .rail .lnk")].find((b) => b.textContent === "Pause history").click();');
      t.check('Pause history says it’s paused', await t.waitFor('/History is paused/.test(document.querySelector(".myart .rail").innerText)', 2000));
      await t.js('E2K.openArticle("Callisto (moon)");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Callisto (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 40000);
      await t.sleep(1500);
      t.check('…and an article read meanwhile isn’t added', !(await t.js('return localStorage.getItem("e2k.history").includes("Callisto");')));
      await t.js('E2K.go("myarticles/history");');
      await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "History"', 5000);
      await t.js('[...document.querySelectorAll(".myart .rail .lnk")].find((b) => b.textContent === "Resume history").click();');
      await t.js('E2K.openArticle("Io (moon)");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Io (moon)"', 40000);
      t.check('Resumed, reading adds again', await t.waitFor('JSON.parse(localStorage.getItem("e2k.history"))[0]?.t === "Io (moon)"', 5000), await t.js('return localStorage.getItem("e2k.history");'));
    },
  },
  {
    name: 'download-category', group: 'Downloaded articles', title: 'Download a Category: the article’s categories with counts and sizes; a small one downloads as a group, into a Favorites folder, and is deleted as one',
    route: 'home',
    async run(t) {
      await t.js('E2K.openArticle("Europa (moon)");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Europa (moon)" && document.querySelectorAll(".content.article .text p").length > 3', 40000);
      await t.js('document.querySelector(".bsplit .darrow").click();');
      await t.waitFor('/Download a category/.test(document.querySelector(".rmenu")?.innerText || "")', 3000);
      await t.js('[...document.querySelectorAll(".rmenu .ri")].find((b) => /Download a category/.test(b.textContent)).click();');
      t.check('Download a category… lists the article’s categories, with how many articles and about how big', await t.waitFor('document.querySelectorAll(".dialog.savecat .scr").length >= 3', 20000)
        && await t.js('return [...document.querySelectorAll(".dialog.savecat .scr")].every((r) => /\\d article/.test(r.innerText));'),
        await t.js('return document.querySelector(".dialog.savecat")?.innerText || "";'));
      t.check('Big ones say only the 200 most read are downloaded, or that they’re too big', await t.js(`return [...document.querySelectorAll(".dialog.savecat .scr")].filter((r) => /([\\d,]+) article/.exec(r.innerText) && Number(/([\\d,]+) article/.exec(r.innerText)[1].replace(/,/g, "")) > 200)
        .every((r) => /200 most read|Too big/.test(r.innerText));`));
      // The smallest category with a few articles.
      const pick = await t.js(`const rows = [...document.querySelectorAll(".dialog.savecat .scr")].map((r) => ({ r, n: Number(/([\\d,]+) article/.exec(r.innerText)[1].replace(/,/g, "")) }));
        const c = rows.find((x) => x.n >= 2 && x.n <= 6); if (!c) return null; c.r.querySelector("input").click(); return { name: c.r.querySelector("b").textContent, n: c.n };`);
      t.check('A small category can be picked', !!pick, JSON.stringify(pick));
      if (!pick) return;
      t.check('The button says how many', await t.js(`return document.querySelector(".dialog.savecat .go.default").textContent === "Download ${pick.n} Articles";`),
        await t.js('return document.querySelector(".dialog.savecat .go.default").textContent;'));
      await t.js('document.querySelectorAll(".dialog.savecat .scopts input[type=checkbox]")[2].click();');
      t.check('Also add them to a Favorites folder: a new one named after the category', await t.js(`return document.querySelector(".dialog.savecat select").selectedOptions[0].textContent === "New folder “${pick.name}”";`));
      await t.sleep(900);
      await t.shot('category-dialog');
      await t.js('document.querySelector(".dialog.savecat .go.default").click();');
      t.check('The articles download one after another, the status bar telling how far along', await t.waitFor(`/Downloading “${pick.name}”: \\d+ of|^Downloaded \\d+ articles/.test(document.getElementById("status").textContent)`, 20000),
        await t.js('return document.getElementById("status").textContent;'));
      t.check('…until all are downloaded', await t.waitFor(`/^Downloaded \\d+ articles/.test(document.getElementById("status").textContent)`, 240000),
        await t.js('return document.getElementById("status").textContent;'));
      const cat = await t.js(`return JSON.parse(localStorage.getItem("e2k.dlCategories"))[0];`);
      t.check('The category is kept, with its articles', cat?.name === pick.name && cat.titles.length === pick.n, JSON.stringify(cat));
      t.check('…and they’re favorites in a folder named after it', await t.js(`const f = JSON.parse(localStorage.getItem("e2k.favorites")).find((n) => n.folder === ${JSON.stringify(pick.name)}); return !!f && f.items.length === ${pick.n};`));
      // The pane: the category as a group under Downloaded.
      await t.js('document.querySelector(".tbtn[data-cmd=favpane]").click();');
      t.check('The pane shows it under Downloaded as one group, with the count', await t.waitFor(`(() => { const g = [...document.querySelectorAll("#fpane .fold.grp")].find((b) => b.dataset.key === ${JSON.stringify('c:' + pick.name)}); return g && g.querySelector(".c").textContent === "${pick.n}"; })()`, 5000));
      await t.js(`[...document.querySelectorAll("#fpane .fold.grp")].find((b) => b.dataset.key === ${JSON.stringify('c:' + pick.name)}).click();`);
      t.check('…which opens to show its articles', await t.waitFor(`document.querySelectorAll("#fpane [data-key^='d:']").length >= ${pick.n}`, 2000));
      await t.sleep(900);
      await t.shot('pane-group');
      // The page: Categories in the rail.
      await t.js('E2K.go("myarticles/downloaded");');
      t.check('The Downloaded page lists it under Categories', await t.waitFor(`[...document.querySelectorAll(".myart .rail .mfold")].some((b) => b.textContent.includes(${JSON.stringify(pick.name)}))`, 5000));
      await t.js(`[...document.querySelectorAll(".myart .rail .mfold")].find((b) => b.textContent.includes(${JSON.stringify(pick.name)})).click();`);
      t.check('…and shows its articles', await t.waitFor(`document.querySelector(".myart .band h1")?.textContent === ${JSON.stringify(pick.name)} && document.querySelectorAll(".myart .mrow").length === ${pick.n}`, 5000));
      await t.js('document.querySelector(".myart .mcatdel").click();');
      t.check('Delete Downloads… asks first', await t.waitFor('/Delete the downloads of/.test(document.querySelector(".overlay .dialog")?.innerText || "")', 2000));
      await t.js('[...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "Delete Downloads").click();');
      t.check('…then deletes them all; the favorites stay', await t.waitFor(`(await window.e2k.saved.list()).length === 0`, 15000)
        && await t.js(`return JSON.parse(localStorage.getItem("e2k.favorites")).find((n) => n.folder === ${JSON.stringify(pick.name)})?.items.length === ${pick.n};`));
      // Over 200 articles: the 200 most read, from Wikipedia's page views.
      const views = await t.js('return await Wiki.pageviews(["Moon", "Io (moon)"]);');
      t.check('Page views can be read (for picking the 200 most read)', views.Moon > views['Io (moon)'] && views['Io (moon)'] > 0, JSON.stringify(views));
    },
  },
  {
    name: 'options-storage', group: 'Downloaded articles', title: 'Options › Storage: the space used and free, Show and Remove for downloads, and what a downloaded article brings (no sounds; spoken recordings)',
    route: 'home',
    async run(t) {
      const first = await t.js('return await window.e2k.saved.download("Deimos (moon)");');
      t.check('An article is downloaded to begin with', first?.ok, JSON.stringify(first));
      await t.js('E2KOptions.open(E2K, "Storage");');
      t.check('Options has a Storage tab', await t.waitFor('[...document.querySelectorAll(".options .otab.on")].some((b) => b.textContent === "Storage")', 3000));
      t.check('It shows the space downloaded articles use, and the free space', await t.waitFor('/Downloaded articles [\\d.]+ (MB|GB)/.test(document.querySelector(".ostore .slegend")?.innerText || "") && /Free on this drive/.test(document.querySelector(".ostore .slegend").innerText)', 5000),
        await t.js('return document.querySelector(".ostore")?.innerText || "";'));
      t.check('…and how many articles are downloaded', await t.js('return /1 article/.test(document.querySelectorAll(".ostore .srow")[1].innerText);'));
      const boxes = () => t.js('return [...document.querySelectorAll(".ostore .ocheck input")].map((i) => i.checked);');
      t.check('Sounds come with downloaded articles; videos and spoken recordings don’t', JSON.stringify(await boxes()) === '[true,false,false]', JSON.stringify(await boxes()));
      await t.sleep(600);
      await t.shot('storage');
      // No sounds.
      await t.js('document.querySelectorAll(".ostore .ocheck input")[0].click(); [...document.querySelectorAll(".options .df .go")].find((b) => b.textContent === "OK").click();');
      t.check('The choice is saved', await t.waitFor('localStorage.getItem("e2k.dlSounds") === "false"', 3000));
      await t.js('E2K.openArticle("Worcestershire sauce");');
      await t.waitFor('document.querySelector(".band h1")?.textContent === "Worcestershire sauce" && document.querySelector(".bsplit .dmain")?.title', 40000);
      t.check('The Download button says what comes', await t.js('return /with its pictures\\)/.test(document.querySelector(".bsplit .dmain")?.title || "");'),
        await t.js('return (document.querySelector(".band h1")?.textContent || "-") + " | " + (document.querySelector(".bsplit .dmain")?.title || "-") + " | " + !!document.querySelector(".overlay");'));
      await t.js('document.querySelector(".bsplit .dmain").click();');
      await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Downloaded"', 60000);
      const sauce = await t.js('return await window.e2k.saved.get("Worcestershire sauce");');
      t.check('Without sounds, an article’s pronunciation isn’t downloaded', sauce && sauce.sounds === 0 && sauce.noSounds && sauce.pictures > 0, JSON.stringify(sauce));
      // Sounds and spoken recordings.
      await t.js('localStorage.setItem("e2k.dlSounds", "true"); localStorage.setItem("e2k.dlSpoken", "true");');
      const whale = await t.js('return await new Promise((r) => { E2K.downloadTitle("Humpback whale").then(async () => r(await window.e2k.saved.get("Humpback whale"))); });');
      t.check('With spoken recordings, the article read aloud downloads too', whale && whale.spoken >= 1, JSON.stringify(whale));
      // Remove… everything.
      await t.js('E2KOptions.open(E2K, "Storage");');
      await t.waitFor('/3 articles/.test(document.querySelectorAll(".ostore .srow")[1]?.innerText || "")', 5000);
      await t.js('[...document.querySelectorAll(".ostore .srow .go")].find((b) => b.textContent === "Remove…").click();');
      t.check('Remove… asks first', await t.waitFor('/Remove all downloaded articles/.test([...document.querySelectorAll(".overlay .dialog")].pop()?.innerText || "")', 3000));
      await t.js('[...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "Remove All").click();');
      t.check('…then removes them all, and the tab updates', await t.waitFor('(await window.e2k.saved.list()).length === 0 && /None yet/.test(document.querySelectorAll(".ostore .srow")[1]?.innerText || "")', 15000));
      // Privacy: History.
      await t.js('[...document.querySelectorAll(".options .otab")].find((b) => b.textContent === "Privacy").click();');
      t.check('Privacy’s History says how many articles it holds', await t.js('return /\\d+ articles? in your history/.test(document.querySelector(".options .obody").innerText);'),
        await t.js('return document.querySelector(".options .obody").innerText;'));
    },
  },
  {
    name: 'home-offline-downloads', group: 'Downloaded articles', title: 'Offline, Home shows one of your downloaded articles in place of today’s discovery, with a link to them all',
    route: 'home',
    async run(t) {
      for (const x of ['Deimos (moon)', 'Phobos (moon)']) await t.js(`return (await window.e2k.saved.download(${JSON.stringify(x)})).ok;`);
      await t.command('Offline Mode', 'O', { ctrlKey: true, shiftKey: true });
      await t.js('E2K.go("home");');
      t.check('Offline, Home’s panel is “From your downloaded articles”', await t.waitFor('document.querySelector(".home .disc h3")?.textContent === "From your downloaded articles"', 15000),
        await t.js('return document.querySelector(".home .disc")?.innerText || "";'));
      t.check('…with one of them, its picture and its opening', await t.waitFor('/^(Deimos|Phobos) \\(moon\\)$/.test(document.querySelector(".home .disc .row b").textContent) && document.querySelector(".home .disc .row p").textContent.length > 40', 5000));
      t.check('…and a link to them all', await t.js('return document.querySelector(".home .disc .savedlink")?.textContent === "All 2 downloaded articles ›";'));
      await t.sleep(800);
      await t.shot('home-offline');
      const title = await t.js('return document.querySelector(".home .disc .row b").textContent;');
      await t.js('[...document.querySelectorAll(".home .disc .more")].find((b) => b.textContent === "Read it ›").click();');
      t.check('Read it › opens it (from its copy)', await t.waitFor(`document.querySelector(".band h1")?.textContent === ${JSON.stringify(title)}`, 15000));
      await t.js('E2K.go("home");');
      await t.waitFor('document.querySelector(".home .disc .savedlink:not([hidden])")', 15000);
      await t.js('document.querySelector(".home .disc .savedlink").click();');
      t.check('The link opens the Downloaded page', await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "Downloaded"', 5000));
      await t.command('Offline Mode', 'O', { ctrlKey: true, shiftKey: true });
      for (const x of ['Deimos (moon)', 'Phobos (moon)']) await t.js(`await window.e2k.saved.remove(${JSON.stringify(x)}); return true;`);
    },
  },
  {
    name: 'menu-submenus', group: 'My Articles', title: 'The Favorites menu: Manage ▸ and each folder ▸ open as submenus, by mouse and by keyboard',
    route: 'home', only: 'win32',
    async run(t) {
      await t.js(`localStorage.setItem('e2k.favorites', JSON.stringify([{ folder: 'Space', id: 'sp', open: true, items: [{ title: 'Moon' }, { folder: 'Moons', id: 'mo', items: [{ title: 'Io (moon)' }] }] }, { title: 'Saturn' }]));`);
      const openFav = () => t.js(`const m = [...document.querySelectorAll("#menubar .m")].find((x) => x.firstChild.textContent === "Favorites");
        m.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); return true;`);
      const items = (sel = '#menubar .menu') => t.js(`const b = document.querySelector(${JSON.stringify(sel)}); return b ? [...b.children].filter((c) => c.classList.contains("mi")).map((c) => c.firstChild.textContent + (c.classList.contains("sub") ? " ▸" : "")) : null;`);
      await openFav();
      const top = await items();
      t.check('The Favorites menu: My Articles, Add to Favorites, Manage ▸, then the folders ▸ and favorites', JSON.stringify(top) === JSON.stringify(['My Articles', 'Add to Favorites', 'Manage ▸', 'Space ▸', 'Saturn']), JSON.stringify(top));
      // The mouse: hovering Manage opens it.
      const r = await t.js('const m = [...document.querySelectorAll("#menubar .menu > .mi")].find((x) => x.firstChild.textContent === "Manage"); const b = m.getBoundingClientRect(); return { x: b.left + 30, y: b.top + b.height / 2 };');
      await t.hover(r.x, r.y);
      await t.hover(r.x + 4, r.y);
      t.check('Hovering Manage opens its submenu', await t.waitFor('[...(document.querySelector("#menubar .menu .subm")?.children || [])].map((c) => c.firstChild.textContent).join("|") === "Favorites…|Downloaded Articles…|History…"', 2000));
      await t.shot('manage-submenu');
      await t.js('[...document.querySelectorAll("#menubar .subm .mi")].find((m) => m.firstChild.textContent === "History…").click();');
      t.check('…and its History… opens History', await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "History"', 5000));
      // The keyboard: F10, to Favorites, down to Space, right into it, down to Moons, right into that, Enter.
      await t.key('F10');
      for (let i = 0; i < 4; i++) await t.key('Right');
      await t.key('Down');
      for (let i = 0; i < 3; i++) await t.key('Down');
      t.check('The arrows reach a folder', (await t.focused()).text.startsWith('Space'), JSON.stringify(await t.focused()));
      await t.key('Right');
      t.check('→ opens it, on its first item', (await t.focused()).text === 'Moon', JSON.stringify(await t.focused()));
      await t.key('Left');
      t.check('← closes it, back on the folder', (await t.focused()).text.startsWith('Space') && !(await t.js('return !!document.querySelector("#menubar .subm");')), JSON.stringify(await t.focused()));
      await t.key('Right');
      await t.key('Down');
      await t.key('Right');
      t.check('A folder inside a folder opens the same way', (await t.focused()).text === 'Io (moon)', JSON.stringify(await t.focused()));
      await t.key('Enter');
      t.check('Enter opens the favorite', await t.waitFor('document.querySelector(".band h1")?.textContent === "Io (moon)"', 30000));
      t.check('…and the menus close', !(await t.js('return !!document.querySelector("#menubar .menu");')));
    },
  },
  {
    name: 'download-sounds', group: 'Downloaded articles', title: 'A downloaded article’s sounds and pronunciation play offline; a recording of the whole article read aloud isn’t downloaded',
    route: 'home',
    async run(t) {
      // Humpback whale: a whale's song, and a recording of the article read aloud. Worcestershire sauce: how it's said.
      const whale = await t.js('return await window.e2k.saved.download("Humpback whale");');
      t.check('Humpback whale downloads with its sound', whale?.ok && whale.entry.sounds >= 1, JSON.stringify(whale));
      const sauce = await t.js('return await window.e2k.saved.download("Worcestershire sauce");');
      t.check('Worcestershire sauce downloads with its pronunciation', sauce?.ok && sauce.entry.sounds >= 1, JSON.stringify(sauce));
      const media = await t.js(`const m = await fetch("e2k-saved://a/${whale?.entry?.key}/media.json").then((r) => r.json());
        return m.items.filter((i) => i.type === 'audio').map((i) => ({ title: i.title, kind: i.audio_type, url: i.info?.url || '', mime: i.info?.mime || '', dur: i.info?.duration || 0 }));`);
      const song = media.find((m) => m.kind !== 'spoken'), read = media.find((m) => m.kind === 'spoken');
      t.check('The sound’s details are kept with it (a downloaded MP3, its length)', song && song.url.startsWith('e2k-saved:') && song.mime === 'audio/mpeg' && song.dur > 10, JSON.stringify(media));
      t.check('The article read aloud isn’t downloaded', read && !read.url, JSON.stringify(read));

      await t.js('window.e2k.net.setOffline(true); E2K.updateNet();');
      const count = await t.countNetwork();
      const plays = (sel) => t.js(`const a = document.querySelector(${JSON.stringify(sel)});
        if (!a) return { found: false };
        const src = a.currentSrc || a.querySelector('source')?.src || a.src;
        a.preload = 'auto'; a.load();
        const ok = await new Promise((r) => { a.addEventListener('loadedmetadata', () => r(true), { once: true }); a.addEventListener('error', () => r(false), { once: true }); setTimeout(() => r(false), 8000); });
        return { found: true, src: (a.currentSrc || src).slice(0, 60), ok, duration: Math.round(a.duration || 0) };`);
      await t.js('E2K.openArticle("Humpback whale");');
      t.check('In Offline mode Humpback whale opens with its sound player', await t.waitFor('document.querySelector(".band h1")?.textContent === "Humpback whale" && document.querySelector(".content.article .aud audio")', 20000),
        await t.js('return document.querySelector(".errbox")?.innerText || "";'));
      const p = await plays('.content.article .aud audio');
      t.check('…and the sound plays from this computer', p.ok && p.src.startsWith('e2k-saved:') && p.duration > 10, JSON.stringify(p));
      t.check('The article’s Media list has the sound too (for the media viewer)', await t.waitFor('[...document.querySelectorAll("button, a")].some((b) => /^\\s*1 sound\\s*$/.test(b.textContent))', 8000),
        await t.js('return [...document.querySelectorAll("button, a")].map((b) => b.textContent.trim()).filter((x) => /^\\d+ (picture|video|sound)/.test(x)).join(", ");'));
      await t.js('[...document.querySelectorAll(".mbox button")].find((b) => /♪/.test(b.textContent))?.click();');
      const cov = await t.js(`await new Promise((r) => setTimeout(r, 1500)); const img = document.querySelector('.mview .mstage.audio.art img.cover');
        return { src: (img?.src || '').slice(0, 40), shown: img?.naturalWidth || 0 };`);
      t.check('In the viewer the sound shows the article’s picture, from the downloaded copy', cov.src.startsWith('e2k-saved:') && cov.shown > 0, JSON.stringify(cov));
      await t.js('document.querySelector(".mview")?.remove();');
      await t.shot('sound-offline');
      await t.js('E2K.openArticle("Worcestershire sauce");');
      t.check('Worcestershire sauce opens with its pronunciation button', await t.waitFor('document.querySelector(".band h1")?.textContent === "Worcestershire sauce" && document.querySelector(".pron audio")', 20000),
        await t.js('return document.querySelector(".errbox")?.innerText || document.querySelector(".band h1")?.textContent || "";'));
      const q = await plays('.pron audio');
      t.check('…and the pronunciation plays from this computer', q.ok && q.src.startsWith('e2k-saved:'), JSON.stringify(q));
      const net = count();
      t.check('Nothing came from the internet', net.n === 0, net.n ? `${net.n}: ${net.urls.join(' ')}` : '');
    },
  },
  {
    name: 'download-videos', group: 'Downloaded articles', title: 'An article downloads with its videos when asked (with their size first); they play offline; downloading again without them frees the space',
    route: 'home',
    async run(t) {
      await t.js('E2K.openArticle("Humpback whale");');
      t.check('The article opens', await t.waitFor('document.querySelector(".band h1")?.textContent === "Humpback whale" && document.querySelectorAll(".content.article .text p").length > 3', 40000));
      const menuText = 'return document.querySelector(".rmenu")?.innerText || "";';
      await t.js('document.querySelector(".bsplit .darrow").click();');
      t.check('The download choices offer its videos, with their size', await t.waitFor('/Download it with its videos too\\s+Its 2 videos, about [\\d.]+ MB more/.test(document.querySelector(".rmenu")?.innerText || "")', 15000), await t.js(menuText));
      await t.shot('videos-choice');
      await t.js('[...document.querySelectorAll(".rmenu .ri")].find((b) => /with its videos too/.test(b.textContent)).click();');
      t.check('…and it downloads with them', await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Downloaded"', 180000),
        await t.js('return document.querySelector(".bsplit .dmain")?.textContent || "";'));
      t.check('The status bar says so', /Downloaded “Humpback whale” with its videos \([\d.]+ MB\)/.test(await t.js('return document.getElementById("status").textContent;')),
        await t.js('return document.getElementById("status").textContent;'));
      const withV = await t.js('return await window.e2k.saved.get("Humpback whale");');
      t.check('The copy has both videos', withV && withV.videos === 2 && withV.withVideos && withV.videoSize > 500000, JSON.stringify(withV));

      await t.js('window.e2k.net.setOffline(true); E2K.updateNet();');
      const count = await t.countNetwork();
      await t.js('E2K.go("home"); setTimeout(() => E2K.openArticle("Humpback whale"), 300);');
      t.check('In Offline mode it opens with its videos’ still pictures', await t.waitFor('document.querySelector(".band h1")?.textContent === "Humpback whale" && [...document.querySelectorAll(".content.article .vthumb img")].length === 2', 20000)
        && await t.js('return [...document.querySelectorAll(".content.article .vthumb img")].every((i) => i.src.startsWith("e2k-saved:"));'),
        await t.js('return [...document.querySelectorAll(".content.article .vthumb img")].map((i) => i.src.slice(0, 50)).join(" ") || document.querySelector(".errbox")?.innerText || "";'));
      t.check('The article’s Media list has the videos', await t.waitFor('[...document.querySelectorAll("button, a")].some((b) => /^\\s*2 videos\\s*$/.test(b.textContent))', 8000),
        await t.js('return [...document.querySelectorAll("button, a")].map((b) => b.textContent.trim()).filter((x) => /^\\d+ (picture|video|sound)/.test(x)).join(", ");'));
      await t.js('document.querySelector(".content.article .vthumb").click();');
      t.check('A video opens in the viewer', await t.waitFor('document.querySelector(".mview video")', 8000));
      // It plays from this computer, and jumping ahead works (the copy is read a part at a time).
      const v = await t.js(`const v = document.querySelector('.mview video'); v.muted = true;
        const meta = v.readyState >= 1 || await new Promise((r) => { v.addEventListener('loadedmetadata', () => r(true), { once: true }); v.addEventListener('error', () => r(false), { once: true }); setTimeout(() => r(false), 10000); });
        if (!meta) return { src: v.currentSrc.slice(0, 50), ok: false, err: v.error?.code || 0 };
        // (Once some of it has loaded, as when a person jumps ahead: a jump in the instant it opens can land back at the start.)
        for (let i = 0; i < 50 && v.readyState < 3; i++) await new Promise((r) => setTimeout(r, 100));
        const to = v.duration / 2;
        const seeked = await new Promise((r) => { v.addEventListener('seeked', () => r(true), { once: true }); setTimeout(() => r(false), 8000); v.currentTime = to; });
        const frame = seeked && await new Promise((r) => { if (v.readyState >= 2) return r(true); v.addEventListener('loadeddata', () => r(true), { once: true }); setTimeout(() => r(v.readyState >= 2), 5000); });
        return { src: v.currentSrc.slice(0, 50), ok: true, duration: Math.round(v.duration), at: Math.round(v.currentTime), seeked, frame, height: v.videoHeight };`);
      t.check('…and plays from this computer, at 480p or less', v.ok && v.src.startsWith('e2k-saved:') && v.duration > 20 && v.height > 0 && v.height <= 480, JSON.stringify(v));
      t.check('…and jumping ahead works', v.seeked && v.frame && v.at >= v.duration / 2 - 1, JSON.stringify(v));
      await t.sleep(800);   // the viewer has faded in
      await t.shot('video-offline');
      const net = count();
      t.check('Nothing came from the internet', net.n === 0, net.n ? `${net.n}: ${net.urls.join(' ')}` : '');
      await t.key('Escape');
      await t.js('document.querySelector(".mview")?.remove();');

      // Online again: downloading again without the videos frees their space.
      await t.js('window.e2k.net.setOffline(false); E2K.updateNet();');
      await t.js('document.querySelector(".bsplit .darrow").click();');
      t.check('Once downloaded with them, the choices offer to download it again without them', await t.waitFor('/Download again without its videos\\s+Frees [\\d.]+ MB/.test(document.querySelector(".rmenu")?.innerText || "")', 5000)
        && !/Download again with its videos/.test(await t.js(menuText)), await t.js(menuText));
      await t.js('[...document.querySelectorAll(".rmenu .ri")].find((b) => /without its videos/.test(b.textContent)).click();');
      await t.waitFor('/Downloading/.test(document.querySelector(".bsplit .dmain")?.textContent || "")', 5000);
      t.check('…which does', await t.waitFor('document.querySelector(".bsplit .dmain")?.textContent === "Downloaded"', 120000));
      const without = await t.js('return await window.e2k.saved.get("Humpback whale");');
      t.check('…and the copy is smaller, with its pictures and sound but no videos', without && without.videos === 0 && !without.withVideos && without.sounds >= 1 && without.size < withV.size - withV.videoSize / 2,
        JSON.stringify({ before: withV?.size, after: without?.size, videos: without?.videos }));
      await t.js('document.querySelector(".bsplit .darrow").click();');
      t.check('…and offers its videos again', await t.waitFor('/Download again with its videos\\s+Its 2 videos/.test(document.querySelector(".rmenu")?.innerText || "")', 15000), await t.js(menuText));
    },
  },
  {
    name: 'sound-cover', group: 'Reading', title: 'A sound in the media viewer shows its article’s picture, like a record cover',
    route: 'home',
    async run(t) {
      await t.js('E2K.openArticle("Florence Nightingale");');
      t.check('The article opens with its sound in the Media list', await t.waitFor('document.querySelector(".band h1")?.textContent === "Florence Nightingale" && [...document.querySelectorAll(".mbox button")].some((b) => /♪/.test(b.textContent))', 40000));
      await t.js('[...document.querySelectorAll(".mbox button")].find((b) => /♪/.test(b.textContent)).click();');
      t.check('The sound opens in the viewer', await t.waitFor('document.querySelector(".mview .mstage.audio")', 8000));
      const cover = `const s = document.querySelector('.mview .mstage.audio'), img = s?.querySelector('img.cover');
        if (img && !img.complete) await new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 8000); });
        const lead = document.querySelector('.media .frame img');
        return { art: s?.classList.contains('art'), src: img?.src || '', shown: img?.naturalWidth || 0, alt: img?.alt, lead: lead?.src || '',
          wave: !!s?.querySelector('.wave'), label: s?.querySelector('.lbl')?.textContent || '' };`;
      const c = await t.js(cover);
      t.check('…with the article’s picture (her portrait), shown', c.art && c.shown > 200 && /Nightingale/i.test(decodeURIComponent(c.src)), JSON.stringify(c));
      t.check('…and the waveform and title under it (the picture is decoration: alt "")', c.wave && c.label && c.alt === '', JSON.stringify(c));
      // Opened from the Media list, it starts playing at once.
      t.check('It plays', await t.waitFor('document.querySelector(".mview .mstage.audio.playing")', 8000));
      await t.sleep(800);
      await t.shot('sound-cover');
      await t.js('document.querySelector(".mview")?.remove();');
    },
  },
  {
    name: 'viewer-portrait', group: 'Reading', title: 'In a tall window (a portrait monitor), the media viewer uses the height for pictures and sounds',
    route: 'home', size: '980x1742',
    async run(t) {
      // A screen shorter than the window asked for (the lab's Mac: 1080 pixels) can't make it portrait.
      const [cw, ch] = t.win.getContentSize();
      if (ch < 1600) return t.skip('The viewer in a portrait window', `this screen can't open a window that tall (got ${cw}×${ch} of 980×1742)`);
      await t.js('E2K.openArticle("Florence Nightingale");');
      t.check('The article opens', await t.waitFor('document.querySelector(".band h1")?.textContent === "Florence Nightingale" && [...document.querySelectorAll(".mbox .mt.audio")].length', 40000));
      await t.js('document.querySelector(".mbox .mt.audio").click();');
      await t.waitFor('(() => { const i = document.querySelector(".mview img.cover"); return i && i.complete && i.naturalWidth; })()', 10000);
      const m = await t.js(`const st = document.querySelector('.mview .mstage').getBoundingClientRect(), img = document.querySelector('.mview img.cover').getBoundingClientRect(),
        v = document.querySelector('.mview .mviewer').getBoundingClientRect();
        return { stageW: Math.round(st.width), stageH: Math.round(st.height), picH: Math.round(img.height), viewerBottom: Math.round(v.bottom), win: innerHeight };`);
      t.check('The sound’s stage is taller than wide, and its picture large', m.stageH > m.stageW && m.picH > 600, JSON.stringify(m));
      t.check('…and the whole viewer still fits in the window', m.viewerBottom <= m.win, JSON.stringify(m));
      await t.sleep(600);
      await t.shot('viewer-portrait');
      await t.js('document.querySelector(".mview")?.remove();');
      // A wide window keeps the wide stage.
      t.win.setSize(1260, 900); await t.sleep(600);
      await t.js('document.querySelector(".mbox .mt.audio").click();');
      await t.waitFor('document.querySelector(".mview .mstage")', 5000);
      const w = await t.js('const r = document.querySelector(".mview .mstage").getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) };');
      t.check('In a wide window it stays wide (16:9)', Math.abs(w.w / w.h - 16 / 9) < 0.05, JSON.stringify(w));
    },
  },
  {
    name: 'toolbar-refresh', group: 'General', title: 'The toolbar: Browse, Media, Activities, then Random and History as icons; it fits the narrowest window, and the section on screen lights up',
    route: 'home', size: '980x700',
    async run(t) {
      // On a display with other scaling the window can open wider than asked; set it again so it's 980 pixels.
      if (t.win.getContentSize()[0] !== 980) { t.win.setContentSize(980, 700); await t.sleep(800); }
      const order = await t.js(`return [...document.querySelectorAll("#toolbar .tbtn, #toolbar .tsep")].map((b) => b.classList.contains("tsep") ? "|" : (b.textContent.trim() || b.getAttribute("aria-label")));`);
      // My Articles (with its ▾) is with the places; then History and Random lead the icon tools (Scott, 2026-11-14).
      const want = ['Browse', 'Media', 'Activities', 'My Articles', '▾', '|', 'History', 'Random article'];
      const i = order.indexOf('Browse');
      t.check('Browse · Media · Activities · My Articles ▾ | History · Random', i >= 0 && JSON.stringify(order.slice(i, i + want.length)) === JSON.stringify(want), JSON.stringify(order));
      t.check('The split button has no line between its parts at rest', await t.js('return getComputedStyle(document.querySelector(".tsplit .tarrow")).boxShadow === "none";'));
      t.check('Timeline isn’t on the toolbar (it’s on Home and in the Features menu)', !order.includes('Timeline'));
      t.check('The icon buttons have tooltips with their shortcuts', await t.js(`return document.querySelector(".tbtn[data-cmd=myhist]").title === "History (${process.platform === 'darwin' ? '⌘Y' : 'Ctrl+Y'})";`));
      const fit = await t.js(`const tb = document.getElementById("toolbar"), f = document.getElementById("field").getBoundingClientRect();
        const last = [...tb.querySelectorAll(".tbtn")].filter((b) => b.offsetParent).pop().getBoundingClientRect();
        const els = [...tb.children].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()).filter((r) => r.width);
        const overlaps = els.slice(1).filter((r, k) => r.left < els[k].right - 1).length;
        const twoLines = [...tb.querySelectorAll(".tbtn.lbl")].filter((b) => b.offsetParent && b.getBoundingClientRect().height > 30).map((b) => b.textContent);
        return { inner: innerWidth, overflow: tb.scrollWidth > tb.clientWidth, lastRight: Math.round(last.right), field: Math.round(f.width), twoLines, overlaps };`);
      t.check('At the narrowest window (980 pixels) everything fits on one line, with room for the Find box', fit.inner <= 990 && !fit.overflow && fit.lastRight <= fit.inner && fit.field >= 140 && !fit.twoLines.length && !fit.overlaps, JSON.stringify(fit));
      await t.shot('toolbar-980');
      await t.js('document.querySelector(".tbtn[data-cmd=myhist]").click();');
      t.check('History opens History, and its button lights up', await t.waitFor('document.querySelector(".myart .band h1")?.textContent === "History" && document.querySelector(".tbtn[data-cmd=myhist]").classList.contains("on")', 5000));
      await t.js('document.querySelector(".tbtn[data-cmd=activities]").click();');
      t.check('Activities lights up on its page', await t.waitFor('document.querySelector(".tbtn[data-cmd=activities]").classList.contains("on") && !document.querySelector(".tbtn[data-cmd=myhist]").classList.contains("on")', 5000));
      await t.js('document.querySelector(".tbtn[data-cmd=explore]").click();');
      t.check('Browse opens the Browse page, named so in the location bar', await t.waitFor('document.querySelector(".band h1")?.textContent === "Browse the encyclopedia" && document.querySelector("#crumbs .here")?.textContent === "Browse"', 8000));
      await t.js('document.querySelector(".tbtn[data-cmd=random]").click();');
      t.check('Random opens a random article, under Browse', await t.waitFor('document.querySelector(".content.article") && /Browse/.test(document.getElementById("crumbs").innerText)', 30000));
    },
  },
  {
    name: 'random-from-home', group: 'Reading', title: 'Random from Home: Home stays whole (no location bar squeezing it) until the article opens',
    route: 'home',
    async run(t) {
      t.check('Home is up, with no location bar', await t.waitFor('document.querySelector("#view .home") && document.getElementById("crumbs").hidden', 20000));
      // Every frame from the click until the article is up: is Home ever shown with the location bar above it?
      await t.js(`window.__squeezed = 0; window.__frames = 0;
        const watch = () => { window.__frames++;
          if (document.querySelector('#view .home') && !document.getElementById('crumbs').hidden) window.__squeezed++;
          if (!document.querySelector('.band h1')) requestAnimationFrame(watch); };
        requestAnimationFrame(watch);
        document.querySelector('.tbtn[data-cmd="random"]').click();`);
      t.check('A random article opens', await t.waitFor('document.querySelector(".band h1") && document.querySelectorAll(".content.article .text p").length > 0', 40000));
      const r = await t.js('return { squeezed: window.__squeezed, frames: window.__frames, here: document.querySelector("#crumbs .here")?.textContent || "" };');
      t.check('Home was never shown squeezed under the location bar', r.squeezed === 0 && r.frames > 1, JSON.stringify(r));
      t.check('…and the location bar names the article', r.here && r.here === (await t.js('return document.querySelector(".band h1").textContent;')), JSON.stringify(r));
    },
  },
  {
    name: 'section-redirect-online', group: 'Reading', title: 'A title that redirects to a section of another article opens it at that section (online)',
    route: 'home',
    async run(t) {
      // On Wikipedia, "Michael Jackson's finances" redirects to Michael Jackson › Earnings.
      await t.js('E2K.openArticle("Michael Jackson\'s finances");');
      t.check('The article opens', await t.waitFor('document.querySelector(".band h1")?.textContent === "Michael Jackson" && document.querySelectorAll(".content.article .text p").length > 3', 40000),
        await t.js('return document.querySelector(".band h1")?.textContent || document.querySelector(".errbox")?.innerText || "";'));
      t.check('…at the section the redirect leads to', await t.waitFor(`(() => { const c = document.querySelector(".content.article"); const h = [...c.querySelectorAll("h2, h3")].find((x) => x.textContent.trim() === "Earnings");
        if (!h) return false; const d = h.getBoundingClientRect().top - c.getBoundingClientRect().top; return c.scrollTop > 100 && d > -5 && d < 80; })()`, 15000),
        await t.js('return `scrolled ${Math.round(document.querySelector(".content.article")?.scrollTop || 0)}`;'));
    },
  },
  {
    name: 'zim-big-clusters', group: 'Reading offline', title: 'The reader takes one blob from an uncompressed cluster without reading the whole cluster (the full Wikipedia keeps its title lists in one of 2.5 GB)',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => { ctx.fixtureIn(path.join(ctx.profile, 'Lib')); return {}; },
    async run(t) {
      const Zim = require(path.join(process.env.E2K_TEST_APP, 'zim-reader.js'));
      const dir = path.join(t.profile, 'Lib'), file = path.join(dir, libFiles(dir).find((f) => f.endsWith('.zim')));
      const z = new Zim(file);
      try {
        const x = z.find('X', 'listing/titleOrdered/v1') || z.find('X', 'listing/titleOrdered/v0');
        t.check('The test library has a title list', !!x);
        // The cluster holding it, and whether it's uncompressed (as Kiwix stores the listings).
        const start = z.clusterStart(x.cluster), info = z.read(start, 1)[0];
        const end = x.cluster + 1 < z.clusterCount ? z.clusterStart(x.cluster + 1) : z.checksumPos;
        const reads = [], read = z.read.bind(z);
        z.read = (pos, len) => { reads.push(len); return read(pos, len); };
        const list = z.titleList();
        const biggest = Math.max(...reads), blob = list.length * 4;
        t.check('Its cluster is uncompressed (the case that broke)', (info & 0x0f) <= 1, `compression ${info & 0x0f}, cluster ${end - start} bytes, list ${blob} bytes`);
        t.check('Only the title list is read, not its whole cluster', biggest <= blob + 16 && (end - start <= blob + 64 || biggest < end - start), `largest read ${biggest} bytes; list ${blob}; cluster ${end - start}`);
        t.check('…and the list is right (a title search works)', z.titleEntries('Ray', 3).length > 0);
      } finally { z.close(); }
    },
  },
  {
    name: 'offline-search-error', group: 'Reading offline', title: 'A library that fails while searching says so, with the error and library-errors.log (not “No matches”)',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1', E2K_TEST_LIBRARY_FAIL: 'search' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      await t.js('E2K.go(E2K.route("search", "Ray Charles"));');
      t.check('It says the library couldn’t be searched, not that nothing matched', await t.waitFor('/couldn’t be searched/.test(document.querySelector(".errbox")?.innerText || "")', 10000)
        && !(await t.js('return /No matches/.test(document.querySelector(".errbox").innerText);')));
      t.check('…with the error’s own words', /Test: the library failed while searching/.test(await t.js('return document.querySelector(".errbox .errdetail")?.textContent || "";')));
      t.check('…and Show the error log', await t.js('return [...document.querySelectorAll(".errbox .bbtn")].some((b) => b.textContent === "Show the error log");'));
      t.check('The sidebar agrees', /couldn’t be searched/.test(await t.js('return document.querySelector(".rail .note")?.textContent || "";')));
      const log = path.join(t.profile, 'library-errors.log');
      const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
      t.check('library-errors.log has it, with the library and the app', /search \(Ray Charles\): Error: Test: the library failed while searching/.test(text) && /library .*\.zim/.test(text) && /app \d/.test(text), text.split('\n').slice(0, 2).join(' / '));
      t.check('The window can ask for the last error', (await t.js('return (await window.e2k.library.lastError())?.what;')) === 'search');
      await t.sleep(800);
      await t.shot('offline-search-error');
    },
  },
  {
    name: 'offline-search-none', group: 'Reading offline', title: 'An offline search with no matches suggests articles in the library',
    route: 'home', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    setup: (ctx) => ({ library: ctx.fixtureIn(path.join(ctx.profile, 'Library')), settings: { offlineMode: true } }),
    async run(t) {
      await t.js('E2K.go(E2K.route("search", "Ray Charles fan club"));');
      t.check('It says the offline library has no match', await t.waitFor('/No matches in the offline library/.test(document.querySelector(".errbox")?.innerText || "")', 10000));
      t.check('…and that only the library is searched in Offline mode', await t.js('return /Offline mode/.test(document.querySelector(".errbox").innerText);'));
      t.check('Related articles in the library are listed', await t.waitFor('document.querySelectorAll(".errbox .inlib a").length >= 1', 8000));
      t.check('Go online is offered', await t.js('return [...document.querySelectorAll(".errbox .bbtn")].some((b) => b.textContent === "Go online");'));
      await t.sleep(800);                     // the page fades in
      await t.shot('offline-search-none');
      const first = await t.js('const a = document.querySelector(".errbox .inlib a"); a.click(); return a.textContent;');
      t.check('A related article opens', await t.waitFor('(document.querySelector("h1")?.textContent || "").trim() === ' + JSON.stringify(first), 10000), first);
    },
  },
  {
    name: 'offline-mode-restart', group: 'Reading offline', title: '…and Offline mode is remembered after a restart',
    route: 'home', reuse: 'offline-mode', needs: 'fixture', env: { E2K_LIBRARY_TEST: '1' },
    async run(t) {
      t.check('Still in Offline mode', /^Offline$/.test((await t.net()).trim()), await t.net());
    },
  },

  // ---------- accessibility ----------
  {
    name: 'system-title-bar', group: 'General', title: 'Options › Use the system’s title bar: off by default (the app’s own title bar); turned on, it takes effect at the next start, with the app’s own bar hidden',
    route: 'home',
    async run(t) {
      await t.waitFor('window.E2K && document.querySelector(".home")', 15000);
      t.check('By default the app draws its own title bar', await t.js('return getComputedStyle(document.querySelector(".titlebar")).display !== "none" && !("systemTitleBar" in document.documentElement.dataset);')
        && (await t.js('return (await window.e2k.settings.get()).systemTitleBar;')) === false);
      await t.js('E2K.command("options");');
      await t.waitFor('[...document.querySelectorAll(".overlay .ocheck")].some((c) => c.textContent.includes("system’s title bar"))', 5000);
      const box = '[...document.querySelectorAll(".overlay .ocheck")].find((c) => c.textContent.includes("system’s title bar"))';
      t.check('Options › Startup has it, unticked', await t.js(`return ${box}.querySelector("input").checked === false;`));
      await t.js(`${box}.querySelector("input").click(); [...document.querySelectorAll(".overlay .go")].find((b) => b.textContent === "OK").click();`);
      t.check('OK saves it, and says it takes a restart', await t.waitFor('/Restart Encyclopedia 2000 to change the title bar/.test(document.getElementById("status").textContent)', 4000)
        && (await t.js('return (await window.e2k.settings.get()).systemTitleBar;')) === true, await t.js('return document.getElementById("status").textContent;'));
      const saved = JSON.parse(fs.readFileSync(path.join(t.profile, 'settings.json'), 'utf8'));
      t.check('…in settings.json', saved.systemTitleBar === true);
      // The next start: the system's title bar (the window has a frame), so the app's own is hidden.
      const { spawnSync } = require('child_process');
      const out = path.join(t.profile, 'next-start.json');
      spawnSync(require(path.join(process.env.E2K_TEST_APP, 'node_modules', 'electron')), [process.env.E2K_TEST_APP, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], {
        env: { ...process.env, E2K_NOSPLASH: '1', E2K_MUTE: '1', E2K_TEST_SCENARIO: '', E2K_DELAY: '3000', E2K_CAPTURE: path.join(t.profile, 'next-start.png'), E2K_EVAL_OUT: out,
          E2K_EVAL: '(async () => ({ attr: "systemTitleBar" in document.documentElement.dataset, hidden: getComputedStyle(document.querySelector(".titlebar")).display === "none" }))()' },
        timeout: 90000 });
      let r = null; try { r = JSON.parse(fs.readFileSync(out, 'utf8')); } catch {}
      t.check('At the next start the app’s own title bar is hidden (the system’s is used)', r && r.attr && r.hidden, JSON.stringify(r));
    },
  },
  {
    name: 'full-screen', group: 'General', title: 'View › Full Screen: the title bar goes, Esc closes what\'s open first and then leaves full screen, F11 toggles it',
    route: 'article/Moon',
    async run(t) {
      await t.waitFor('document.querySelectorAll(".content.article .text p").length > 3', 40000);
      const before = t.win.getBounds();
      const isFull = () => t.js('return document.documentElement.classList.contains("fullscreen");');
      await t.command('Full Screen', 'F11', {});
      t.check('View › Full Screen fills the screen', await t.waitFor('document.documentElement.classList.contains("fullscreen")', 5000) && t.win.isFullScreen());
      if (process.platform !== 'darwin') t.check('…without the title bar', await t.js('return getComputedStyle(document.querySelector(".titlebar")).display === "none";'));
      if (process.platform !== 'darwin') {
        // The View menu ticks Full Screen.
        await t.js('[...document.querySelectorAll(".menubar .m")].find((m) => m.textContent.trim() === "View").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));');
        await t.waitFor('document.querySelector(".menubar .menu")', 2000);
        t.check('…and View ticks Full Screen', await t.js('return [...document.querySelectorAll(".menubar .menu .mi")].find((m) => m.textContent.includes("Full Screen"))?.getAttribute("aria-checked") === "true";'));
        await t.js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));');
        t.check('Esc closes the menu, and stays in full screen', await t.waitFor('!document.querySelector(".menubar .menu")', 2000) && await isFull());
      }
      await t.sleep(600);
      await t.shot('full-screen');
      // Esc with the find bar open closes the find bar only.
      await t.command('Find in Article…', 'f');
      await t.waitFor('document.querySelector(".findbar")', 3000);
      await t.js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));');
      t.check('Esc closes the find bar first, and stays in full screen', await t.waitFor('!document.querySelector(".findbar")', 2000) && await isFull() && t.win.isFullScreen());
      await t.js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));');
      t.check('…then Esc leaves full screen', await t.waitFor('!document.documentElement.classList.contains("fullscreen")', 5000) && !t.win.isFullScreen());
      await t.sleep(800);
      const after = t.win.getBounds();
      t.check('The window comes back to its size', Math.abs(after.width - before.width) <= 4 && Math.abs(after.height - before.height) <= 4, `${before.width}x${before.height} → ${after.width}x${after.height}`);
      if (process.platform !== 'darwin') {
        await t.key('F11');
        t.check('F11 goes full screen…', await t.waitFor('document.documentElement.classList.contains("fullscreen")', 5000));
        await t.key('F11');
        t.check('…and back', await t.waitFor('!document.documentElement.classList.contains("fullscreen")', 5000));
      }
    },
  },
  {
    name: 'keyboard-menus', group: 'Accessibility', title: 'The menu bar by keyboard (Alt, F10, arrows, Enter, Escape); windows keep focus inside',
    route: 'home',
    async run(t) {
      if (t.platform === 'darwin') return t.skip('The menu bar by keyboard', 'macOS has its own menu bar');
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(1500);
      const rightTo = async (n) => { for (let i = 0; i < n; i++) await t.key('Right'); };
      await t.key('Alt');
      let f = await t.focused();
      t.check('Alt chooses the first menu, File', f.where === 'menubar' && f.text === 'File', JSON.stringify(f));
      await rightTo(6);
      f = await t.focused();
      t.check('Right moves along the menus to Tools', f.text === 'Tools', JSON.stringify(f));
      await t.key('Down');
      f = await t.focused();
      t.check('Down opens Tools on its first item', f.where === 'menu' && f.text.startsWith('Offline Library'), JSON.stringify(f));
      t.check('Screen readers are told they’re menus', await t.js(`return document.getElementById('menubar').getAttribute('role') === 'menubar'
        && document.querySelector('#menubar .menu').getAttribute('role') === 'menu' && document.querySelector('#menubar .menu .mi').getAttribute('role') === 'menuitem';`));
      await t.sleep(300);
      await t.shot('menu-keyboard');
      await t.key('Right');
      f = await t.focused();
      t.check('Right in an open menu opens the next one (Help)', f.where === 'menu' && f.text.startsWith('Keyboard Shortcuts'), JSON.stringify(f));
      await t.key('Escape');
      f = await t.focused();
      t.check('Escape closes the menu and leaves its name chosen', f.where === 'menubar' && f.text === 'Help' && !(await t.js('return !!document.querySelector("#menubar .menu");')), JSON.stringify(f));
      await t.key('Escape');
      f = await t.focused();
      t.check('Escape again leaves the menu bar', f.where !== 'menubar' && f.where !== 'menu', JSON.stringify(f));
      await t.key('F10');
      t.check('F10 also chooses File', (await t.focused()).text === 'File');
      await t.key('Left');
      t.check('Left from File goes round to Help', (await t.focused()).text === 'Help');
      await t.key('F10');
      t.check('F10 again leaves the menu bar', (await t.focused()).where !== 'menubar');
      await t.key('Left', ['alt']);
      t.check('Alt with another key (Alt+Left for Back) doesn’t go into the menu bar', (await t.focused()).where !== 'menubar');
      // A command from the keyboard: Tools › Offline Library… opens its window, which keeps focus inside.
      await t.key('Alt'); await rightTo(6); await t.key('Enter'); await t.key('Enter');
      t.check('Enter on Tools › Offline Library… opens it', await t.waitFor('document.querySelector(".overlay .wz")', 6000));
      await t.sleep(1000);
      f = await t.focused();
      t.check('Focus is in the window', f.where === 'window', JSON.stringify(f));
      let out = 0;
      for (let i = 0; i < 25; i++) { await t.key('Tab'); if ((await t.focused()).where !== 'window') out++; }
      t.check('Tab stays inside it (25 presses)', out === 0, `${out} outside`);
      await t.key('Tab', ['shift']);
      t.check('…and Shift+Tab', (await t.focused()).where === 'window');
      await t.key('Escape');
      t.check('Escape closes it', await t.waitFor('!document.querySelector(".overlay")', 3000));
      // The same in the Classic theme.
      await t.js(`localStorage.setItem('e2k.theme', JSON.stringify('classic')); E2K.applyPrefs();`);
      await t.sleep(500);
      await t.key('Alt'); await rightTo(6); await t.key('Down');
      await t.sleep(300);
      await t.shot('menu-keyboard-classic');
      await t.key('Escape'); await t.key('Escape');
    },
  },
  {
    name: 'keyboard-places', group: 'Accessibility', title: 'Focus starts in the search box; Ctrl+1–5 and Ctrl+H open each section with focus on its heading; Ctrl+Shift+L, Ctrl+Shift+O, and the shortcut list',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(1000);
      const mac = t.platform === 'darwin';
      // At launch focus starts in the search box, which keeps NVDA from reading the whole Home screen aloud.
      t.check('At launch, focus is in the search box', await t.js('return document.activeElement?.id === "q";'), JSON.stringify(await t.focused()));
      // Each section, and the heading it opens on.
      const places = [['Browse', 'Browse the encyclopedia'], ['Media', 'Picture of the Day'], ['Timeline', 'On this day'], ['World Explorer', 'Countries of the World'],
        ['Activities', 'Activities']];
      for (const [i, [name, heading]] of places.entries()) {
        if (mac) t.menu(name); else await t.key(String(i + 1), ['control']);
        const there = await t.waitFor(`document.activeElement?.matches('h1, h2, h3') && document.querySelector('#view').contains(document.activeElement)
          && document.activeElement.textContent.startsWith(${JSON.stringify(heading)})`, 12000);
        t.check(`${mac ? `Features › ${name}` : `Ctrl+${i + 1}`} opens ${name}, with focus on its heading`, there,
          await t.js('return (document.activeElement?.tagName || "") + " " + (document.activeElement?.textContent || "").trim().slice(0, 40);'));
      }
      if (mac) t.menu('Home'); else await t.key('h', ['control']);
      const home = await t.waitFor(`document.activeElement?.matches('.home h1') && document.activeElement.textContent === 'Encyclopedia 2000'`, 8000);
      t.check(`${mac ? 'File › Home' : 'Ctrl+H'} goes Home, with focus on its heading (Encyclopedia 2000)`, home,
        await t.js('return (document.activeElement?.tagName || "") + " " + (document.activeElement?.textContent || "").trim().slice(0, 40);'));
      await t.command('Offline Library…', 'L', { ctrlKey: true, shiftKey: true });
      t.check(`${mac ? 'Offline Library…' : 'Ctrl+Shift+L'} opens the Offline Library`, await t.waitFor('document.querySelector(".overlay .wz")', 6000));
      t.check('…with focus in it', await t.waitFor('document.querySelector(".overlay").contains(document.activeElement)', 3000));
      await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
      await t.sleep(400);
      await t.command('Offline Mode', 'O', { ctrlKey: true, shiftKey: true });
      t.check(`${mac ? 'Offline Mode' : 'Ctrl+Shift+O'} without a library offers to download one`, await t.waitFor('/needs an offline library/.test(document.querySelector(".overlay .dialog")?.innerText || "")', 4000));
      await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
      await t.sleep(400);
      await t.command('Keyboard Shortcuts', '/');
      await t.waitFor('document.querySelector(".dialog.keys")', 4000);
      if (await t.js('return !!document.querySelector(".dialog.keys");')) {
        const groups = await t.js('return [...document.querySelectorAll(".dialog.keys h3")].map((h) => h.textContent);');
        t.check('Keyboard Shortcuts lists Going places and Offline', groups.includes('Going places') && groups.includes('Offline'), groups.join(', '));
        t.check('…and has focus', await t.js('return document.querySelector(".overlay").contains(document.activeElement);'));
        await t.sleep(600);                   // drawn before the screenshot (a Mac draws the window a moment later)
        await t.shot('shortcuts');
      } else t.skip('Keyboard Shortcuts', 'couldn’t open it from the test (macOS shortcuts come from the menu bar)');
    },
  },
  {
    name: 'keyboard-connection', group: 'Accessibility', title: 'The Online / Offline control by keyboard, and windows and menus in a contrast theme',
    route: 'home',
    async run(t) {
      await t.waitFor('document.querySelector(".home")', 10000);
      await t.sleep(1000);
      await t.js('document.getElementById("netbtn").focus();');
      await t.key('Enter');
      t.check('Enter on the status bar’s Online control opens its menu', await t.waitFor('document.querySelector(".netpop")', 3000));
      let f = await t.focused();
      t.check('Focus is on the choice that’s on (Online)', f.where === 'connection' && f.role === 'menuitemradio' && /^Online/.test(f.text), JSON.stringify(f));
      t.check('The control says its menu is open', await t.js('return document.getElementById("netbtn").getAttribute("aria-expanded") === "true";'));
      await t.key('Down');
      f = await t.focused();
      t.check('Down moves to Offline', /^Offline/.test(f.text), JSON.stringify(f));
      await t.key('Escape');
      f = await t.focused();
      t.check('Escape closes it, and focus goes back to the control', !(await t.js('return !!document.querySelector(".netpop");')) && f.text.startsWith('Connection'), JSON.stringify(f));
      await t.key('Enter'); await t.key('Down'); await t.key('Enter');
      t.check('Choosing Offline without a library offers to download one', await t.waitFor('/needs an offline library/.test(document.querySelector(".overlay .dialog")?.innerText || "")', 4000));
      f = await t.focused();
      t.check('…in a window that has focus', f.where === 'window', JSON.stringify(f));
      await t.key('Escape');
      await t.sleep(300);
      // A contrast theme (forced colors): menus and windows have solid backgrounds, not see-through ones.
      const solid = (sel) => t.js(`const c = getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor;
        return { c, ok: c !== 'transparent' && !/^rgba\\(.*, 0\\)$/.test(c) };`);
      await t.contrast(true);
      await t.js('document.getElementById("netbtn").focus();');
      await t.key('Enter');
      await t.sleep(400);
      let bg = await solid('.netpop');
      t.check('In a contrast theme the connection menu has a solid background', bg.ok, bg.c);
      await t.shot('connection-contrast');
      await t.key('Escape');
      await openLibrary(t);
      bg = await solid('.overlay .wz');
      t.check('…and so does the Offline Library', bg.ok, bg.c);
      await t.shot('library-contrast');
      await t.contrast(false);
    },
  },
  {
    name: 'keyboard-right-click', group: 'Accessibility', title: 'Shift+F10 opens the right-click menu: on the heading, a link, selected text, and with nothing focused',
    route: 'article/Moon',
    async run(t) {
      if (t.platform === 'darwin') return t.skip('Shift+F10', 'Macs have no menu key, and Shift+F10 isn’t a shortcut there');
      t.check('The article opens', await t.waitFor(`${pageOf('Moon')}?.querySelectorAll(".text p").length > 5`, 40000));
      await t.sleep(800);
      // Shift+F10 the way the keyboard sends it (the menu key does the same, but can't be sent this way). Returns the
      // menu's items, what has focus, and whether the menu is in the window.
      const open = async (prep) => {
        await t.js(`document.querySelector('.menu.ctx') && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); ${prep}`);
        await t.key('F10', ['shift']);
        await t.sleep(200);
        return t.js(`const m = document.querySelector('.menu.ctx'); if (!m) return { items: [] };
          const r = m.getBoundingClientRect(), v = document.getElementById('view').getBoundingClientRect();
          return { items: [...m.querySelectorAll('.mi')].map((i) => i.firstChild.textContent), focus: document.activeElement.closest('.menu.ctx') ? 'menu' : document.activeElement.tagName,
            onPage: r.left >= v.left && r.top >= v.top };`);
      };
      const page = pageOf('Moon');
      let m = await open(`${page}.querySelector('h1').focus();`);
      t.check('On the article’s heading: the page’s menu, with focus on its first item', m.items.includes('Back to the Top') && m.focus === 'menu', JSON.stringify(m));
      m = await open(`${page}.querySelector('.text a[data-title]').focus();`);
      t.check('On a link: Open, Open on Wikipedia, Copy Link', ['Open', 'Open on Wikipedia', 'Copy Link'].every((l) => m.items.includes(l)), JSON.stringify(m));
      m = await open('document.activeElement.blur(); getSelection().removeAllRanges();');
      t.check('With nothing focused: the page’s menu, over the page', m.items.includes('Back to the Top') && m.onPage && m.focus === 'menu', JSON.stringify(m));
      m = await open(`document.activeElement.blur(); const p = ${page}.querySelector('.text p'); const r = document.createRange();
        r.setStart(p.firstChild, 0); r.setEnd(p.firstChild, 3); getSelection().removeAllRanges(); getSelection().addRange(r);`);
      t.check('With text selected: Copy and Look Up, over the page', m.items.includes('Copy') && m.items.some((l) => l.startsWith('Look Up')) && m.onPage, JSON.stringify(m));
      await t.shot('keyboard-right-click');
      await t.key('Escape');
      t.check('Escape closes it', !(await t.js('return !!document.querySelector(".menu.ctx");')));
      // An article opened from the search box with the keyboard.
      await t.js('document.getElementById("q").focus();');
      for (const c of 'Sun') await t.key(c, c === 'S' ? ['shift'] : []);
      await t.key('Enter');
      await t.waitFor('document.querySelector(".page .results a, .page .result a")', 15000);
      const where = await t.focused();
      m = await open('');
      t.check('After a search from the keyboard: a menu opens', m.items.length > 0, JSON.stringify({ ...m, before: where }));
    },
  },
  {
    name: 'download-quiet', group: 'Accessibility', title: 'The walkthrough from the keyboard: each step\'s heading takes focus; during a download only the progress changes, focus stays put, the bar moves in whole percents',
    route: 'home', env: { E2K_LIBRARY_TEST: KNOTS },
    async run(t) {
      await openLibrary(t);
      await catalogIn(t);
      // A real download, paused partway; then progress updates like the app's own, sent to the window (the test
      // library downloads in a few seconds, in only three or four steps).
      const at = () => t.js('const e = document.activeElement; return { text: e.textContent.trim(), tag: e.tagName, step: document.querySelector(".wz [aria-current]")?.textContent.trim() };');
      const steps = [await at()];
      // Space on the next button (Enter does the same, but its keypress can't be sent this way), after choosing the test library.
      const next = async () => { await t.js('document.querySelector(".wz .go.primary").focus();'); await t.key('Space'); await t.sleep(250); steps.push(await at()); };
      await next();
      await t.js('document.querySelector(".wz input[value=test]").click();');
      await next();
      t.check('Each step\'s heading takes focus, and the list marks the step', steps.every((x) => x.tag === 'H2') && steps.map((x) => x.step.replace(/^\d/, '')).join() === 'Language,Articles,Folder', JSON.stringify(steps));
      await next();
      t.check('Download goes to the last step', await t.waitFor(`${label('Pause')} && /^Downloading/.test(document.querySelector('.wz h2').textContent) && document.activeElement === document.querySelector('.wz h2')`, 8000));
      if (!(await whenPartway(t))) return t.skip('Download partway', 'the download finished too quickly to pause (fast connection)');
      const paused = await t.js('return await window.e2k.library.pause();');
      const d = paused.download;
      if (!d || d.status !== 'paused') return t.skip('Download partway', 'it finished before it could be paused');
      let sent = 0;
      const send = (status = 'downloading') => {
        const received = Math.min(d.size - 1, d.received + ++sent * 40000);
        // Like the app's own: the free space, and how much more each pack needs, go down as it downloads.
        const less = (n) => (typeof n === 'number' ? n - sent * 40000 : n);
        const packs = paused.packs.map((p) => (p.fit ? { ...p, fit: { ...p.fit, need: less(p.fit.need), free: less(p.fit.free) } } : p));
        t.win.webContents.send('library:update', { ...paused, packs, free: less(paused.free), download: { ...d, status, received, speed: 1e6 + sent * 1000, eta: 30 - sent } });
      };
      send();
      if (!(await t.waitFor(`${label('Pause')} && document.querySelector('.wz .prog span')`, 3000))) {
        return t.check('The download shows Pause and its progress', false, await t.js('return document.querySelector(".wz").innerText.slice(0, 300);'));
      }
      // Focus on Pause, then watch the window as the progress goes on.
      await t.js(`const ov = document.querySelector('.wz').closest('.overlay'); ${label('Pause')}.focus();
        window.__q = { pause: ${label('Pause')}, bar: ov.querySelector('.bar[role="progressbar"]'), text: ov.querySelector('.prog span').textContent, other: [], values: [] };
        new MutationObserver((rs) => { for (const r of rs) {
          const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
          if (r.attributeName === 'aria-valuenow') window.__q.values.push(el.getAttribute('aria-valuenow'));
          else if (!el.closest('.bar, .prog, .where > span:last-child')) window.__q.other.push((el.className || el.tagName) + ' ' + r.type);
        } }).observe(ov, { subtree: true, childList: true, attributes: true, characterData: true });`);
      for (let i = 0; i < 20; i++) { send(); await t.sleep(60); }
      await t.sleep(200);
      const q = await t.js(`const q = window.__q, ov = document.querySelector('.wz').closest('.overlay');
        return { samePause: q.pause.isConnected && document.activeElement === q.pause, sameBar: q.bar.isConnected,
          moved: ov.querySelector('.prog span').textContent !== q.text, other: q.other.slice(0, 5), values: q.values };`);
      t.check('Nothing in the window but the progress changed', q.other.length === 0, q.other.join(', '));
      t.check('Focus stayed on the same Pause button', q.samePause);
      t.check('The progress bar is the same one, and its line moved on', q.sameBar && q.moved, JSON.stringify(q));
      const nums = q.values.map(Number);
      t.check('The bar’s value changed in whole percents only, each one once', nums.length > 0 && nums.length < 20 && nums.every((n, i) => Number.isInteger(n) && (i === 0 || n > nums[i - 1])), q.values.join(', '));
      // Pausing is a real change: the same button becomes Resume.
      send('paused');
      t.check('Paused, it shows Resume, still with focus', await t.waitFor(`${label('Resume')} && document.activeElement === ${label('Resume')}`, 3000),
        await t.js('return document.activeElement.textContent.trim();'));
      await t.js('await window.e2k.library.cancel();');
    },
  },
  {
    name: 'accessibility-checks', group: 'Accessibility', title: 'axe-core finds no serious problems on the main screens and windows; pictures have names; Star Chart marks answers',
    route: 'home',
    async run(t) {
      const screens = [['home', '.home .alm .ev'], ['article/Moon', '.page .text p'], ['search/apollo', '.results .res'], ['explore', '.page'], ['gallery', '.page'],
        ['onthisday', '.tl-item'], ['activities', '.act-group'], ['myarticles/favorites', '.myart .mwelcome, .myart .mhead'], ['world', '#view canvas, #view svg'], ['activity/periodic-table', '#view h1, #view h2']];
      for (const [route, ready] of screens) {
        await t.js(`E2K.go(${JSON.stringify(route)});`);
        await t.waitFor(`document.querySelector(${JSON.stringify(ready)})`, 15000);
        await t.sleep(2500);
        const bad = await t.axe();
        t.check(`${route}: no serious or critical problems`, !bad.length, bad.join('; '));
      }
      await t.js('E2K.go("article/Moon");');
      await t.waitFor('document.querySelectorAll(".page .text p").length > 5', 15000);
      await t.sleep(1500);
      const unnamed = await t.js('return [...document.querySelectorAll(".page .text img, .page .media img")].filter((i) => !(i.getAttribute("alt") || "").trim()).map((i) => i.src.split("/").pop());');
      t.check('Every picture in the Moon article has a name', !unnamed.length, unnamed.join(', '));
      const windows = [['Offline Library', 'E2KLibrary.open(E2K);'], ['Options', 'E2KOptions.open(E2K);'],
        ['Keyboard Shortcuts', 'document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", ctrlKey: true, bubbles: true }));']];
      for (const [name, code] of windows) {
        if (name === 'Keyboard Shortcuts' && t.platform === 'darwin') t.menu('Keyboard Shortcuts'); else await t.js(code);
        await t.waitFor('document.querySelector(".overlay")', 5000);
        await t.sleep(1500);
        const bad = await t.axe();
        t.check(`${name} window: no serious or critical problems`, !bad.length, bad.join('; '));
        await t.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
        await t.sleep(400);
      }
      // Star Chart: the question takes focus; the answers are marked with ✓ and ✗, and the result is read out.
      await t.js('E2K.go("game/starchart");');
      await t.waitFor('document.querySelector(".sc-const")', 15000);
      await t.sleep(1500);
      await t.js('document.querySelector(".sc-const").dispatchEvent(new MouseEvent("click", { bubbles: true }));');
      t.check('Star Chart asks a question', await t.waitFor('document.querySelectorAll(".sc-choice").length >= 2', 20000));
      t.check('…and the question has focus', await t.waitFor('document.activeElement?.classList.contains("sc-q-prompt")', 3000));
      await t.js('const b = document.querySelectorAll(".sc-choice"); b[b.length - 1].click();');
      await t.sleep(400);
      const marks = await t.js('return { right: document.querySelector(".sc-choice.right i")?.textContent, wrong: document.querySelector(".sc-choice.wrong i")?.textContent || "", said: document.getElementById("announce").textContent };');
      t.check('The right answer shows ✓', marks.right === '✓', JSON.stringify(marks));
      t.check('A wrong pick shows ✗', marks.wrong === '' || marks.wrong === '✗', JSON.stringify(marks));
      t.check('The result is read out', /Correct|Not quite/.test(marks.said), marks.said);
      await t.shot('starchart-marks');
    },
  },
];
