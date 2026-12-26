#!/bin/bash
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_ACTIONS" = true
test "$(id -u)" -ne 0
test "$#" -le 1
mode=${1-}
case "$mode" in
  ''|--apt-packages|--cached-apt) ;;
  *) exit 2 ;;
esac
name=letter-assistant-preview
deb=$(find "$RUNNER_TEMP/debs" -maxdepth 1 -name '*.deb' -type f)
# In the dependent hosted UI job, bind the exact immutable artifact back to
# the SHA computed by the successful build/preparation job before parsing it.
if [[ -v LETTER_NATIVE_SEED_SHA256 ]]; then
  [[ "$LETTER_NATIVE_SEED_SHA256" =~ ^[0-9a-f]{64}$ ]]
  [[ -d "$RUNNER_TEMP/debs" && ! -L "$RUNNER_TEMP/debs" ]]
  [[ -f "$deb" && ! -L "$deb" && -f "$RUNNER_TEMP/debs/SHA256SUMS" && ! -L "$RUNNER_TEMP/debs/SHA256SUMS" ]]
  [[ "$(find "$RUNNER_TEMP/debs" -mindepth 1 -maxdepth 1 -printf '.' | wc -c)" = 2 ]]
  [[ "$(basename "$deb")" =~ ^[a-zA-Z0-9._+~-]+[.]deb$ ]]
  cmp -s "$RUNNER_TEMP/debs/SHA256SUMS" <(printf '%s  %s\n' "$LETTER_NATIVE_SEED_SHA256" "$(basename "$deb")")
  [[ "$(sha256sum "$deb" | cut -d' ' -f1)" = "$LETTER_NATIVE_SEED_SHA256" ]]
fi
if [[ "$mode" == --apt-packages ]]; then
  (cd "$RUNNER_TEMP/debs" && sha256sum -c SHA256SUMS) >&2
else
  (cd "$RUNNER_TEMP/debs" && sha256sum -c SHA256SUMS)
fi
test "$(dpkg-deb -f "$deb" Package)" = "$name"
test "$(dpkg-deb -f "$deb" Architecture)" = "$(dpkg --print-architecture)"
test "$(ar t "$deb" | tail -1)" = data.tar.xz
# Provision the distribution libraries and test tools before isolation. Do not
# install the editor through apt, or relax the sandbox on a restricted runner.
mapfile -t libs < <(dpkg-deb -f "$deb" Depends | tr ',' '\n' | awk '{print $1}')
packages=("${libs[@]}" xvfb xauth xdotool x11-utils openbox desktop-file-utils fonts-noto-cjk dbus-x11 python3-fonttools poppler-utils python3-pil)
if [[ "$mode" == --apt-packages ]]; then
  # Data-only output consumed by the existing authenticated APT cache action.
  # This is exactly the same resolver input as the ordinary installation.
  (IFS=' '; printf '%s\n' "${packages[*]}")
  exit 0
elif [[ "$mode" == --cached-apt ]]; then
  # The existing composite action installs all the freshly authenticated
  # archives before it writes metrics. Do not repeat a networked APT update.
  # Confirm its exact dependency receipt and actual package state before UI.
  python3 -IB - "$RUNNER_TEMP" "${packages[@]}" <<'PY_CACHE'
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

root = Path(sys.argv[1]).resolve()
packages = sorted(set(sys.argv[2:]))
if not packages or not all(re.fullmatch(r"[a-z0-9][a-z0-9+.-]*", p) for p in packages):
    raise RuntimeError("Unexpected APT package input")
def receipt(name):
    p = root / name
    if p.is_symlink() or not p.is_file():
        raise RuntimeError("Missing authenticated APT receipt")
    return json.loads(p.read_text())

plan = receipt("letter-apt-plan.json")
metrics = receipt("letter-apt-metrics.json")
identity = {}
for line in Path("/etc/os-release").read_text().splitlines():
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1)
        identity[k] = v.strip('"')
identity = {k: identity.get(k, "") for k in ("ID", "VERSION_ID", "VERSION_CODENAME")}
identity["architecture"] = subprocess.check_output(["dpkg", "--print-architecture"], text=True).strip()
rows = plan["archives"]
stage = Path(plan["stage"])
if stage.parent != root or stage.is_symlink() or not stage.is_dir() or not stage.name.startswith("letter-apt-stage-"):
    raise RuntimeError("Unexpected APT staging path")
expected = dict(host=identity, packages=packages, archives=rows)
key = hashlib.sha256(json.dumps(expected, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
if plan["identity"] != identity or plan["packages"] != packages or plan["key"] != key:
    raise RuntimeError("APT plan does not match this host and required package list")
if (metrics["identity"] != identity or metrics["key"] != key or
        metrics["archives"] != len(rows) or
        any(type(metrics[k]) is not int or not 0 <= metrics[k] <= len(rows)
            for k in ("archives", "restored", "downloaded")) or
        metrics["restored"] + metrics["downloaded"] != len(rows) or
        metrics["resolved_bytes"] != sum(r["size"] for r in rows)):
    raise RuntimeError("APT installation receipt does not match authenticated plan")
# Recheck actual installed dependency state without any package modification or
# download; the first real install remains in the composite action.
env = {**os.environ, "LC_ALL": "C", "DEBIAN_FRONTEND": "noninteractive"}
cmd = ["apt-get", "-o", "APT::Get::AllowUnauthenticated=false",
       "-o", "Acquire::AllowInsecureRepositories=false",
       "-o", "Acquire::AllowDowngradeToInsecureRepositories=false",
       "--no-download", "--no-install-recommends", "-s", "install", *packages]
out = subprocess.run(cmd, check=True, capture_output=True, text=True, env=env).stdout
if any(re.match(r"^(?:Inst|Remv|Conf) ", line) for line in out.splitlines()):
    raise RuntimeError("APT dependencies still require package changes")
print("PASS authenticated exact APT receipt and no outstanding dependency changes")
PY_CACHE
else
  sudo apt-get -qq update
  sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${packages[@]}"
fi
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
    bash tests/linux/focus-editor.sh 35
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
