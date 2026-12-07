// The lab's test of an installed copy updating itself (the Windows installer's copy, or the Mac app in /Applications), run on
// the test machine by the lab agent ("npm run lab -- update-installed"), against a stand-in for GitHub on the same machine
// that serves the new release's files, so a release can be tested before it's published. The old version is the real app,
// installed the way a person would (the released installer, or the Mac zip), and is pointed at the stand-in by editing its
// resources/app-update.yml (provider "generic", with GitHub's one-range-per-request downloads and, on Windows, the same
// signature check); the update itself puts the release's own app-update.yml back, which is checked.
// Two rounds, each from a fresh install of the old version with a favorite saved:
//   Restart Now: the app downloads the update by itself, Restart Now is pressed (through the page, as its button does);
//     the app closes, the new version is installed and starts by itself.
//   Update on Close: the app downloads it by itself and is closed like a person would; the new version is installed, and
//     the next start is the new version.
//   Installer over it (when the new installer or .dmg is in --files): the old version with 0.5-style data (a flat
//     favorites list, the twelve recent titles, a theme) is closed, and the new one is installed over it the way a person
//     would: on Windows the new installer, silently; on the Mac the .dmg, quarantined as a download is, checked by
//     Gatekeeper, and its app copied over the old one (the quarantine then lifted, as the Open click does). The new
//     version keeps the favorites (on the My Articles page), the recent titles (History, under Earlier), and the theme,
//     and shows What's New (it's not a first run).
//   Quit mid-download (not with --github): the stand-in sends the update slowly; the app is closed a quarter of the way
//     in, then started again with the stand-in at full speed. The download must finish within 5 minutes of that start
//     (on the lab Mac, 0.5.6 once took over 16 minutes, until the start after), and closing then installs it.
// Both: the new version keeps the favorite and the settings. The stand-in's log shows whether the download was partial
// (a differential download: only the changed parts, by range requests) or the whole file.
//   node tools/lab/update-installed.js --old-dir <folder with the old installer .exe or Mac .zip>
//                                      --files <folder with latest.yml or latest-mac.yml, the new file, the blockmaps>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const HOME = os.homedir();
const resolve = (p) => (path.isAbsolute(p) ? p : path.join(HOME, p));
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
if (!WIN && !MAC) { console.log('Only on Windows and macOS (the Linux .deb doesn\'t update itself).'); process.exit(2); }
const OLD_DIR = resolve(opt('--old-dir')), FILES = resolve(opt('--files'));
// --github: the app updates from GitHub itself (after publishing): no stand-in, and no Installer over it round.
const GITHUB = args.includes('--github');
const OLD_RE = WIN ? /^Encyclopedia-2000-Installer-(.+)\.exe$/ : /^Encyclopedia-2000-(.+)-mac\.zip$/;
const oldName = fs.readdirSync(OLD_DIR).find((f) => OLD_RE.test(f));
if (!oldName) { console.log(`No old ${WIN ? 'installer' : 'Mac zip'} in ${OLD_DIR}`); process.exit(2); }
const OLD = path.join(OLD_DIR, oldName), OLD_VERSION = oldName.match(OLD_RE)[1];
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const RESULTS = path.join(HOME, 'e2k', 'tools', 'test', 'results', `update-installed-${stamp}`);
fs.mkdirSync(RESULTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, every = 1000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(every)) if (await fn()) return true; return !!(await fn()); };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const checks = [];
let group = '';
const check = (name, ok, detail) => { checks.push({ group, name, ok: !!ok, detail }); console.log(`  ${group} · ${name} … ${ok ? 'ok' : 'FAILED'}${!ok && detail ? ` (${detail})` : ''}`); return !!ok; };
const sh = (cmd, timeout = 120000) => execFileSync(WIN ? 'powershell' : '/bin/bash', WIN ? ['-NoProfile', '-NonInteractive', '-Command', cmd] : ['-c', cmd], { encoding: 'utf8', windowsHide: true, timeout }).trim();
const lit = (s) => (WIN ? `'${String(s).replace(/'/g, "''")}'` : `'${String(s).replace(/'/g, "'\\''")}'`);

