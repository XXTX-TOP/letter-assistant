#!/bin/bash
# In the installed distribution's userspace, offline, with the stock Electron sandbox.
set -euo pipefail
test "$(id -u)" -ne 0
test -w /tmp
test -w /dev/shm
test -r "$XAUTHORITY"
test -S "/tmp/.X11-unix/X${DISPLAY#:}"
id -un >/dev/null
test "$(wc -l </proc/net/dev)" -eq 3
grep -q 'lo:' /proc/net/dev
mkdir -p "$HOME/Downloads" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_DATA_HOME" "$RUNNER_TEMP/linux-evidence"
name=letter-assistant-preview
if [[ $1 == write ]]; then
  /usr/bin/letter-assistant-preview --preflight | tee "$RUNNER_TEMP/linux-evidence/preflight.txt"
  grep -qx 'userns=available' "$RUNNER_TEMP/linux-evidence/preflight.txt"
  grep -qx 'linkage=ok' "$RUNNER_TEMP/linux-evidence/preflight.txt"
  grep -qx "arch=$(dpkg --print-architecture)" "$RUNNER_TEMP/linux-evidence/preflight.txt"
  grep -Fqx "package_version=$(dpkg-query -W -f='${Version}' "$name")" "$RUNNER_TEMP/linux-evidence/preflight.txt"
  cp "/usr/share/doc/$name/sbom.json" "$RUNNER_TEMP/linux-evidence/sbom.json"
  dbus-run-session -- /usr/bin/letter-assistant-preview
fi
timeout 100s dbus-run-session -- /case/runtime/electron /case/tests/linux/installed.cjs "$1"
