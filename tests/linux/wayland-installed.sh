#!/bin/bash
# Scoped standard Wayland proof; hosted-only.
set -euo pipefail
test "${RUNNER_ENVIRONMENT-}" = github-hosted
test "${GITHUB_ACTIONS-}" = true
test "$(id -u)" -ne 0
test "$(uname -m)" = x86_64
test "$(dpkg --print-architecture)" = amd64
evidence="$RUNNER_TEMP/linux-evidence"
if [[ "${1-}" == --session && "$#" = 1 ]]; then
  # Xvfb is only Weston's outer synthetic display, never Electron's display.
  test "$(wc -l </proc/net/dev)" -eq 3
  grep -q "lo:" /proc/net/dev
  test -n "${DISPLAY-}"
  test -n "${XAUTHORITY-}"
  test -d "$XDG_RUNTIME_DIR"
  test "$(stat -c %a "$XDG_RUNTIME_DIR")" = 700
  test "$(stat -c %u "$XDG_RUNTIME_DIR")" = "$(id -u)"
  socket=letter-wayland-fixture
  test ! -e "$XDG_RUNTIME_DIR/$socket"
  weston --no-config --backend=x11-backend.so --use-pixman --width=1600 --height=1000 \
    --socket="$socket" --idle-time=0 --log="$evidence/weston.log" &
  compositor=$!
  trap 'kill "$compositor" 2>/dev/null || true; wait "$compositor" 2>/dev/null || true' EXIT
  for i in {1..100}; do
    kill -0 "$compositor"
    if [[ -S "$XDG_RUNTIME_DIR/$socket" ]]; then break; fi
    sleep .2
  done
  test -S "$XDG_RUNTIME_DIR/$socket"
  for stage in write restore; do
    kill -0 "$compositor"
    # No X11 connection/fallback for the app; no extra GPU/sandbox changes.
    if ! env -u DISPLAY -u XAUTHORITY -u WAYLAND_SOCKET \
      WAYLAND_DISPLAY="$socket" XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=Weston \
      WAYLAND_DEBUG=client timeout 100s "$RUNNER_TEMP/runtime/electron" --ozone-platform=wayland \
      "$PWD/tests/linux/wayland-installed.cjs" "$stage" > "$evidence/wayland-$stage.stdout" 2> "$evidence/wayland-$stage.trace"; then
      tail -n 100 "$evidence/wayland-$stage.stdout" "$evidence/wayland-$stage.trace" >&2
      exit 1
    fi
    test -s "$evidence/wayland-view-$stage.json"
    python3 -B tests/linux/wayland-protocol.py "$evidence/wayland-$stage.trace" | tee "$evidence/wayland-protocol-$stage.json"
    cat "$evidence/wayland-$stage.stdout"
  done
  kill -0 "$compositor"
  exit 0
fi
test "$#" = 0
test "$GITHUB_SHA" = "$(git rev-parse HEAD)"
[[ "$LETTER_NATIVE_SEED_SHA256" =~ ^[0-9a-f]{64}$ ]]
packages=$(bash tests/linux/install.sh --apt-packages)
test -n "$packages"
test -n "$(command -v weston)"
weston --version
mapfile -t debs < <(find "$RUNNER_TEMP/debs" -maxdepth 1 -name '*.deb' -type f)
test "${#debs[@]}" = 1
deb=${debs[0]}
test "$(sha256sum "$deb" | cut -d' ' -f1)" = "$LETTER_NATIVE_SEED_SHA256"
test ! -e /opt/letter-assistant-preview/electron
export HOME="$RUNNER_TEMP/wayland-synthetic"
export XDG_CONFIG_HOME="$HOME/config" XDG_CACHE_HOME="$HOME/cache" XDG_DATA_HOME="$HOME/data"
export XDG_RUNTIME_DIR="$HOME/runtime"
mkdir -p "$evidence" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_DATA_HOME" "$HOME/Downloads"
mkdir -m700 "$XDG_RUNTIME_DIR"
isolated=(sudo unshare --net --)
"${isolated[@]}" dpkg --install "$deb"
cleanup(){ "${isolated[@]}" dpkg --remove letter-assistant-preview; }
trap cleanup EXIT
test "$(dpkg-query -W -f='${Version}' letter-assistant-preview)" = "$(dpkg-deb -f "$deb" Version)"
test -z "$(find /opt/letter-assistant-preview -perm /6000 -type f)"
desktop=("${isolated[@]}" setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups -- env -i
  "PATH=/usr/bin:/bin" "LANG=C.UTF-8" "HOME=$HOME" "XDG_CONFIG_HOME=$XDG_CONFIG_HOME"
  "XDG_CACHE_HOME=$XDG_CACHE_HOME" "XDG_DATA_HOME=$XDG_DATA_HOME" "XDG_RUNTIME_DIR=$XDG_RUNTIME_DIR"
  "RUNNER_TEMP=$RUNNER_TEMP" "GITHUB_SHA=$GITHUB_SHA" "GITHUB_ACTIONS=$GITHUB_ACTIONS" "RUNNER_ENVIRONMENT=$RUNNER_ENVIRONMENT")
"${desktop[@]}" timeout 240s xvfb-run -a -s '-screen 0 1700x1100x24' dbus-run-session -- \
  bash "$PWD/tests/linux/wayland-installed.sh" --session
python3 -B tests/linux/verify.py "$evidence"
/usr/bin/python3 -B tests/linux/ofd-check.py
/usr/bin/python3 -B tests/linux/pdf-check.py
echo 'PASS standard Weston Wayland installed write/restore, real protocol and visible capture, actual output/cancellation checks; not Treeland'
