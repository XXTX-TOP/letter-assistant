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
# Provision the distribution libraries and test tools before isolation. Do not
# install the editor through apt, or relax the sandbox on a restricted runner.
mapfile -t libs < <(dpkg-deb -f "$deb" Depends | tr ',' '\n' | awk '{print $1}')
sudo apt-get -qq update
sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${libs[@]}" \
  xvfb xauth xdotool desktop-file-utils fonts-noto-cjk dbus-x11 python3-fonttools poppler-utils python3-pil
export HOME="$RUNNER_TEMP/linux-synthetic"
export XDG_CONFIG_HOME="$HOME/config" XDG_CACHE_HOME="$HOME/cache" XDG_DATA_HOME="$HOME/data"
evidence="$RUNNER_TEMP/linux-evidence"
mkdir -p "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_DATA_HOME" "$HOME/Downloads" "$evidence"

# New network namespace per operation, no virtual interface or uplink added.
# Drop privileges and pass only the required variables for all desktop commands.
isolated=(sudo unshare --net --)
desktop=("${isolated[@]}" setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups -- env -i
  "PATH=/usr/bin:/bin" "LANG=C.UTF-8" "HOME=$HOME" "XDG_CONFIG_HOME=$XDG_CONFIG_HOME"
  "XDG_CACHE_HOME=$XDG_CACHE_HOME" "XDG_DATA_HOME=$XDG_DATA_HOME" "RUNNER_TEMP=$RUNNER_TEMP"
  "GITHUB_SHA=$GITHUB_SHA" "GITHUB_ACTIONS=$GITHUB_ACTIONS" "RUNNER_ENVIRONMENT=$RUNNER_ENVIRONMENT")
"${desktop[@]}" bash -ec 'test "$(id -u)" -ne 0; test "$(wc -l </proc/net/dev)" -eq 3; grep -q "lo:" /proc/net/dev'
# A lower version of the same binary exercises dpkg upgrade handling only.
# Do not use an older public release, a customer profile or a second artifact.
version=$(dpkg-deb -f "$deb" Version)
fixture="$RUNNER_TEMP/lower-control"
dpkg-deb -R "$deb" "$fixture"
sed -i "s/^Version:.*/Version: $version~fixture1/" "$fixture/DEBIAN/control"
dpkg-deb --root-owner-group -Zxz -z1 -b "$fixture" "$RUNNER_TEMP/lower.deb"
dpkg --compare-versions "$version~fixture1" lt "$version"
"${isolated[@]}" dpkg --install "$RUNNER_TEMP/lower.deb"
test "$(dpkg-query -W -f='${Version}' "$name")" = "$version~fixture1"
run_editor(){
  "${desktop[@]}" timeout 90s xvfb-run -a dbus-run-session -- \
    "$RUNNER_TEMP/runtime/electron" "$PWD/tests/linux/installed.cjs" "$1"
}
run_editor write
"${isolated[@]}" dpkg --install "$deb"
test "$(dpkg-query -W -f='${Version}' "$name")" = "$version"
"${isolated[@]}" dpkg --install "$deb"
desktop-file-validate "/usr/share/applications/$name.desktop"
test -z "$(find "/opt/$name" -perm /6000 -type f)"
ldd "/opt/$name/electron" > "$RUNNER_TEMP/linux-linkage.txt"
if grep 'not found' "$RUNNER_TEMP/linux-linkage.txt"; then cat "$RUNNER_TEMP/linux-linkage.txt"; exit 1; fi
"${desktop[@]}" /usr/bin/letter-assistant-preview --preflight | tee "$evidence/preflight.txt"
grep -qx "arch=$(dpkg --print-architecture)" "$evidence/preflight.txt"
grep -Fqx "package_version=$version" "$evidence/preflight.txt"
grep -qx 'os_hint=other' "$evidence/preflight.txt" # Ubuntu must never count as a target host.
grep -qx 'userns=available' "$evidence/preflight.txt"
grep -qx 'x11_bridge=ok' "$evidence/preflight.txt"
grep -qx 'linkage=ok' "$evidence/preflight.txt"
cp "/usr/share/$name/sbom.json" "$evidence/sbom.json"
python3 -B tests/linux/inventory.py
# Real installed launchers, no debug switches, isolated X11 display.
for mode in default software; do
  "${desktop[@]}" timeout 35s xvfb-run -a dbus-run-session -- bash -eu -c '
    if [ "$1" = software ]; then set -- --software-render; else set --; fi
    /usr/bin/letter-assistant-preview "$@" &
    pid=$!
    win=$(xdotool search --sync --onlyvisible --name "工作联系函助手" | head -1)
    xdotool windowfocus "$win"
    xdotool key ctrl+w
    wait "$pid"
  ' launcher "$mode"
done
run_editor restore
python3 -B tests/linux/verify.py "$evidence"
/usr/bin/python3 -B tests/linux/ofd-check.py
/usr/bin/python3 -B tests/linux/pdf-check.py
# Optional candidate-only test, after ordinary PDF/Word comparison has
# completed. Never modify the baseline geometry inputs or user profiles.
if [ "${LETTER_TEST_SYSTEM_FONT:-}" = 1 ]; then
  fontHome="$RUNNER_TEMP/linux-font-synthetic"
  mkdir -p "$fontHome"/{config,cache,data,Downloads}
  fontDesktop=("${desktop[@]}" "HOME=$fontHome" "XDG_CONFIG_HOME=$fontHome/config"
    "XDG_CACHE_HOME=$fontHome/cache" "XDG_DATA_HOME=$fontHome/data")
  fixture="$fontHome/data/fonts/中文目录/二级/合成字体.ttf"
  /usr/bin/python3 tests/linux/font-fixture.py fonts/Song.ttf "$fixture"
  "${fontDesktop[@]}" fc-cache -f
  "${fontDesktop[@]}" timeout 90s xvfb-run -a dbus-run-session -- \
    "$RUNNER_TEMP/runtime/electron" "$PWD/tests/linux/fonts-installed.cjs"
  rm -f "$fixture"
  "${fontDesktop[@]}" fc-cache -f
fi
profile="$XDG_CONFIG_HOME/$name"
test -d "$profile"
# Compare bytes of the disposable draft stores, without logging their names.
stores(){
  find "$profile" \( -path '*/IndexedDB/*' -o -path '*/Local Storage/*' \) -type f -size +0c -print0 \
    | sort -z | xargs -0 -r sha256sum | sha256sum
}
test -n "$(find "$profile" -path '*/IndexedDB/*' -type f -size +0c -print -quit)"
before=$(stores)
"${isolated[@]}" dpkg --remove "$name"
test ! -e "/opt/$name/electron"
test ! -e "/usr/bin/$name"
test ! -e /usr/bin/letter-assistant-preflight
test ! -e "/usr/share/applications/$name.desktop"
test ! -e "/usr/share/$name"
test -d "$profile"
test "$before" = "$(stores)"
echo 'PASS isolated package install, synthetic control upgrade, reinstall, real launchers, reopen, export and remove with stores retained'
