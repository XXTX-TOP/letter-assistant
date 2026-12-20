#!/bin/sh
# Run as the intended desktop user. No probing of personal files or network.
set -eu
PATH=/usr/bin:/bin
export PATH LC_ALL=C
unset LD_PRELOAD LD_LIBRARY_PATH LD_AUDIT
name=letter-assistant-preview
binary=/opt/letter-assistant-preview/electron
status=0
if [ "$(id -u)" -eq 0 ]; then
    echo 'user=requires-non-root'
    exit 2
fi
arch=$(dpkg --print-architecture 2>/dev/null || echo unavailable)
cpu=$(uname -m)
case "$arch:$cpu" in
    amd64:x86_64|arm64:aarch64) echo "arch=$arch" ;;
    *) echo 'arch=unsupported'; status=1 ;;
esac
if command -v unshare >/dev/null && unshare --user --map-root-user true 2>/dev/null; then
    echo 'userns=available'
else
    echo 'userns=blocked-or-unknown'
    status=1
fi
case "${GTK_IM_MODULE-}:${QT_IM_MODULE-}:${XMODIFIERS-}" in
    *fcitx*) echo 'ime_hint=fcitx' ;;
    *ibus*) echo 'ime_hint=ibus' ;;
    *) echo 'ime_hint=unknown' ;;
esac
if [ -n "${WAYLAND_DISPLAY-}" ]; then echo 'display_hint=wayland'
elif [ -n "${DISPLAY-}" ]; then echo 'display_hint=x11'
else echo 'display_hint=unknown'
fi
echo 'software_render=--software-render'
if [ ! -x "$binary" ]; then
    echo 'linkage=not-installed'
    exit 1
fi
if [ "$(dpkg-query -W -f='${Architecture}' "$name" 2>/dev/null || true)" != "$arch" ] ||
   [ -L "$binary" ] || [ "$(stat -c %u "$binary")" != 0 ] || [ -w "$binary" ]; then
    echo 'binary=invalid-install'
    exit 1
fi
# Check only the installed executable. Never accept an arbitrary ldd argument.
if deps=$(ldd "$binary" 2>&1) && ! printf '%s\n' "$deps" | grep -q 'not found'; then
    echo 'linkage=ok'
else
    echo 'linkage=unresolved'
    printf '%s\n' "$deps" | awk '/=> not found/ && $1 ~ /^[[:alnum:]_.+-]+$/ {print "missing=" $1}'
    status=1
fi
exit "$status"