// --- The platform ------------------------------------------------------------------------------------------------------
const LOCAL = process.env.LOCALAPPDATA || '';
const P = WIN ? {
  exe: path.join(LOCAL, 'Programs', 'encyclopedia-2000', 'Encyclopedia 2000.exe'),
  yml: path.join(LOCAL, 'Programs', 'encyclopedia-2000', 'resources', 'app-update.yml'),
  data: path.join(process.env.APPDATA || '', 'encyclopedia-2000'),
  pending: path.join(LOCAL, 'encyclopedia-2000-updater', 'pending'),
} : {
  app: '/Applications/Encyclopedia 2000.app',
  exe: '/Applications/Encyclopedia 2000.app/Contents/MacOS/Encyclopedia 2000',
  yml: '/Applications/Encyclopedia 2000.app/Contents/Resources/app-update.yml',
  data: path.join(HOME, 'Library', 'Application Support', 'encyclopedia-2000'),
  pending: path.join(HOME, 'Library', 'Caches', 'encyclopedia-2000-updater', 'pending'),
  shipit: path.join(HOME, 'Library', 'Caches', 'com.svid.encyclopedia2000.ShipIt'),
};
// The Mac: once electron-updater has the zip, Squirrel.Mac takes it (through a local server), unpacks it, checks its
// signature, and only then arms ShipIt to install it when the app quits, writing ShipIt's state file. Quitting before
// that installs nothing (the next quit will). (The unpacked app's Info.plist appears early, while it's still unpacking.)
const macReady = () => fs.existsSync(path.join(P.shipit, 'ShipItState.plist'));
const version = () => {
  try {
    return WIN ? sh(`(Get-Item -LiteralPath ${lit(P.exe)}).VersionInfo.ProductVersion`)
      : sh(`defaults read ${lit(path.join(P.app, 'Contents', 'Info'))} CFBundleShortVersionString`);
  } catch { return ''; }
};
const isVersion = (v, want) => !!v && (v === want || v.replace(/\.0$/, '') === want.replace(/-.*/, ''));
const running = () => {
  try {
    return WIN ? Number(sh(`@(Get-Process | Where-Object { $_.ProcessName -like 'Encyclopedia*' }).Count`)) > 0
      : sh(`pgrep -f ${lit(P.exe)} || true`).length > 0;
  } catch { return false; }
};
const windowUp = () => {
  try {
    return WIN ? Number(sh(`@(Get-Process | Where-Object { $_.MainWindowTitle -like '*Encyclopedia 2000*' }).Count`)) > 0 : running();
  } catch { return false; }
};
const kill = () => { try { sh(WIN ? `Get-Process | Where-Object { $_.ProcessName -like 'Encyclopedia*' } | Stop-Process -Force; 'ok'` : `pkill -f ${lit(P.exe)}; true`); } catch {} };
// Closing it as a person would (its window's close button on Windows, Quit on the Mac): the app quits, and the update
// installs on the way out.
// On Windows it sends WM_CLOSE to the app's visible, titled windows. (Not Process.CloseMainWindow: Windows sometimes
// reports one of Electron's hidden, untitled windows as the main window, and then nothing closed, the app kept running,
// and "Closing it installs" failed although closing the real window installs the update; 0.6.2 from GitHub.)
const CLOSE_WIN = `Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public class E2KClose { public delegate bool CB(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumWindows(CB cb, IntPtr l);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }
'@
$ids = @(Get-Process | Where-Object { $_.ProcessName -like 'Encyclopedia*' } | ForEach-Object Id)
$n = 0
[void][E2KClose]::EnumWindows({ param($h, $l) $p = 0; [void][E2KClose]::GetWindowThreadProcessId($h, [ref]$p)
  $t = New-Object Text.StringBuilder 256; [void][E2KClose]::GetWindowText($h, $t, 256)
  if ($ids -contains $p -and [E2KClose]::IsWindowVisible($h) -and "$t" -like '*Encyclopedia 2000*') { [void][E2KClose]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero); $script:n++ }
  $true }, [IntPtr]::Zero)
"closed $n"`;
const close = () => {
  try { sh(WIN ? CLOSE_WIN : `osascript -e 'quit app "Encyclopedia 2000"'`); } catch {}
};
const signature = () => {
  try {
    return WIN ? sh(`$s=Get-AuthenticodeSignature -LiteralPath ${lit(P.exe)}; "$($s.Status) $($s.SignerCertificate.Subject)"`)
      : sh(`codesign --verify --deep --strict ${lit(P.app)} 2>&1 && spctl -a -vv ${lit(P.app)} 2>&1 | tr '\\n' ' '`);
  } catch (e) { return String(e.stdout || e.message); }
};
const signedOk = (s) => (WIN ? /^Valid .*Scott Burton/.test(s) : /accepted/.test(s) && /Notarized Developer ID/.test(s));
async function installOld() {
  kill();
  await sleep(2000);
  if (WIN) {
    // The released installer, silently, as electron-updater runs one (the same per-user install).
    execFileSync(OLD, ['/S'], { timeout: 300000, windowsHide: true });
    await sleep(3000);
  } else {
    fs.rmSync(P.app, { recursive: true, force: true });
    sh(`ditto -x -k ${lit(OLD)} /Applications`, 300000);
  }
  kill();
  // Windows: only the downloaded update goes; the installer's own copy beside it is what a partial download builds on.
  // Mac: the whole cache goes (a partial download builds on the last update's zip, which a fresh install doesn't have),
  // and Squirrel.Mac's own folder too.
  // (Also the blockmap electron-updater 6.8.10 on keeps from the last update: after installing an older version over it,
  // it no longer matches the installer's copy, and the next download would be whole. It doesn't happen when updating.)
  if (WIN) for (const f of [P.pending, path.join(path.dirname(P.pending), 'current.blockmap')]) fs.rmSync(f, { recursive: true, force: true });
  else for (const d of [path.dirname(P.pending), P.shipit]) fs.rmSync(d, { recursive: true, force: true });
}

