# The Flatpak

Published from our own repository, **flatpak.encyclopedia2000.com** (a Cloudflare R2 bucket), for Fedora, Arch,
openSUSE, and any Linux with Flatpak. People install it from the website's `.flatpakref`, which adds the repository
(signed with the Flatpak key, CF2B63A46B0708BB138B12ED1D273F38DAD50A1F, public half in build/linux/flatpak-key.asc)
and gets the runtime from Flathub.

## At each release (after apt:publish)

1. In the metainfo, add a `<release version="…" date="…">` at the top of `<releases>` (the tool stops without it).
2. After the GitHub release is published, in the PowerShell window used for `npm run publish:apt`: `npm run publish:flatpak`
   (it asks for the R2 values only if that window doesn't have them; it checks the release is published and the
   metainfo has this version, then runs `npm run flatpak:publish -- dist/Encyclopedia-2000-<version>-linux-amd64.deb`). It builds in WSL, signs (gpg asks
   for the Flatpak key's passphrase), checks, uploads, and attaches `encyclopedia-2000.flatpakref` to the version's
   GitHub release (it needs `gh` signed in; run it after the release is published). The repository's history is kept in WSL at
   `~/e2k-flatpak/repo`; don't delete it (the tool refuses to start over while the live repository has releases).
3. Tests: `bash tools/lab/flatpak/repo-test.sh <release .deb> <newer test .deb>` on the Mint mini, and on the Fedora
   VM with `LAB=e2klab@<its IP> URL=http://127.0.0.1:8090/` (both 8 checks).

# Flathub (on hold)

App id `com.encyclopedia2000.Encyclopedia2000`. The manifest repackages the released .deb on Flathub's Electron base
app; the app sees `FLATPAK_ID` and leaves updates to Flatpak (`system-update.js`): Check for Updates says updates come
from the computer, and when Flatpak installs a newer version while the app is open, the status bar offers Restart Now
(the newest version is found and started through Flatpak's portal).

Files: the manifest (`.yml`), the launcher (`encyclopedia-2000.sh`, through zypak), the desktop file, and the AppStream
metainfo (Flathub's page: description, screenshots from encyclopedia2000.com/images, releases).

## At each release (Flathub)

1. In the manifest, set the .deb's `url` to the new release and its `sha256` (`sha256sum` of the .deb).
2. In the metainfo, add a `<release version="…" date="…">` at the top of `<releases>`.
3. On Flathub (once it's listed): the same two changes as a pull request to github.com/flathub/com.encyclopedia2000.Encyclopedia2000.
   Flathub builds it, and copies update within a day or so.

## Flathub's Generative AI policy (read 2026-11-22, docs.flathub.org/docs/for-app-authors/requirements)

- Flathub manifests must not contain AI-generated or AI-assisted content, and disclosing it doesn't exempt them. The
  manifest in this folder was written with Claude, so it can't be submitted as is: a Flathub manifest has to be
  written by a person.
- AI must not open or automate the submission pull request, or write its commit messages, description, review
  comments, or replies.
- The submission must disclose AI-generated code, documentation, or packaging in the app, which parts and roughly how
  much. Reviewers may reject a submission because of it, at their discretion.

The steps below are on hold until Scott decides whether to submit on those terms. The Flatpak itself still works (the
lab test below), and other places to publish it are an option.

## First submission to Flathub (after 0.6.1 is released)

- Fill in the real 0.6.1 url, sha256 and release date.
- Check the content rating (`content_rating`): articles come from Wikipedia, so Flathub may ask for more than "none".
- Run Flathub's linter: `flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest com.encyclopedia2000.Encyclopedia2000.yml`
  and `… appstream com.encyclopedia2000.Encyclopedia2000.metainfo.xml`.
- Submit through github.com/flathub/flathub (a pull request to its `new-pr` branch), following its current instructions.
- Verify the app on Flathub with the website: Flathub gives a token to put at
  `https://encyclopedia2000.com/.well-known/org.flathub.VerifiedApps.txt`.

## Testing

`tools/lab/flatpak/run.sh` on the Linux lab machine: builds 0.6.1 from a test .deb, opens it, has Flatpak update it to
0.6.2 underneath it, checks the messages, then presses Restart Now (8 checks; passed 2026-11-20 on Mint 22.3).
