#!/bin/bash
# Use the already built editor in the offline Deepin test container.
set -euo pipefail
umask 077
stop() { echo "DTK Wayland guard failed: $1" >&2; exit 2; }
[[ $# == 1 && ${RUNNER_ENVIRONMENT-} == github-hosted && ${GITHUB_ACTIONS-} == true ]] || stop hosted
[[ -f /.dockerenv && $(id -u) == 10001 && -d /evidence && ! -L /evidence ]] || stop container
grep -Eiq '^ID="?deepin"?$' /etc/os-release || stop distro
[[ $(awk 'NR>2 {print $1}' /proc/net/dev) == lo: ]] || stop network
binary=$(realpath -e -- "$1")
[[ $binary == /tmp/letter-dtk.*/compiled/letter-dtk-editor && -x $binary ]] || stop editor
dpkg-query -W weston qt6-wayland fcitx5 fcitx5-pinyin fcitx5-frontend-qt6
sha256sum "$binary"
home=$(mktemp -d /tmp/dtk-wl.XXXXXXXX)
mkdir -p "$home/config/fcitx5"
cat > "$home/config/fcitx5/profile" <<'EOF'
[Groups/0]
Name=VM
Default Layout=us
DefaultIM=pinyin

[Groups/0/Items/0]
Name=keyboard-us
Layout=

[Groups/0/Items/1]
Name=pinyin
Layout=

[GroupOrder]
0=VM
EOF
# The container discards its private tmpfs on exit. Never inherit a desktop.
exec env -i PATH=/usr/bin:/bin LANG=C.UTF-8 HOME="$home" XDG_RUNTIME_DIR="$home" \
    XDG_CONFIG_HOME="$home/config" XDG_CACHE_HOME="$home/cache" XDG_DATA_HOME="$home/data" \
    XDG_STATE_HOME="$home/state" TMPDIR="$home" \
    timeout -k 5s 65s xvfb-run -a -s '-screen 0 1280x800x24 -nolisten tcp' \
    dbus-run-session -- python3 -IBu tests/linux/dtk-wayland.py "$binary"
