// Writes a tiny library file (ZIM) for the tests: a few made-up articles in any of the app's languages, stored
// uncompressed. Kiwix's smallest libraries in the other languages are tens of megabytes; this one needs no internet.
//   makeZim(file, { lang: 'deu', name: 'wikipedia_de_top', flavour: 'maxi', title: 'Wikipedia', date: '2026-12-01',
//     articles: [{ title, text, pic }], redirects: { 'Trabant (Mond)': 'Mond' } })
const fs = require('fs');

// A plain colored picture (SVG would be left out as a drawing), 1 × 1, which the page shows at the size asked.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const esc = (t) => String(t).replace(/ /g, '_');

function makeZim(file, { lang, name, flavour = 'maxi', title = 'Wikipedia', date = '2026-12-01', articles, redirects = {}, pad = 0 }) {
  const mimes = ['text/html', 'text/plain', 'image/png', 'application/octet-stream+zimlisting'];
  const items = [];
  for (const a of articles) {
    const pic = a.pic ? `<figure typeof="mw:File/Thumb"><a><img src="_assets_/${encodeURIComponent(a.pic)}" width="250" height="200"></a><figcaption>${a.title}</figcaption></figure>` : '';
    items.push({ ns: 'C', path: esc(a.title), title: a.title, mime: 0, data: Buffer.from(`<!DOCTYPE html><html><head><title>${a.title}</title></head><body><div class="mw-parser-output"><section data-mw-section-id="0">${pic}<p>${a.text}</p></section></div></body></html>`) });
    if (a.pic) items.push({ ns: 'C', path: `_assets_/${a.pic}`, title: '', mime: 2, data: PNG });
  }
  for (const [from, to] of Object.entries(redirects)) items.push({ ns: 'C', path: esc(from), title: from, to: esc(to) });
  const meta = { Name: name, Flavour: flavour, Language: lang, Title: title, Date: date, Creator: 'Wikipedia', Tags: flavour === 'nopic' ? 'wikipedia;_pictures:no' : 'wikipedia', Counter: `text/html=${articles.length}` };
  for (const [k, v] of Object.entries(meta)) items.push({ ns: 'M', path: k, title: '', mime: 1, data: Buffer.from(v) });
  if (pad) items.push({ ns: 'M', path: 'X-Padding', title: '', mime: 1, data: Buffer.alloc(pad, 7) });   // to a size a download takes a while over
  const listing = { ns: 'X', path: 'listing/titleOrdered/v1', title: '', mime: 3, data: Buffer.alloc(0) };
  items.push(listing);
  const key = (e) => `${e.ns}/${e.path}`, tkey = (e) => `${e.ns}/${e.title}`;
  items.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  const order = items.map((e, i) => [e, i]).filter(([e]) => e.ns === 'C' && (e.to || e.mime === 0)).sort(([a], [b]) => (tkey(a) < tkey(b) ? -1 : 1));
  listing.data = Buffer.alloc(order.length * 4);
  order.forEach(([, i], k) => listing.data.writeUInt32LE(i, k * 4));

  const blobs = items.filter((e) => !e.to);
  const entries = items.map((e) => {
    const b = Buffer.alloc(e.to ? 12 : 16);
    b.writeUInt16LE(e.to ? 0xffff : e.mime, 0); b.write(e.ns, 3, 'latin1');
    if (e.to) b.writeUInt32LE(items.findIndex((x) => x.ns === 'C' && x.path === e.to), 8);
    else { b.writeUInt32LE(0, 8); b.writeUInt32LE(blobs.indexOf(e), 12); }
    return Buffer.concat([b, Buffer.from(`${e.path}\0${e.title}\0`)]);
  });
  const offsets = Buffer.alloc((blobs.length + 1) * 4);
  let at = offsets.length;
  blobs.forEach((e, i) => { offsets.writeUInt32LE(at, i * 4); at += e.data.length; });
  offsets.writeUInt32LE(at, blobs.length * 4);
  const cluster = Buffer.concat([Buffer.from([1]), offsets, ...blobs.map((e) => e.data)]);

  const mimeList = Buffer.from(mimes.join('\0') + '\0\0'), ptrs = (list) => { const b = Buffer.alloc(list.length * 8); list.forEach((p, i) => b.writeBigUInt64LE(BigInt(p), i * 8)); return b; };
  let pos = 80 + mimeList.length;
  const where = entries.map((e) => { const p = pos; pos += e.length; return p; });
  const urlPos = pos, titlePos = urlPos + items.length * 8, clusterPtrPos = titlePos + items.length * 4, clusterPos = clusterPtrPos + 8;
  const byTitle = Buffer.alloc(items.length * 4);
  items.map((e, i) => [tkey(e), i]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).forEach(([, i], k) => byTitle.writeUInt32LE(i, k * 4));
  const head = Buffer.alloc(80);
  head.writeUInt32LE(72173914, 0); head.writeUInt16LE(6, 4); head.writeUInt16LE(1, 6);
  head.writeUInt32LE(items.length, 24); head.writeUInt32LE(1, 28);
  [urlPos, titlePos, clusterPtrPos, 80].forEach((p, i) => head.writeBigUInt64LE(BigInt(p), 32 + i * 8));
  head.writeUInt32LE(0xffffffff, 64); head.writeUInt32LE(0xffffffff, 68);
  head.writeBigUInt64LE(BigInt(clusterPos + cluster.length), 72);
  fs.writeFileSync(file, Buffer.concat([head, mimeList, ...entries, ptrs(where), byTitle, ptrs([clusterPos]), cluster, Buffer.alloc(16)]));
  return fs.statSync(file).size;
}

// German Wikipedia, very much abridged.
const GERMAN = {
  lang: 'deu', name: 'wikipedia_de_top',
  articles: [
    ['Mond', 'Der Mond ist der einzige natürliche Satellit der Erde und umkreist sie in rund siebenundzwanzig Tagen.', 'Vollmond.jpg'],
    ['Schwarzes Loch', 'Ein Schwarzes Loch ist ein Objekt, dessen Masse auf ein extrem kleines Volumen konzentriert ist.', 'Schwarzes_Loch.jpg'],
    ['Österreich', 'Österreich ist ein Staat in Mitteleuropa mit rund neun Millionen Einwohnern und der Hauptstadt Wien.', 'Österreich.jpg'],
    ['Berlin', 'Berlin ist die Hauptstadt und ein Land der Bundesrepublik Deutschland und die größte Stadt des Landes.', 'Berlin.jpg'],
    ['Katze', 'Die Hauskatze ist ein zur Familie der Katzen gehörendes Raubtier und eines der beliebtesten Haustiere.', 'Katze.jpg'],
  ].map(([title, text, pic]) => ({ title, text: `<b>${title}</b>. ${text} <a href="Berlin">Berlin</a>`, pic })),
  redirects: { Erdmond: 'Mond' },
};
module.exports = { makeZim, GERMAN };
