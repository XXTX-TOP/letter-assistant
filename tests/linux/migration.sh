#!/bin/bash
# Independent upgrade with two immutable packages and a throwaway XDG tree.
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_ACTIONS" = true
test "$GITHUB_REF" = refs/heads/codex/linux-migration-1616
test "$(id -u)" -ne 0
name=letter-assistant-preview
arch=$(dpkg --print-architecture)
old="$RUNNER_TEMP/earlier.deb"
new="$RUNNER_TEMP/next.deb"
for file in "$old" "$new"; do
  test "$(dpkg-deb -f "$file" Package)" = "$name"
  test "$(dpkg-deb -f "$file" Architecture)" = "$arch"
done
before=$(dpkg-deb -f "$old" Version)
after=$(dpkg-deb -f "$new" Version)
dpkg --compare-versions "$before" lt "$after"
mapfile -t libs < <(for file in "$old" "$new";do dpkg-deb -f "$file" Depends;done | tr ',' '\n' | awk 'NF{print $1}' | sort -u)
sudo apt-get -qq update
sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${libs[@]}" \
  dbus-x11 xvfb xauth fonts-noto-cjk python3-fonttools python3-pil poppler-utils
home=$(mktemp -d "$RUNNER_TEMP/upgrade.XXXXXX")
mkdir -p "$home"/{config,data,cache,Downloads}
isolated=(sudo unshare --net --)
desktop=("${isolated[@]}" setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups -- env -i
  PATH=/usr/bin:/bin LANG=C.UTF-8 "HOME=$home" "XDG_CONFIG_HOME=$home/config"
  "XDG_CACHE_HOME=$home/cache" "XDG_DATA_HOME=$home/data" "RUNNER_TEMP=$RUNNER_TEMP"
  "GITHUB_REF=$GITHUB_REF" "GITHUB_SHA=$GITHUB_SHA" GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted LETTER_MIGRATION=1)
"${desktop[@]}" bash -ec 'test "$(id -u)" -ne 0; test "$(wc -l </proc/net/dev)" -eq 3; grep -q "lo:" /proc/net/dev'
probe(){
  "${desktop[@]}" timeout 90s xvfb-run -a dbus-run-session -- \
    "$RUNNER_TEMP/runtime/electron" "$PWD/tests/linux/installed.cjs" "$1"
}
install_deb(){
  "${isolated[@]}" dpkg --install "$1"
  # shellcheck disable=SC2016
  test "$(dpkg-query -W -f='${Version}' "$name")" = "$2"
  test -z "$(find "/opt/$name" -perm /6000 -type f)"
}
install_deb "$old" "$before"
test ! -e "$home/config/$name"
probe write
test -n "$(find "$home/config/$name" -path '*/IndexedDB/*' -type f -size +0c -print -quit)"
install_deb "$new" "$after"
probe restore
python3 -B tests/linux/verify.py "$RUNNER_TEMP/linux-evidence"
/usr/bin/python3 -B tests/linux/ofd-check.py
/usr/bin/python3 -B tests/linux/pdf-check.py
"${isolated[@]}" dpkg --remove "$name"
test ! -e "/opt/$name/electron"
test -d "$home/config/$name"
echo "PASS prior release $before -> $after ($arch), four images, captions, body and offline exports"
