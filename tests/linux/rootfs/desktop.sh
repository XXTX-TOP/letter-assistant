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
  launch(){
    local mode=$1 rc
    shift
    echo "Checking installed launcher ($mode)"
    mkdir "/tmp/ready-$mode"
    if timeout 35s dbus-run-session -- /usr/bin/letter-assistant-preview "$@"; then
      test -d "/tmp/observed-$mode"
      return
    else
      rc=$?
    fi
    echo "Launcher failed ($mode, status $rc). Bounded diagnostic only."
    # The diagnostic cannot convert a failure to a pass.
    dpkg-query -W 'libgtk-3-*' 'libglib2.0-*' 'libgdk-pixbuf*' 'libx11-6' || true
    find /usr/share/glib-2.0/schemas -type f | head -30 || true
    timeout 10s dbus-run-session -- strace -s 130 -o /tmp/start.log \
      -e trace=%file,write,writev,exit_group /usr/bin/letter-assistant-preview "$@" || true
    tail -50 /tmp/start.log
    timeout 10s dbus-run-session -- env ELECTRON_ENABLE_LOGGING=1 G_MESSAGES_DEBUG=all \
      LD_DEBUG=libs LD_DEBUG_OUTPUT=/tmp/loader /usr/bin/letter-assistant-preview "$@" \
      >/tmp/probe.log 2>&1 || true
    tail -20 /tmp/probe.log | cut -c1-190
    grep -hE 'calling init:|transferring control:|symbol lookup error|find library=' /tmp/loader.* | tail -26
    exit "$rc"
  }
  launch default
  launch software --software-render
fi
timeout 100s dbus-run-session -- /case/runtime/electron /case/tests/linux/installed.cjs "$1"
