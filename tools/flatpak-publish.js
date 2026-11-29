// Publishes a release to Encyclopedia 2000's own Flatpak repository (https://flatpak.encyclopedia2000.com, a Cloudflare R2
// bucket), for Fedora, Arch, openSUSE, and any Linux with Flatpak. Run after apt:publish, with the same .deb.
//
//   npm run flatpak:publish -- dist/Encyclopedia-2000-0.6.2-beta-linux-amd64.deb     build, sign, upload, check
//   npm run flatpak:publish -- <deb> --dry [--url http://192.168.1.x:8090/]            build and sign with a test key only
//   (--dry --test-build: a lab test's newer build, which has no release notes in the metainfo)
//
// 1. Builds the Flatpak from the .deb in WSL (tools/flatpak/build.sh, the manifest in flatpak/), as a new commit in the
//    repository kept at ~/e2k-flatpak/repo in WSL between releases, signs it with the Flatpak key (Scott's, in WSL's
//    gpg; gpg asks for its passphrase in this terminal), and checks it as a user's Flatpak would.
// 2. Writes encyclopedia-2000.flatpakref (the website's download: installs the app, adds this repository, and the
//    runtime from Flathub) and encyclopedia-2000.flatpakrepo (the repository alone) into it.
// 3. Uploads what's new: objects and deltas first (they never change), the summary and refs last, so nobody sees a
//    summary pointing at something that isn't there yet. Then checks what the world sees.
// 4. Attaches the .flatpakref to the version's GitHub release (gh), so the Releases page offers the Flatpak too. It's
//    the same small file as the website's: it installs from our repository, and the app updates from there.
// Uploading needs the bucket's API token, from Scott's password manager, in his own terminal (as for apt:publish):
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY   (and R2_FLATPAK_BUCKET, default encyclopedia2000-flatpak)
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawnSync } = require('child_process');
const { sigv4 } = require('./apt-publish');

const REPO = path.resolve(__dirname, '..');
const KEY = 'CF2B63A46B0708BB138B12ED1D273F38DAD50A1F';   // Encyclopedia 2000 (Flatpak repository) <hello@encyclopedia2000.com>
const SITE = 'https://flatpak.encyclopedia2000.com/';
const ID = 'com.encyclopedia2000.Encyclopedia2000';

// ---- the .flatpakref and .flatpakrepo -------------------------------------------------------------------------------
// An ASCII-armored public key as Flatpak wants it: the binary key in base64 (the armor's body, without its checksum).
function armorToBase64(asc) {
  const body = String(asc).replace(/\r/g, '').split('\n\n').slice(1).join('\n\n').split('\n-----END')[0];
  return body.split('\n').filter((l) => l && !l.startsWith('=')).join('');
}
const refFile = ({ url, gpgKey }) => [
  '[Flatpak Ref]', `Name=${ID}`, 'Branch=stable', 'Title=Encyclopedia 2000', `Url=${url}`, 'SuggestRemoteName=encyclopedia2000',
  'Homepage=https://encyclopedia2000.com', 'Icon=https://encyclopedia2000.com/images/icon-256.png',
  // The runtime (org.freedesktop.Platform and Electron's base) comes from Flathub; Flatpak adds it if it's missing.
  'RuntimeRepo=https://dl.flathub.org/repo/flathub.flatpakrepo', 'IsRuntime=false', `GPGKey=${gpgKey}`, '',
].join('\n');
const repoFile = ({ url, gpgKey }) => [
  '[Flatpak Repo]', 'Title=Encyclopedia 2000', `Url=${url}`, 'Homepage=https://encyclopedia2000.com',
  'Comment=Encyclopedia 2000, the CD-ROM encyclopedia reborn with today’s Wikipedia', `GPGKey=${gpgKey}`, '',
].join('\n');

