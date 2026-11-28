#!/bin/bash
# The self-hosted Flatpak repository, end to end on the Linux lab machine (run from Windows, in Git Bash):
#   bash tools/lab/flatpak/repo-test.sh <the release .deb> <a newer test .deb (tools/lab/apt/build.sh makes one)>
# 1. flatpak:publish --dry builds the release into a test repository (signed with a test key), served from the lab
#    machine at http://<lab>:8090/ as flatpak.encyclopedia2000.com would serve it.
# 2. A fresh Flatpak installation (no runtimes) installs from the .flatpakref: our app from our repository, with its
#    signature checked; the runtime from Flathub.
# 3. In the lab user's own installation: installed from the .flatpakref and opened; the newer test build is published
#    to the repository; Flatpak updates it while it's open; the app says "was installed".
set -uo pipefail
REL=$1; NEW=$2
# Another machine: LAB=user@host, and URL=http://127.0.0.1:8090/ to serve the repository on that machine itself (the
# Fedora VM: LAB=e2klab@172.19.209.171 URL=http://127.0.0.1:8090/).
LAB=${LAB:-e2k@192.168.1.216}; URL=${URL:-http://192.168.1.216:8090/}
SSH=(ssh -i ~/.ssh/e2k-lab -o BatchMode=yes -o StrictHostKeyChecking=accept-new $LAB)
cd "$(dirname "$0")/../../.."
ID=com.encyclopedia2000.Encyclopedia2000
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; fail=$((fail+1)); fi; }
TMP=$(mktemp -d)

# (Judged by its output: Node started from Git Bash sometimes crashes as it exits after running WSL, with the work done.)
publish() { node tools/flatpak-publish.js "$1" --dry --url "$URL" ${2:-} 2>&1 | tee "$TMP/publish.log"; grep -q '^Built and signed' "$TMP/publish.log" || exit 1; }
# The repository to the lab machine, where a small web server serves it.
sync() {
  local WT; WT=$(cygpath -m "$TMP" | sed -E 's#^([A-Za-z]):#/mnt/\L\1#')
  wsl -e bash -lc "tar -C ~/e2k-flatpak-dry/repo --exclude=./tmp --exclude=./state -czf '$WT/fp-repo.tgz' ."
  scp -q -i ~/.ssh/e2k-lab "$TMP/fp-repo.tgz" $LAB:/tmp/fp-repo.tgz
  "${SSH[@]}" 'mkdir -p ~/fp-serve && tar -xzf /tmp/fp-repo.tgz -C ~/fp-serve && rm /tmp/fp-repo.tgz'
}

echo "== 1. The release, built into a fresh test repository"
wsl -e bash -lc 'rm -rf ~/e2k-flatpak-dry/repo'
publish "$REL"
"${SSH[@]}" 'pkill -f "http.server 8090"; rm -rf ~/fp-serve; true'
sync
"${SSH[@]}" 'setsid nohup python3 -m http.server 8090 --directory ~/fp-serve >/tmp/fp-http.log 2>&1 < /dev/null & sleep 2; true'
# (Checked on the lab machine itself: its firewall may not let this PC in, and the test installs from there.)
ok "The repository is served (the .flatpakref and the summary)" "$("${SSH[@]}" "curl -sf ${URL}encyclopedia-2000.flatpakref | grep -q '^Name=com.encyclopedia2000.Encyclopedia2000' && curl -sf -o /dev/null ${URL}summary && echo yes")"

echo "== 2. A fresh installation, from the .flatpakref"
R=$("${SSH[@]}" "export FLATPAK_USER_DIR=\$HOME/fp-fresh; rm -rf \$FLATPAK_USER_DIR
  flatpak install --user -y --noninteractive --from ${URL}encyclopedia-2000.flatpakref >/tmp/fp-fresh.log 2>&1; echo install=\$?
  flatpak remotes --user --columns=name,url,options | tr '\t' ' '
  flatpak list --user --columns=application,origin | tr '\t' ' '
  echo version=\$(flatpak run --command=cat $ID /app/share/encyclopedia-2000/version 2>/dev/null)")
echo "$R"
ok "Installed from the .flatpakref" "$(echo "$R" | grep -q '^install=0' && echo yes)"
ok "…adding our repository (signature checked, not turned off)" "$(echo "$R" | grep "^encyclopedia2000 $URL" | grep -vq 'no-gpg-verify' && echo yes)"
ok "…the app from our repository" "$(echo "$R" | grep -q "^$ID encyclopedia2000" && echo yes)"
# (Electron's base app is built into ours, so users don't download it; only the runtime.)
ok "…the runtime from Flathub" "$(echo "$R" | grep -q '^org.freedesktop.Platform flathub' && echo yes)"
ok "…and it's the release ($(basename "$REL"))" "$(echo "$R" | grep -q "^version=$(echo "$(basename "$REL")" | sed -E 's/Encyclopedia-2000-(.*)-linux-amd64.deb/\1/')$" && echo yes)"
"${SSH[@]}" 'rm -rf ~/fp-fresh'

echo "== 3. The lab user's installation: open, then a newer version published and installed under it"
"${SSH[@]}" "flatpak kill $ID 2>/dev/null; flatpak uninstall --user -y --noninteractive $ID >/dev/null 2>&1; flatpak remote-delete --user --force encyclopedia2000 >/dev/null 2>&1; flatpak remote-delete --user --force e2k-test >/dev/null 2>&1
  flatpak install --user -y --noninteractive --from ${URL}encyclopedia-2000.flatpakref >/tmp/fp-inst.log 2>&1; echo install=\$?" | tee "$TMP/inst"
scp -q -i ~/.ssh/e2k-lab tools/lab/flatpak/open-and-wait.sh $LAB:/tmp/fp-open.sh
"${SSH[@]}" 'bash /tmp/fp-open.sh start'
publish "$NEW" --test-build
sync
R=$("${SSH[@]}" "flatpak update --user -y --noninteractive $ID >/tmp/fp-upd.log 2>&1; echo update=\$?; grep -ci delta /tmp/fp-upd.log; echo version=\$(flatpak run --command=cat $ID /app/share/encyclopedia-2000/version); bash /tmp/fp-open.sh wait")
echo "$R"
NV=$(basename "$NEW" | sed -E 's/Encyclopedia-2000-(.*)-linux-amd64.deb/\1/'); NP=$(echo "$NV" | sed -E 's/-beta$/ Beta/')
ok "Flatpak updates it from our repository" "$(echo "$R" | grep -q '^update=0' && echo "$R" | grep -q "^version=$NV$" && echo yes)"
ok "The open app: “Version $NP was installed” with Restart Now" "$(echo "$R" | grep -q "Version $NP was installed" && echo "$R" | grep -q 'Restart Now' && echo yes)"

# Afterwards: the app and our test repository removed; the web server stopped.
"${SSH[@]}" "pkill -f '[/]app/main/encyclopedia-2000'; flatpak uninstall --user -y --noninteractive $ID >/dev/null 2>&1; flatpak remote-delete --user --force encyclopedia2000 >/dev/null 2>&1; pkill -f 'http.server 8090'; rm -rf ~/fp-serve; true"
rm -rf "$TMP"
echo "RESULT: $pass passed, $fail failed"
[ $fail = 0 ]
