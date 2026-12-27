// Saves each Wikipedia's "On this day" highlights for every date of the year to src/data/onthisday.js (English) and
// onthisday-<language>.js, for the Almanac and the Timeline when the app is offline. (A script, since the page's security policy lets it load scripts but not fetch
// its own files.) Run before a release (npm run offline-data) to refresh them.
// Name languages to do only those: node tools/make-onthisday.mjs es fr
// Each date keeps [year, text, article title] for its highlights; the whole year is about 1 MB in English, and less in
// the others, which choose fewer a day.
import { writeFileSync, mkdirSync } from 'node:fs';

const UA = 'Encyclopedia 2000 build tool (+https://encyclopedia2000.com)';
const pad = (n) => String(n).padStart(2, '0');
const dates = [];
for (let d = new Date(Date.UTC(2024, 0, 1)); d.getUTCFullYear() === 2024; d.setUTCDate(d.getUTCDate() + 1)) dates.push(`${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`);

// (A few dates have no highlights in Spanish and Italian: five of that date's events, spread over the years, stand in.)
const some = (list, n = 5) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor(i * list.length / n)]));
async function day(lang, md, type = 'selected') {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/feed/onthisday/${type}/${md}`, { headers: { 'User-Agent': UA } });
    if (r.ok) {
      const j = await r.json();
      if (type === 'selected' && !j.selected?.length) return day(lang, md, 'events');
      return (type === 'selected' ? j.selected : some(j.events || [])).map((o) => [o.year, o.text, (o.pages || [])[0]?.titles?.normalized || (o.pages || [])[0]?.title || '']);
    }
    if (tries >= 7) throw new Error(`${lang} ${md}: HTTP ${r.status}`);
    // When Wikipedia says to slow down (429), wait as long as it asks (Retry-After), or longer each time.
    const after = Number(r.headers.get('retry-after')) || 0;
    await new Promise((res) => setTimeout(res, Math.max(after * 1000, 3000 * 2 ** tries)));
  }
}

const asked = process.argv.slice(2);
for (const lang of asked.length ? asked : ['en', 'es', 'fr', 'de', 'it', 'pt']) {
  const out = {};
  let next = 0;
  // A few at a time, to go easy on Wikipedia's servers.
  await Promise.all([0, 1, 2].map(async () => {
    while (next < dates.length) {
      const md = dates[next++];
      out[md.replace('/', '-')] = await day(lang, md);
      await new Promise((res) => setTimeout(res, 250));
      if (Object.keys(out).length % 60 === 0) console.log(`${lang}: ${Object.keys(out).length} of ${dates.length}`);
    }
  }));
  const sorted = Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
  mkdirSync('src/data', { recursive: true });
  const json = JSON.stringify({ saved: new Date().toISOString().slice(0, 10), days: sorted });
  writeFileSync(`src/data/onthisday${lang === 'en' ? '' : '-' + lang}.js`, `// Made by tools/make-onthisday.mjs. Wikipedia's "On this day" highlights, CC BY-SA.
(window.E2K_ONTHISDAY = window.E2K_ONTHISDAY || {}).${lang} = ${json};
`);
  console.log(`${lang}: saved ${dates.length} dates, ${Math.round(json.length / 1024)} KB`);
}