// ---- what to upload, in what order ----------------------------------------------------------------------------------
// Objects and static deltas are named by their content: never changed, cached forever, and uploaded only once
// (`uploaded` lists the ones already there). Everything else (the summary, refs, config, the indexes) is uploaded every
// time, after them, with the summary files last.
const immutable = (k) => /^(objects|deltas)\//.test(k);
const LAST = ['summary.idx', 'summary.idx.sig', 'summary', 'summary.sig'];
function uploadPlan(files, uploaded = new Set()) {
  const rank = (k) => (immutable(k) ? 0 : LAST.includes(k) ? 2 + LAST.indexOf(k) : k.startsWith('summaries/') ? 1.5 : 1);
  return files.filter((k) => !/^(tmp|state|extensions)\//.test(k) && !(immutable(k) && uploaded.has(k)))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
const cacheControl = (k) => (immutable(k) ? 'public, max-age=31536000, immutable' : 'public, max-age=60');
const contentType = (k) => (/\.flatpakref$/.test(k) ? 'application/vnd.flatpak.ref' : /\.flatpakrepo$/.test(k) ? 'application/vnd.flatpak.repo' : 'application/octet-stream');

// ---- R2 -------------------------------------------------------------------------------------------------------------
function request(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
async function put(cred, key, body) {
  const host = `${cred.account}.r2.cloudflarestorage.com`;
  const p = `/${cred.bucket}/${key}`;
  const signed = sigv4({ method: 'PUT', host, path: p, accessKey: cred.id, secretKey: cred.secret, body, headers: { 'content-type': contentType(key), 'cache-control': cacheControl(key) } });
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await request('PUT', `https://${host}${p}`, signed, body);
      if (r.status === 200) return;
      throw new Error(`HTTP ${r.status} ${r.body.toString().slice(0, 300)}`);
    } catch (e) {
      if (attempt >= 3) throw new Error(`Upload of ${key} failed: ${e.message}`);
    }
  }
}

// ---- GitHub -----------------------------------------------------------------------------------------------------------
// The release's tag, from the .deb's name: Encyclopedia-2000-0.6.2-beta-linux-amd64.deb → v0.6.2-beta.
function releaseTag(deb) {
  const m = /Encyclopedia-2000-(\d+\.\d+(?:\.\d+)?(?:-[a-z0-9.]+)?)-linux-amd64\.deb$/i.exec(path.basename(deb));
  return m ? `v${m[1]}` : null;
}

// ---- WSL ----------------------------------------------------------------------------------------------------------------
const toWsl = (p) => path.resolve(p).replace(/^([A-Za-z]):\\/, (_, d) => `/mnt/${d.toLowerCase()}/`).replace(/\\/g, '/');
function wsl(script, opts = {}) {
  const r = spawnSync('wsl', ['-e', 'bash', '-lc', script], { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || '').trim() || `WSL failed (${r.status})`);
  return (r.stdout || '').trim();
}
function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, base, out);
    else if (e.isFile()) out.push(path.relative(base, f).replace(/\\/g, '/'));
  }
  return out;
}

