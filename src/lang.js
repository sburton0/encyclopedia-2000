// Wikipedia's languages (0.7). An article is named the same way everywhere in the app (Favorites, History, downloads,
// routes): an English one by its title ("Moon"), any other with its language in front ("de:Mond"). Wikipedia allows no
// title to start with a language code and a colon (it takes it as a link to that Wikipedia), so the two can't be
// confused, and everything saved before 0.7 is already right: a plain title is an English article.
// Used by the page (window.E2KLang) and by the main process (downloads.js).
(() => {
  // Per language: its own name; the prefix of a file's page and of pages that aren't articles (from each Wikipedia's
  // siteinfo, plus the English ones, which work everywhere); the closing sections the app leaves out, as in English.
  const EN_NS = 'Special|Help|Wikipedia|Template|Template talk|Category|Portal|Talk|User|User talk|Draft|Module|MediaWiki|Book|TimedText';
  const L = {
    en: { name: 'English', file: '', ns: '',
      drop: 'references|notes|citations|sources|bibliography|further reading|external links|footnotes|works cited|notes and references|references and notes|explanatory notes' },
    es: { name: 'Español', file: 'Archivo|Imagen', ns: 'Discusión|Usuario|Usuaria|Usuario discusión|Usuaria discusión|Plantilla|Ayuda|Categoría|Wikiproyecto|Módulo|Evento|Medio|Especial|WP|CAT|PR',
      drop: 'referencias|notas|notas y referencias|referencias y notas|bibliografía|bibliografía adicional|enlaces externos|fuentes|lecturas adicionales' },
    fr: { name: 'Français', file: 'Fichier', ns: 'Discussion|Utilisateur|Utilisatrice|Discussion utilisateur|Wikipédia|Modèle|Aide|Catégorie|Portail|Projet|Référence|Event|Sujet|Média|Spécial|WP',
      drop: 'notes et références|références|références et notes|notes|bibliographie|liens externes|sources|notes, sources et références' },
    de: { name: 'Deutsch', file: 'Datei|Bild', ns: 'Diskussion|Benutzer|Benutzerin|Benutzer Diskussion|Vorlage|Hilfe|Kategorie|Modul|Veranstaltung|Medium|Spezial|WP|WD|BD',
      drop: 'einzelnachweise|anmerkungen|einzelnachweise und anmerkungen|anmerkungen und einzelnachweise|weblinks|literatur|quellen|fußnoten|belege|nachweise' },
    it: { name: 'Italiano', file: 'Immagine', ns: 'Discussione|Utente|Discussioni utente|Aiuto|Categoria|Portale|Progetto|Bozza|Modulo|Evento|Media|Speciale|WP|CAT',
      drop: 'note|bibliografia|collegamenti esterni|altri progetti|fonti|note e riferimenti' },
    pt: { name: 'Português', file: 'Ficheiro|Arquivo|Imagem', ns: 'Discussão|Usuário|Usuária|Usuário\\(a\\)|Utilizador|Utilizadora|Utilizador\\(a\\)|Wikipédia|Predefinição|Ajuda|Categoria|Livro|Módulo|Evento|Tópico|Multimédia|Especial|WP|CAT|PRE',
      drop: 'referências|notas|notas e referências|referências e notas|bibliografia|ligações externas|links externos|leitura adicional|leituras adicionais|fontes' },
  };
  const ENGLISH = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese' };
  const codes = Object.keys(L);
  const others = codes.filter((c) => c !== 'en').join('|');
  const REF = new RegExp(`^(${others}):(.+)$`, 's');
  for (const c of codes) {
    const l = L[c];
    l.FILE = new RegExp(`^(${['File', 'Image', l.file].filter(Boolean).join('|')}):`, 'i');
    l.SKIP = new RegExp(`^(${[EN_NS, 'File', 'Image', l.file, l.ns].filter(Boolean).join('|')}):`, 'i');
    l.DROP = new RegExp(`^(${l.drop})$`, 'i');
  }
  // "de:Mond" → { lang: 'de', title: 'Mond' }; "Moon" → { lang: 'en', title: 'Moon' }.
  const parse = (ref) => { const m = REF.exec(String(ref)); return m ? { lang: m[1], title: m[2] } : { lang: 'en', title: String(ref) }; };
  const ref = (lang, title) => (lang === 'en' || !L[lang] ? String(title) : `${lang}:${title}`);
  const show = (r) => parse(r).title;
  const QUOTED = new RegExp(`“(?:${others}):`, 'g');
  const api = {
    codes, parse, ref, show,
    of: (r) => parse(r).lang,
    rules: (lang) => L[lang] || L.en,
    nameOf: (lang) => (L[lang] || L.en).name,
    english: (lang) => ENGLISH[lang] || ENGLISH.en,   // its name in English, for messages and screen readers
    // The language chosen for Wikipedia (the status bar's menu, or Options › Reading). Only the page keeps settings.
    chosen: () => { try { const v = JSON.parse(localStorage.getItem('e2k.wikiLang')); return L[v] ? v : 'en'; } catch { return 'en'; } },
    host: (lang) => `https://${L[lang] ? lang : 'en'}.wikipedia.org`,
    // A message naming articles in quotation marks, without their language prefixes.
    text: (msg) => (typeof msg === 'string' ? msg.replace(QUOTED, '“') : msg),
    // A file's title with English's prefix ("Datei:Mond.jpg" → "File:Mond.jpg"), which every Wikipedia and Commons take.
    file: (lang, t) => String(t || '').replace((L[lang] || L.en).FILE, 'File:'),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.E2KLang = api;
})();
