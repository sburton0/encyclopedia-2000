#!/bin/bash
# Builds Encyclopedia 2000's Flatpak from a released .deb into our Flatpak repository (an ostree repository kept in WSL
# between releases, so each release is a new commit on top of the last), signs it, and checks it. Run by
# tools/flatpak-publish.js (npm run flatpak:publish), in WSL; uploading is done afterwards from Windows.
#
#   bash tools/flatpak/build.sh <the .deb> <repository folder> <key fingerprint> [<gpg home>] [test]
#
# gpg asks for the signing key's passphrase (in this terminal). A <gpg home> is a test keyring (--dry); "test" skips
# the release-notes check, for the lab's newer test builds.
set -euo pipefail
DEB=$(realpath "$1"); REPO=$2; KEY=$3; GPGHOME=${4:-}; TEST=${5:-}
ID=com.encyclopedia2000.Encyclopedia2000
HERE=$(cd "$(dirname "$0")" && pwd); SRC=$HERE/../../flatpak
WORK=$(dirname "$REPO")/work
GPG=(--gpg-sign="$KEY"); [ -n "$GPGHOME" ] && GPG+=(--gpg-homedir="$GPGHOME")

VERSION=$(dpkg-deb -f "$DEB" Version | tr '~' '-')
SHORT=${VERSION%-beta}
echo "Building the Flatpak of $VERSION from $(basename "$DEB")"
[ "$TEST" = test ] || grep -q "<release version=\"$SHORT\"" "$SRC/$ID.metainfo.xml" || { echo "flatpak/$ID.metainfo.xml has no <release version=\"$SHORT\">; add it first."; exit 1; }

# The manifest, taking the .deb from this computer instead of GitHub (the same file; its sha256 is checked).
rm -rf "$WORK"; mkdir -p "$WORK"; cp "$SRC"/* "$WORK"/
SHA=$(sha256sum "$DEB" | cut -d' ' -f1)
python3 - "$WORK/$ID.yml" "$DEB" "$SHA" <<'EOF'
import re, sys
f, deb, sha = sys.argv[1:]
s = open(f).read()
s, n = re.subn(r"        url: .*\n        sha256: .*\n", f"        path: {deb}\n        sha256: {sha}\n", s)
assert n == 1, "the manifest's .deb source wasn't found"
open(f, "w").write(s)
EOF

mkdir -p "$REPO"
# The real key: gpg asks for the passphrase now, in this terminal, and gpg-agent keeps it for the signing below (which
# runs in the background with its output in a log, where gpg couldn't ask: "Inappropriate ioctl for device").
if [ -z "$GPGHOME" ]; then
  export GPG_TTY=$(tty)
  echo "Signing key: enter the Flatpak key's passphrase if gpg asks."
  echo unlock | gpg --local-user "$KEY" --clearsign > /dev/null || { echo "gpg couldn't unlock the Flatpak key."; exit 1; }
fi
cd "$WORK"
flatpak-builder --user --force-clean --disable-rofiles-fuse --default-branch=stable --repo="$REPO" "${GPG[@]}" \
  --subject="Encyclopedia 2000 $VERSION" build "$ID.yml" > build.log 2>&1 || { tail -20 build.log; exit 1; }
# The summary (what Flatpak reads first), signed; small updates (static deltas); old commits beyond the last three go.
flatpak build-update-repo "${GPG[@]}" --title="Encyclopedia 2000" --default-branch=stable \
  --generate-static-deltas --prune --prune-depth=3 "$REPO" > update.log 2>&1 || { tail -20 update.log; exit 1; }

# Checks, as a user's Flatpak would: a throwaway installation that trusts only the public key.
CHECK=$(mktemp -d); trap 'rm -rf "$CHECK"' EXIT
if [ -n "$GPGHOME" ]; then gpg --homedir "$GPGHOME" --export "$KEY" > "$CHECK/key.gpg"; else gpg --export "$KEY" > "$CHECK/key.gpg"; fi
export FLATPAK_USER_DIR=$CHECK/installation
flatpak remote-add --user --gpg-import="$CHECK/key.gpg" check "file://$REPO"
flatpak remote-ls --user check --columns=application,branch | grep -q "^$ID[[:space:]]*stable" || { echo "FAIL: the signed summary doesn't list $ID"; exit 1; }
flatpak remote-info --user check "$ID//stable" > "$CHECK/info" || { echo "FAIL: the commit's signature doesn't check out"; exit 1; }
GOT=$(ostree --repo="$REPO" cat "app/$ID/x86_64/stable" /files/share/encyclopedia-2000/version)
[ "$GOT" = "$VERSION" ] || { echo "FAIL: the repository has $GOT, not $VERSION"; exit 1; }
echo "OK: $ID $VERSION, commit $(ostree --repo="$REPO" rev-parse "app/$ID/x86_64/stable" | cut -c1-12), signed and verified"