// The app, started as a person starts it: on Windows its .exe; on the Mac through Launch Services (`open`, like Finder or
// the Dock), which Squirrel.Mac's install on quit relies on, with the test's settings passed by `open --env`.
function start(env = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('E2K_')));
  if (MAC) {
    spawn('/usr/bin/open', ['-n', ...Object.entries(env).flatMap(([k, v]) => ['--env', `${k}=${v}`]), P.app], { env: clean, detached: true, stdio: 'ignore' }).unref();
    return;
  }
  spawn(P.exe, [], { env: { ...clean, ...env }, detached: true, stdio: 'ignore', cwd: path.dirname(P.exe) }).unref();
}
// The app's test hook: runs a script in the page after a delay, writes its result, and quits.
async function hook(js, name, delay = 15000) {
  const out = path.join(RESULTS, `${name}.json`);
  fs.rmSync(out, { force: true });
  start({ E2K_CAPTURE: path.join(RESULTS, `${name}.png`), E2K_EVAL: js, E2K_EVAL_OUT: out, E2K_DELAY: String(delay), E2K_MUTE: '1' });
  await until(() => fs.existsSync(out), delay + 180000);
  await until(() => !running(), 60000);
  return readJson(out);
}
const FAV = [{ title: 'Lab test favorite', desc: 'Saved before the update' }];
const SET_FAV = `localStorage.setItem('e2k.favorites', ${JSON.stringify(JSON.stringify(FAV))}); localStorage.getItem('e2k.favorites')`;
const GET = `({ favorites: localStorage.getItem('e2k.favorites'), agent: navigator.userAgent })`;
// Waits until the update is downloaded, then presses Restart Now (what its button does); after a restart into the new
// version (which on Windows inherits these settings) it finds nothing to update and just reports.
const RESTART_NOW = `(async () => {
  const end = Date.now() + 15 * 60 * 1000;
  let s = await e2k.update.state();
  while (Date.now() < end && !['ready', 'none', 'error'].includes(s.state)) { await new Promise((r) => setTimeout(r, 1000)); s = await e2k.update.state(); }
  if (s.state === 'ready') e2k.update.install();
  return { state: s.state, version: s.version, agent: navigator.userAgent };
})()`;
// 0.5's data: the flat favorites list, the recent titles, a theme.
const RECENT = ['Moon', 'Saturn', 'Honey bee'];
const SEED = `localStorage.setItem('e2k.favorites', ${JSON.stringify(JSON.stringify(FAV))}); localStorage.setItem('e2k.recent', ${JSON.stringify(JSON.stringify(RECENT))});
  localStorage.setItem('e2k.theme', '"aurora"'); localStorage.getItem('e2k.recent')`;
