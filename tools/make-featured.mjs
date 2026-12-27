// Saves the titles of each Wikipedia's featured articles (the ones its reviewers judged among the best) to
// src/data/featured.json (English) and featured-<language>.json. Today's discovery on Home comes from them: offline,
// from the ones in the offline library; online, for the Wikipedias whose daily feed has no featured article (Spanish,
// French, Italian, Portuguese). Run before a release (npm run offline-data) to refresh them; name languages to do only
// those: node tools/make-featured.mjs es fr
import { writeFileSync, mkdirSync } from 'node:fs';

const UA = { headers: { 'User-Agent': 'Encyclopedia 2000 build tool (+https://encyclopedia2000.com)' } };
// The category each Wikipedia keeps them in. (Italian's holds only categories by subject, so those are read too.)
const CATEGORY = {
  en: 'Featured articles', es: 'Wikipedia:Artículos destacados', fr: 'Article de qualité', de: 'Wikipedia:Exzellent',
  it: 'Voci in vetrina', pt: '!Artigos destacados',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// One request at a time; when Wikipedia says to slow down (429), waits as long as it asks.
async function ask(lang, params) {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`, UA);
    if (r.ok) { await sleep(300); return r.json(); }
    if (tries >= 6) throw new Error(`${lang}: HTTP ${r.status}`);
    await sleep(Math.max((Number(r.headers.get('retry-after')) || 0) * 1000, 3000 * 2 ** tries));
  }
}
async function members(lang, category) {
  const out = [];
  let more = {};
  do {
    const r = await ask(lang, { list: 'categorymembers', cmtitle: `Category:${category}`, cmnamespace: '0|14', cmlimit: '500', ...more });
    out.push(...(r.query?.categorymembers || []));
    more = r.continue;
  } while (more);
  return out;
}

mkdirSync('src/data', { recursive: true });
const asked = process.argv.slice(2);
for (const lang of asked.length ? asked : Object.keys(CATEGORY)) {
  const found = new Set(), seen = new Set(), queue = [CATEGORY[lang]];
  while (queue.length) {
    const c = queue.shift();
    if (seen.has(c)) continue;
    seen.add(c);
    for (const m of await members(lang, c)) {
      if (m.ns === 0) found.add(m.title);
      else if (lang === 'it') queue.push(m.title.replace(/^[^:]+:/, ''));
    }
  }
  if (found.size < 300) throw new Error(`${lang}: only ${found.size} featured articles; has its category moved?`);
  writeFileSync(`src/data/featured${lang === 'en' ? '' : '-' + lang}.json`, JSON.stringify([...found].sort()));
  console.log(`${lang}: saved ${found.size} featured articles (${seen.size} ${seen.size === 1 ? 'category' : 'categories'})`);
}
