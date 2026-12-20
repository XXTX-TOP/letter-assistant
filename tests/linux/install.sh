#!/bin/bash
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_ACTIONS" = true
test "$(id -u)" -ne 0
name=letter-assistant-preview
deb=$(find "$RUNNER_TEMP/debs" -maxdepth 1 -name '*.deb' -type f)
(cd "$RUNNER_TEMP/debs" && sha256sum -c SHA256SUMS)
test "$(dpkg-deb -f "$deb" Package)" = "$name"
test "$(dpkg-deb -f "$deb" Architecture)" = "$(dpkg --print-architecture)"
test "$(ar t "$deb" | tail -1)" = data.tar.xz
sudo apt-get -qq update
sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$deb" xvfb xauth xdotool desktop-file-utils fonts-noto-cjk dbus-x11 python3-fonttools poppler-utils python3-pil
desktop-file-validate "/usr/share/applications/$name.desktop"
test -z "$(find "/opt/$name" -perm /6000 -type f)"
ldd "/opt/$name/electron" > "$RUNNER_TEMP/linux-linkage.txt"
if grep 'not found' "$RUNNER_TEMP/linux-linkage.txt"; then cat "$RUNNER_TEMP/linux-linkage.txt"; exit 1; fi
export HOME="$RUNNER_TEMP/linux-synthetic"
export XDG_CONFIG_HOME="$HOME/config" XDG_CACHE_HOME="$HOME/cache" XDG_DATA_HOME="$HOME/data"
mkdir -p "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_DATA_HOME" "$HOME/Downloads"
# Real installed launcher, no debug switches, disposable X11 display.
timeout 35s xvfb-run -a dbus-run-session -- bash -eu -c '
  /usr/bin/letter-assistant-preview &
  pid=$!
  win=$(xdotool search --sync --onlyvisible --name "工作联系函助手" | head -1)
  xdotool windowfocus "$win"
  xdotool key ctrl+w
  wait "$pid"
'
# Use the verified, byte-identical unbundled runtime to attach assertions to
# the installed application, with precisely the production renderer settings.
for phase in write restore; do
  if [ "$phase" = restore ]; then sudo dpkg -i "$deb"; fi
  timeout 85s xvfb-run -a dbus-run-session -- "$RUNNER_TEMP/runtime/electron" "$PWD/tests/linux/installed.cjs" "$phase"
done
python3 -B tests/linux/verify.py "$RUNNER_TEMP/linux-evidence"
/usr/bin/python3 -B tests/linux/ofd-check.py
/usr/bin/python3 -B tests/linux/pdf-check.py
test -d "$XDG_CONFIG_HOME/$name"
sudo dpkg --remove "$name"
test ! -e "/opt/$name/electron"
test ! -e "/usr/bin/$name"
test ! -e "/usr/share/applications/$name.desktop"
test -d "$XDG_CONFIG_HOME/$name"
echo 'PASS package, real launcher, offline synthetic save, reinstall, reopen, export and remove with profile retained'