// ---- main -----------------------------------------------------------------------------------------------------------
async function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const flag = (k) => { const i = args.indexOf(k); if (i < 0) return false; args.splice(i, 1); return true; };
  const dry = flag('--dry');
  const testBuild = flag('--test-build');
  if (testBuild && !dry) { console.error('--test-build is only for --dry.'); process.exit(2); }
  const url = opt('--url') || SITE;
  const deb = args[0];
  if (!deb || !/\.deb$/.test(deb) || !fs.existsSync(deb)) { console.error('Usage: npm run flatpak:publish -- <the .deb> [--dry] [--url <repository url>]'); process.exit(2); }
  const cred = { account: process.env.R2_ACCOUNT_ID, id: process.env.R2_ACCESS_KEY_ID, secret: process.env.R2_SECRET_ACCESS_KEY, bucket: process.env.R2_FLATPAK_BUCKET || 'encyclopedia2000-flatpak' };
  if (!dry && !(cred.account && cred.id && cred.secret)) {
    console.error('Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY in this terminal first (from your password manager), or use --dry.');
    process.exit(2);
  }

  // The repository in WSL: the real one, or (--dry) a separate one signed with a throwaway test key.
  const home = wsl('echo $HOME');
  const top = `${home}/${dry ? 'e2k-flatpak-dry' : 'e2k-flatpak'}`;
  const repoWsl = `${top}/repo`;
  let key = KEY, gpgHome = '', asc;
  if (dry) {
    gpgHome = `${top}/gnupg`;
    wsl(`mkdir -p ${top} && if [ ! -d ${gpgHome} ]; then mkdir -m 700 ${gpgHome} && gpg --homedir ${gpgHome} --batch --passphrase '' --quick-generate-key "Encyclopedia 2000 test key (not for publishing)" ed25519 sign never; fi`);
    key = wsl(`gpg --homedir ${gpgHome} --with-colons --list-secret-keys | awk -F: '/^fpr/{print $10; exit}'`);
    asc = wsl(`gpg --homedir ${gpgHome} --armor --export ${key}`);
  } else {
    asc = fs.readFileSync(path.join(REPO, 'build', 'linux', 'flatpak-key.asc'), 'utf8');
    // A new local repository while the live one already has releases would start the history over: stop.
    if (wsl(`[ -d ${repoWsl}/objects ] && echo yes || echo no`) === 'no') {
      const live = await request('GET', `${SITE}summary?check=${Date.now()}`, {});
      if (live.status === 200) throw new Error(`The live repository already has releases, but there's no local copy at ${repoWsl}. Copy it down first (ostree pull --mirror) rather than starting over.`);
    }
  }

  console.log(dry ? 'Building with a test key (--dry)…' : 'Building and signing (gpg asks for the Flatpak key’s passphrase)…');
  const b = spawnSync('wsl', ['-e', 'bash', toWsl(path.join(REPO, 'tools', 'flatpak', 'build.sh')), toWsl(deb), repoWsl, key, gpgHome, testBuild ? 'test' : ''], { stdio: 'inherit' });
  if (b.status !== 0) throw new Error('The build or its checks failed (above).');

  const gpgKey = armorToBase64(asc);
  const repoWin = wsl(`wslpath -w ${repoWsl}`);
  fs.writeFileSync(path.join(repoWin, 'encyclopedia-2000.flatpakref'), refFile({ url, gpgKey }));
  fs.writeFileSync(path.join(repoWin, 'encyclopedia-2000.flatpakrepo'), repoFile({ url, gpgKey }));
  fs.writeFileSync(path.join(repoWin, 'encyclopedia-2000-flatpak.asc'), asc.endsWith('\n') ? asc : asc + '\n');
  console.log(`Built and signed in ${repoWsl} (in WSL).`);
  if (dry) { console.log(`To try it: serve ${repoWsl} at ${url} and open ${url}encyclopedia-2000.flatpakref`); return; }

  const stateFile = path.join(path.dirname(repoWin), 'uploaded.json');
  let uploaded = new Set();
  try { uploaded = new Set(JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch {}
  const plan = uploadPlan(walk(repoWin), uploaded);
  console.log(`Uploading ${plan.length} files (${plan.filter(immutable).length} new objects and deltas)…`);
  let done = 0;
  const firstPart = plan.filter(immutable), rest = plan.filter((k) => !immutable(k));
  // Objects in parallel (8 at a time); then the rest one by one, in order.
  for (let i = 0; i < firstPart.length; i += 8) {
    await Promise.all(firstPart.slice(i, i + 8).map(async (k) => { await put(cred, k, fs.readFileSync(path.join(repoWin, k))); uploaded.add(k); }));
    done += firstPart.slice(i, i + 8).length;
    if (done % 200 < 8) process.stdout.write(`  ${done} of ${firstPart.length}\r`);
    fs.writeFileSync(stateFile, JSON.stringify([...uploaded]));
  }
  for (const k of rest) { process.stdout.write(`Uploading ${k}… `); await put(cred, k, fs.readFileSync(path.join(repoWin, k))); console.log('done'); }

  const live = await request('GET', `${SITE}summary?check=${Date.now()}`, {});
  const same = live.status === 200 && live.body.equals(fs.readFileSync(path.join(repoWin, 'summary')));
  console.log(same ? `${SITE} is serving the new release.` : `Uploaded, but ${SITE} answered HTTP ${live.status} with something else (it may take a minute).`);

  // The .flatpakref on the GitHub release too (replacing one already there).
  const tag = releaseTag(deb);
  const gh = tag && spawnSync('gh', ['release', 'upload', tag, path.join(repoWin, 'encyclopedia-2000.flatpakref'), '--clobber'], { cwd: REPO, encoding: 'utf8' });
  if (gh && gh.status === 0) console.log(`Attached encyclopedia-2000.flatpakref to GitHub's ${tag} release.`);
  else console.log(`Couldn't attach the .flatpakref to the GitHub release${tag ? ` ${tag}` : ''}: ${(gh && (gh.stderr || gh.stdout) || 'no version in the .deb’s name').trim()}. Attach it by hand: gh release upload <tag> ${path.join(repoWin, 'encyclopedia-2000.flatpakref')} --clobber`);
}

if (require.main === module) main().catch((e) => { console.error(e.message || e); process.exit(1); });
module.exports = { armorToBase64, refFile, repoFile, uploadPlan, cacheControl, contentType, toWsl, releaseTag };