const LOOK = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const whatsNew = !!document.querySelector('.dialog.whatsnew');
  document.querySelectorAll('.overlay').forEach((o) => o.remove());
  E2K.go('myarticles/favorites'); await wait(2000);
  const fav = document.body.innerText;
  E2K.go('myarticles/history'); await wait(2000);
  const hist = document.body.innerText;
  return { agent: navigator.userAgent, whatsNew, favPage: fav.includes(${JSON.stringify(FAV[0].title)}),
    history: ${JSON.stringify(RECENT)}.filter((t) => hist.includes(t)), earlier: /Earlier/.test(hist), theme: localStorage.getItem('e2k.theme') };
})()`;
const agentVersion = (a) => ((a || '').match(/encyclopedia-?2000\/(\S+)/i) || [])[1] || '';

// --- The stand-in for GitHub -------------------------------------------------------------------------------------------
const feedFile = fs.readdirSync(FILES).find((f) => (WIN ? /^latest\.yml$/ : /^latest-mac\.yml$/).test(f));
if (!feedFile) { console.log(`No ${WIN ? 'latest.yml' : 'latest-mac.yml'} in ${FILES}`); process.exit(2); }
const feed = fs.readFileSync(path.join(FILES, feedFile), 'utf8');
const NEW_VERSION = (feed.match(/^version:\s*(.+)$/m) || [])[1].trim();
const NEW_FILE = (feed.match(/^path:\s*(.+)$/m) || [])[1].trim();
const log = [];
// Quit mid-download: the new file is sent at this many bytes a second (0: full speed), and `sent` counts what's gone out.
let slow = 0, sent = 0;
// While a favorite is saved first, the stand-in has no release (so the app starts no download of its own then).
let quiet = false;
function send(res, file, from, to) {
  if (!slow) return fs.createReadStream(file, { start: from, end: to }).on('data', (c) => { sent += c.length; }).pipe(res);
  const fd = fs.openSync(file, 'r');
  let at = from;
  const tick = () => {
    if (res.destroyed || at > to) { fs.closeSync(fd); return res.end(); }
    const n = Math.min(Math.ceil(slow / 10), to - at + 1), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, at);
    at += n; sent += n;
    if (res.write(b)) setTimeout(tick, 100); else res.once('drain', () => setTimeout(tick, 100));
  };
  res.on('close', () => { at = to + 1; });
  tick();
}
const server = http.createServer((req, res) => {
  const name = path.basename(decodeURIComponent(req.url.split('?')[0]));
  const entry = { method: req.method, name, range: req.headers.range || '', status: 200, bytes: 0 };
  log.push(entry);
  // Any channel's feed (latest.yml, beta.yml, latest-mac.yml…) is the new release's.
  if (/\.yml$/.test(name) && quiet) { entry.status = 404; res.statusCode = 404; return res.end(); }
  if (/\.yml$/.test(name)) { const b = Buffer.from(feed); entry.bytes = b.length; return res.end(b); }
  const file = path.join(FILES, name);
  if (!name || !fs.existsSync(file)) { entry.status = 404; res.statusCode = 404; return res.end(); }
  const size = fs.statSync(file).size;
  const m = /^bytes=(\d+)-(\d*)$/.exec(entry.range);
  if (m) {
    const from = Number(m[1]), to = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    entry.status = 206;
    entry.bytes = to - from + 1;
    res.writeHead(206, { 'Content-Range': `bytes ${from}-${to}/${size}`, 'Content-Length': entry.bytes, 'Accept-Ranges': 'bytes' });
    return send(res, file, from, to);
  }
  if (entry.range) { entry.status = 416; res.statusCode = 416; return res.end(); }   // GitHub sends one range per request too
  entry.bytes = size;
  res.writeHead(200, { 'Content-Length': size, 'Accept-Ranges': 'bytes' });
  send(res, file, 0, size - 1);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const releaseYml = () => { try { return fs.readFileSync(P.yml, 'utf8'); } catch { return ''; } };
  const pointAtStandIn = () => {
    const publisher = (releaseYml().match(/^publisherName:[\s\S]*?(?=^\S|$(?![\s\S]))/m) || [''])[0];
    fs.writeFileSync(P.yml, `provider: generic\nurl: ${origin}\nuseMultipleRangeRequest: false\nupdaterCacheDirName: encyclopedia-2000-updater\n${publisher}`);
  };
  const newSize = fs.statSync(path.join(FILES, NEW_FILE)).size;
  const download = () => {
    const got = log.filter((e) => e.name === NEW_FILE && e.method === 'GET');
    const ranges = got.filter((e) => e.status === 206).length, bytes = got.reduce((n, e) => n + e.bytes, 0);
    return { ranges, bytes, whole: got.some((e) => e.status === 200), text: `${(bytes / 1048576).toFixed(1)} of ${(newSize / 1048576).toFixed(1)} MB${ranges ? ` in ${ranges} ranges` : ''}` };
  };
  // Windows builds on the installer's own copy, so a partial download is expected. A fresh Mac install has no earlier
  // update zip to build on, so there it's only reported.
  const partial = () => {
    const d = download();
    if (GITHUB) return check('…downloaded from GitHub (its size isn’t measured here)', true);
    if (WIN) check(`…a partial download (only the changed parts): ${d.text}`, d.ranges > 0 && !d.whole);
    else check(`…downloaded ${d.text}${d.ranges ? '' : ' (whole: a fresh install has no earlier update to build on)'}`, true);
  };

  const installer = fs.readdirSync(FILES).find((f) => (WIN ? f === NEW_FILE && /\.exe$/.test(f) : /^Encyclopedia-2000-.+\.dmg$/.test(f)));
  const downloaded = () => (WIN ? ((readJson(path.join(P.pending, 'update-info.json')) || {}).fileName || '').includes(NEW_VERSION) : macReady());
  for (const how of ['Restart Now', 'Update on Close', ...(GITHUB ? [] : ['Quit mid-download']), ...(installer && !GITHUB ? ['Installer over it'] : [])]) {
    group = how;
    log.length = 0;
    if (how === 'Quit mid-download') {
      try {
        await installOld();
        check(`${OLD_VERSION} installed`, isVersion(version(), OLD_VERSION), version());
        pointAtStandIn();
        quiet = true;
        check('A favorite saved', (await hook(SET_FAV, 'mid-favorite')) === JSON.stringify(FAV));
        quiet = false;
        for (const f of [P.pending, ...(MAC ? [P.shipit] : [])]) fs.rmSync(f, { recursive: true, force: true });
        // About 2 minutes for the whole file; a differential download (Windows) needs less, so it's cut by bytes sent.
        slow = Math.max(256 * 1024, Math.round(newSize / 120));
        sent = 0;
        start();
        check('It starts', await until(windowUp, 120000));
        const target = Math.round(newSize / 4);
        const partway = await until(() => sent >= Math.min(target, 8 * 1048576), 10 * 60 * 1000, 500);
        close();
        const closed = await until(() => !running(), 60000);
        if (!closed) kill();
        await sleep(2000);
        const pending = (() => { try { return fs.readdirSync(P.pending).map((f) => `${f} ${(fs.statSync(path.join(P.pending, f)).size / 1048576).toFixed(1)} MB`).join(', '); } catch { return '(none)'; } })();
        check(`Closed partway through the download (${(sent / 1048576).toFixed(1)} MB sent)`, partway && !downloaded(), `closed by itself: ${closed}; left in the cache: ${pending}`);
        // Started again, at full speed: the download has to finish soon (resumed or started over, either is fine).
        slow = 0;
        log.length = 0;
        const t0 = Date.now();
        start();
        check('It starts again', await until(windowUp, 120000));
        const done = await until(downloaded, 5 * 60 * 1000, 2000);
        const d = download();
        check(`…and finishes downloading ${NEW_VERSION} within 5 minutes`, done, `${Math.round((Date.now() - t0) / 1000)} s; this time ${d.text}${d.whole ? ', the whole file' : ''}`);
        await sleep(5000);
        close();
        check(`Closing it installs ${NEW_VERSION}`, await until(() => isVersion(version(), NEW_VERSION) && !running(), 300000, 2000), version());
        await sleep(3000);
        const after = await hook(GET, 'mid-after');
        check(`The next start is ${NEW_VERSION}, and the favorite is kept`, after && isVersion(agentVersion(after.agent), NEW_VERSION) && after.favorites === JSON.stringify(FAV), JSON.stringify(after));
      } catch (e) {
        check('Ran to the end', false, e.message);
      }
      slow = 0;
      fs.writeFileSync(path.join(RESULTS, `${how}-requests.json`), JSON.stringify(log, null, 1));
      kill();
      continue;
    }
    if (how === 'Installer over it') {
      try {
        await installOld();
        check(`${OLD_VERSION} installed`, isVersion(version(), OLD_VERSION), version());
        check('0.5-style favorites, recent titles, and a theme saved', (await hook(SEED, 'over-seed')) === JSON.stringify(RECENT));
        const settings0 = readJson(path.join(P.data, 'settings.json')) || {};
        const file = path.join(FILES, installer);
        if (WIN) {
          execFileSync(file, ['/S'], { timeout: 300000, windowsHide: true });
          await sleep(3000);
          kill();
        } else {
          // Marked as Safari marks a download; Gatekeeper's verdict on the .dmg, then on the app copied from it.
          sh(`xattr -w com.apple.quarantine "0083;$(printf %x $(date +%s));Safari;" ${lit(file)}`);
          const dmgOk = sh(`spctl -a -t open --context context:primary-signature -vv ${lit(file)} 2>&1 || true`);
          check('Gatekeeper accepts the downloaded .dmg', /accepted/.test(dmgOk) && /Notarized Developer ID/.test(dmgOk), dmgOk.replace(/\n/g, ' '));
          const mnt = '/tmp/e2k-dmg';
          sh(`hdiutil detach ${lit(mnt)} -force >/dev/null 2>&1; mkdir -p ${lit(mnt)} && hdiutil attach -nobrowse -readonly -mountpoint ${lit(mnt)} ${lit(file)} >/dev/null`, 300000);
          fs.rmSync(P.app, { recursive: true, force: true });
          sh(`ditto ${lit(path.join(mnt, 'Encyclopedia 2000.app'))} ${lit(P.app)}`, 300000);
          sh(`hdiutil detach ${lit(mnt)} -force >/dev/null`);
          const q = sh(`xattr -p com.apple.quarantine ${lit(P.app)} 2>/dev/null || (xattr -w com.apple.quarantine "0083;$(printf %x $(date +%s));Safari;" ${lit(P.app)} && echo added)`);
          const appOk = sh(`spctl -a -vv ${lit(P.app)} 2>&1 || true`);
          check('Gatekeeper accepts the app, quarantined as a download', /accepted/.test(appOk) && /Notarized Developer ID/.test(appOk), `${appOk.replace(/\n/g, ' ')} (quarantine: ${q})`);
          sh(`xattr -dr com.apple.quarantine ${lit(P.app)}`);
        }
        check(`${NEW_VERSION} is installed over it`, isVersion(version(), NEW_VERSION), version());
        check('…signed as released', signedOk(signature()), signature());
        const after = await hook(LOOK, 'over-after', 20000);
        check(`It starts as ${NEW_VERSION}`, after && isVersion(agentVersion(after.agent), NEW_VERSION), JSON.stringify(after));
        // What's New shows after updating to the release it's for (WHATS_NEW.version in the app's whats-new.js: 0.6, 0.6.3…),
        // once; other releases don't change it. (Read from ~/e2k, the code being tested.)
        const release = (v) => v.split('-')[0].replace(/\.0$/, '');
        let wn = '';
        try { wn = (/version: '([\d.]+)'/.exec(fs.readFileSync(path.join(HOME, 'e2k', 'src', 'parts', 'whats-new.js'), 'utf8')) || [])[1] || ''; } catch {}
        if (release(NEW_VERSION) === wn) check(`What’s New shows (it’s ${wn}’s, and this isn’t a first run)`, after?.whatsNew);
        else check(`No What’s New (it’s ${wn || '?'}’s, not ${release(NEW_VERSION)}’s)`, after && !after.whatsNew);
        check('The favorite is on the My Articles page', after?.favPage);
        check('The recent titles are in History, under Earlier', after?.history.length === RECENT.length && after.earlier, JSON.stringify(after?.history));
        check('The theme is kept', after?.theme === '"aurora"', after?.theme);
        const settings1 = readJson(path.join(P.data, 'settings.json')) || {};
        check('Settings kept', Object.keys(settings0).filter((k) => !['bounds', 'maximized'].includes(k)).every((k) => JSON.stringify(settings0[k]) === JSON.stringify(settings1[k])), JSON.stringify(settings1));
      } catch (e) {
        check('Ran to the end', false, e.message);
      }
      kill();
      continue;
    }
    try {
      await installOld();
      check(`${OLD_VERSION} installed`, isVersion(version(), OLD_VERSION), version());
      const original = releaseYml();
      check('…it updates from GitHub (its app-update.yml)', /provider: github/.test(original), original.replace(/\n/g, ' '));
      check('A favorite saved', (await hook(SET_FAV, `${how}-favorite`)) === JSON.stringify(FAV));
      const settings0 = readJson(path.join(P.data, 'settings.json')) || {};
      if (!GITHUB) pointAtStandIn();
      const t0 = Date.now();
      if (how === 'Restart Now') {
        const out = path.join(RESULTS, 'restart-now.json');
        fs.rmSync(out, { force: true });
        start({ E2K_CAPTURE: path.join(RESULTS, 'restart-now.png'), E2K_EVAL: RESTART_NOW, E2K_EVAL_OUT: out, E2K_DELAY: '3000', E2K_EVAL_WAIT: '30000', E2K_MUTE: '1' });
        const ready = await until(() => (readJson(out) || {}).state === 'ready', 16 * 60 * 1000, 2000);
        check(`It finds ${NEW_VERSION} and downloads it by itself`, ready, `${Math.round((Date.now() - t0) / 1000)} s, ${JSON.stringify(readJson(out))}`);
        partial();
        check(`Restart Now: ${NEW_VERSION} is installed`, await until(() => isVersion(version(), NEW_VERSION), 300000, 2000), version());
        // The new version starts by itself (on Windows the installer starts it through its shortcut, so without the test's
        // settings; it's the installed .exe, which is now the new version).
        check('…and starts by itself', await until(windowUp, 180000, 2000));
        await sleep(5000);
        close();
        await until(() => !running(), 30000);
        kill();
      } else {
        start();
        check('It starts', await until(windowUp, 120000));
        const info = path.join(P.pending, 'update-info.json');
        const got = await until(() => ((readJson(info) || {}).fileName || '').includes(NEW_VERSION), 16 * 60 * 1000, 2000);
        check(`It finds ${NEW_VERSION} and downloads it by itself`, got, `${Math.round((Date.now() - t0) / 1000)} s, ${JSON.stringify(readJson(info))}`);
        partial();
        // (On the Mac, electron-updater then hands the download to Squirrel.Mac, which fetches it once more, locally.)
        if (MAC) check('…and Squirrel.Mac has it ready', await until(macReady, 300000, 2000));
        await sleep(5000);
        close();
        check(`Closing it installs ${NEW_VERSION}`, await until(() => isVersion(version(), NEW_VERSION) && !running(), 300000, 2000), version());
        await sleep(3000);
      }
      check('…signed as released', signedOk(signature()), signature());
      check('…with the release\'s own app-update.yml again (GitHub)', /provider: github/.test(releaseYml()) && !releaseYml().includes('127.0.0.1'), releaseYml().replace(/\n/g, ' '));
      const after = await hook(GET, `${how}-after`);
      check(`The next start is ${NEW_VERSION}, and the favorite is kept`, after && isVersion(agentVersion(after.agent), NEW_VERSION) && after.favorites === JSON.stringify(FAV), JSON.stringify(after));
      const settings1 = readJson(path.join(P.data, 'settings.json')) || {};
      check('Settings kept', Object.keys(settings0).filter((k) => !['bounds', 'maximized'].includes(k)).every((k) => JSON.stringify(settings0[k]) === JSON.stringify(settings1[k])), JSON.stringify(settings1));
    } catch (e) {
      check('Ran to the end', false, e.message);
    }
    fs.writeFileSync(path.join(RESULTS, `${how}-requests.json`), JSON.stringify(log, null, 1));
    kill();
  }
  server.close();

  const groups = [...new Set(checks.map((c) => c.group))];
  const bad = new Set(checks.filter((c) => !c.ok).map((c) => c.group));
  const passed = groups.length - bad.size;
  const md = [`# Installed update: ${path.basename(OLD)} (${OLD_VERSION}) → ${NEW_FILE} (${NEW_VERSION})${GITHUB ? ', from GitHub' : ''}`, '',
    `${new Date().toLocaleString()} on ${os.hostname()}, ${os.platform()} ${os.release()}.`, '', `${passed} of ${groups.length} passed.`, ''];
  for (const g of groups) {
    md.push(`### ${bad.has(g) ? '✗' : '✓'} ${g}`, '');
    for (const c of checks.filter((x) => x.group === g)) md.push(`- ${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
    md.push('');
  }
  fs.writeFileSync(path.join(RESULTS, 'report.md'), md.join('\n'));
  console.log(`  ${passed} of ${groups.length} passed. Report: ${path.join(RESULTS, 'report.md')}`);
  process.exit(bad.size ? 1 : 0);
})().catch((e) => { console.log(`  FAILED: ${e.stack}`); process.exit(1); });
