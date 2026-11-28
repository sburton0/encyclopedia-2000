#!/bin/bash
# For repo-test.sh, on the lab machine: "start" opens the installed Flatpak with a script that waits for the status
# bar's update message; "wait" waits for what it saw and prints it.
ID=com.encyclopedia2000.Encyclopedia2000
U=$(id -u)
export DISPLAY=:0 XAUTHORITY="$HOME/.Xauthority" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$U/bus" XDG_RUNTIME_DIR="/run/user/$U"
# A Wayland desktop (Fedora): the app draws there.
# (Electron picks Wayland from XDG_SESSION_TYPE, which over SSH is "tty"; on the desktop itself it is "wayland".)
[ -S /run/user/$U/wayland-0 ] && export WAYLAND_DISPLAY=wayland-0 XDG_SESSION_TYPE=wayland
D=$HOME/.var/app/$ID/lab
if [ "$1" = start ]; then
  flatpak kill $ID 2>/dev/null; sleep 1
  rm -rf $D; mkdir -p $D/profile; echo '{"showSplash":false,"autoUpdate":true}' > $D/profile/settings.json
  EVAL='(async () => {
    const s = (m) => new Promise((r) => setTimeout(r, m));
    const bar = () => (document.getElementById("updatebar").hidden ? "" : document.getElementById("updatebar").innerText);
    const version = (await window.e2k.appInfo()).version, before = bar();
    for (let i = 0; i < 600 && !bar(); i++) { await window.e2k.update.check().catch(() => {}); await s(1000); }
    return { version, barBefore: before, bar: bar() };
  })()'
  setsid flatpak run --env=E2K_PROFILE=$D/profile --env=E2K_NOSPLASH=1 --env=E2K_MUTE=1 --env=E2K_DELAY=4000 "--env=E2K_EVAL=$EVAL" \
    --env=E2K_EVAL_WAIT=500 --env=E2K_EVAL_OUT=$D/eval.json --env=E2K_CAPTURE=$D/shot.png $ID >/tmp/fp-open.log 2>&1 < /dev/null &
  sleep 20
  flatpak ps --columns=application | grep -q $ID && echo "opened" || echo "didn't open"
else
  for i in $(seq 1 200); do [ -s $D/eval.json ] && break; sleep 3; done
  cat $D/eval.json 2>/dev/null || echo "(nothing seen)"
fi
