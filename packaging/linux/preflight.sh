#!/bin/sh
# Run as the intended desktop user. No probing of personal files or network.
set -eu
PATH=/usr/bin:/bin
export PATH LC_ALL=C
unset LD_PRELOAD LD_LIBRARY_PATH LD_AUDIT
name=letter-assistant-preview
binary=/opt/letter-assistant-preview/electron
status=0
glibc=$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '$1=="glibc" && $2 ~ /^[0-9]+[.][0-9]+$/ {print $2}')
if [ -n "$glibc" ] && dpkg --compare-versions "$glibc" ge 2.25; then
    echo "glibc=$glibc"
else
    echo "glibc=unsupported-or-unknown required=2.25"
    status=1
fi
if [ "$(id -u)" -eq 0 ]; then
    echo 'user=requires-non-root'
    exit 2
fi
arch=$(dpkg --print-architecture 2>/dev/null || echo unavailable)
cpu=$(uname -m)
# Print only an allowlisted family and numeric version from system metadata.
# Never execute release files or treat these labels as qualification results.
if [ -r /etc/os-release ]; then
    awk -F= '
    $1=="ID" {id=tolower($2); gsub(/"/,"",id)}
    $1=="VERSION_ID" {version=$2; gsub(/"/,"",version)}
    END {
        if (id!="uos" && id!="kylin") id="other"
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
    *) echo 'arch=unsupported'; exit 1 ;;
esac
# Optional, read-only check BEFORE installation. Never run a binary, source
# metadata or invoke a maintainer script from the input archive.
if [ "$#" -ne 0 ]; then
    if [ "$#" -ne 2 ] || [ "$1" != --check-deb ]; then
        echo 'usage: sh preflight.sh --check-deb ./letter-assistant-preview_....deb' >&2
        exit 2
    fi
    deb=$2
    case "$deb" in /*) ;; *) deb=./$deb ;; esac
    invalid() { echo "package=$1"; exit 1; }
    [ -r "$deb" ] && [ -f "$deb" ] && [ ! -L "$deb" ] || invalid unreadable
    info() { dpkg-deb -f "$deb" "$1" 2>/dev/null; }
    [ "$(info Package)" = "$name" ] || invalid wrong-package
    [ "$(info Architecture)" = "$arch" ] || invalid wrong-architecture
    dependencies=$(info Depends) || invalid unknown-dependencies
    # Only this package's dependency grammar is understood. Unknown shapes
    # (including new limits, pre-depends, breaks or conflicts) fail closed.
    for field in Pre-Depends Conflicts Breaks; do
        value=$(info "$field") || invalid incomplete-metadata
        [ -z "$value" ] || invalid unsupported-relationships
    done
    case "$dependencies" in
        'libc6 (>= 2.25), '*) dependencies=${dependencies#*, } ;;
        *) invalid unknown-libc-requirement ;;
    esac
    # Match real installed packages and declared providers, including the
    # time64 transition. Keep names of unrelated system packages private.
    # shellcheck disable=SC2016
    { dpkg-query -W -f='${db:Status-Status}\t${Package}\t${Architecture}\t${Provides}\n' 2>/dev/null && echo __complete__; } |
        awk -F '\t' -v arch="$arch" -v deps="$dependencies" '
        $0 == "__complete__" { done=1; next }
        $1 == "installed" && ($3 == arch || $3 == "all") {
            have[$2]=1
            n=split($4,providers,/, */)
            for(i=1;i<=n;i++){
                sub(/[ :].*$/, "", providers[i])
                have[providers[i]]=1
            }
        }
        END {
            if (!done || !have["libc6"]) exit 1
            n=split(deps,items,/, */)
            if (!n) exit 1
            for(i=1;i<=n;i++){
                name=items[i]
                if (name=="libgcc-s1 | libgcc1"){
                    if (have["libgcc-s1"] || have["libgcc1"]) continue
                } else if (name !~ /^[a-z0-9][a-z0-9.+-]+$/) {
                    print "dependencies=unknown-format"
                    exit 1
                } else if (have[name]) continue
                print "missing=" name
                missing=1
            }
            if (missing) exit 1
        }' || invalid dependencies-unresolved
    [ "$status" = 0 ] || invalid incompatible
    echo 'package=dependencies-found'
    echo 'runtime=not-tested'
    exit 0
fi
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
