#!/bin/sh
# Run as the intended desktop user. No probing of personal files or network.
set -eu
PATH=/usr/bin:/bin
export PATH LC_ALL=C
unset LD_PRELOAD LD_LIBRARY_PATH LD_AUDIT
name=letter-assistant-preview
binary=/opt/letter-assistant-preview/electron
status=0
arch=$(dpkg --print-architecture 2>/dev/null || echo unavailable)
cpu=$(uname -m)
minimum=2.25
case "$arch:$cpu" in
    loongarch64:loongarch64) minimum=2.28; loader=/lib64/ld.so.1 ;;
    loong64:loongarch64) minimum=2.38; loader=/lib64/ld-linux-loongarch-lp64d.so.1 ;;
esac
glibc=$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '$1=="glibc" && $2 ~ /^[0-9]+[.][0-9]+$/ {print $2}')
if [ -n "$glibc" ] && dpkg --compare-versions "$glibc" ge "$minimum"; then
    echo "glibc=$glibc"
else
    echo "glibc=unsupported-or-unknown required=$minimum"
    status=1
fi
if [ "$(id -u)" -eq 0 ]; then
    echo 'user=requires-non-root'
    exit 2
fi
# Print only an allowlisted family and numeric version from system metadata.
# Never execute release files or treat these labels as qualification results.
if [ -r /etc/os-release ]; then
    awk -F= '
    $1=="ID" {id=tolower($2); gsub(/"/,"",id)}
    $1=="VERSION_ID" {version=$2; gsub(/"/,"",version)}
    END {
        if (id!="uos" && id!="kylin" && id!="deepin" && id!="openkylin") id="other"
        if (version !~ /^[0-9]+([.][0-9]+)*$/ || length(version)>20) version="unknown"
        print "os_hint=" id
        print "os_version_hint=" version
    }' /etc/os-release
else
    echo 'os_hint=unknown'
fi
case "$arch:$cpu" in
    amd64:x86_64) triplet=x86_64-linux-gnu; echo "arch=$arch" ;;
    arm64:aarch64) triplet=aarch64-linux-gnu; echo "arch=$arch" ;;
    loongarch64:loongarch64|loong64:loongarch64)
        triplet=loongarch64-linux-gnu
        echo "arch=$arch"
        if [ ! -x "$loader" ]; then echo "missing=$loader"; exit 1; fi
        if [ "$arch" = loong64 ] && ! grep -Eiq '(^|[[:space:]])lsx([[:space:]]|$)' /proc/cpuinfo; then
            echo 'cpu=lsx-not-detected'
            exit 1
        fi
        ;;
    *) echo 'arch=unsupported'; exit 1 ;;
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
   [ "$(dpkg-query -W -f='${db:Status-Status}' "$name" 2>/dev/null || true)" != installed ] ||
   [ -L "$binary" ] || [ "$(stat -c %u "$binary")" != 0 ] || [ -w "$binary" ]; then
    echo 'binary=invalid-install'
    exit 1
fi
version=$(dpkg-query -W -f='${Version}' "$name")
case "$version" in
    ''|*[!a-zA-Z0-9.+:~-]*) echo 'package_version=unknown' ;;
    *) echo "package_version=$version" ;;
esac
# Chromium loads this bridge dynamically. ldd on the main binary misses it.
# Older mawk treats the slash in a negated bracket as a literal delimiter.
# Accept only the target architecture's package-owned multiarch paths.
bridge=$(dpkg-query -L "libx11-xcb1:$arch" 2>/dev/null |
    awk -v dir="/lib/$triplet/libX11-xcb.so.1" '$0 == dir || $0 == ("/usr" dir) {print; exit}')
if [ -n "$bridge" ] && [ -f "$bridge" ] && [ -r "$bridge" ]; then
    echo 'x11_bridge=ok'
else
    echo 'x11_bridge=unresolved'
    echo 'missing=libX11-xcb.so.1'
    status=1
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
