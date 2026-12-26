#!/usr/bin/env bash
# Run offline in the prepared container. No user folders, host display or session bus.
set -euo pipefail
test -f /.dockerenv
test "$(id -u)" -ne 0
test "$(uname -m)" = "$2"
test "$(dpkg --print-architecture)" = "$1"
grep -Ei '^ID="?deepin"?$' /etc/os-release
grep -E '^(VERSION|VERSION_ID|VERSION_CODENAME|PRETTY_NAME)=' /etc/os-release
umask 077
export LANG=C.UTF-8 QT_QPA_PLATFORM=offscreen
work=$(mktemp -d /tmp/letter-dtk.XXXXXXXX)
export HOME="$work" XDG_RUNTIME_DIR="$work" TMPDIR="$work"
export DBUS_SESSION_BUS_ADDRESS="unix:path=$work/no-bus"
sdk=(dtk6widget dtk6gui dtk6core Qt6Widgets Qt6Gui Qt6Core)
echo "Native build on $(uname -m), dpkg $(dpkg --print-architecture), compiler $(g++ -dumpmachine)"
for package in "${sdk[@]}"; do
    printf '%s %s\n' "$package" "$(pkg-config --modversion "$package")"
    lib="$(pkg-config --variable=libdir "$package")/lib$package.so"
    readlink -e "$lib"
done
pkg-config --cflags --libs "${sdk[@]}"
editor=packaging/linux/dtk/editor
python3 -IB "$editor/test-build-editor.py"
# Report independent failures in a single run. Every failure blocks this job.
run_case() {
    case "$1" in
        draft|input|letter-draft|letter-preview)
            if [[ "$1" == letter-* ]]; then
                name=$1
                module=Qt6Core
                if [[ "$1" == letter-preview ]]; then module=Qt6Widgets; fi
            elif [[ "$1" == draft ]]; then
                module=Qt6Core
                name=draft-file
            else
                module=Qt6Widgets
                name=body-editor
            fi
            read -r -a flags <<<"$(pkg-config --cflags --libs "$module")"
            g++ -std=c++17 -Wall -Wextra -fPIC -pthread "tests/linux/dtk-$name.cpp" \
                "${flags[@]}" -o "$work/$1"
            if [[ "$1" == letter-preview ]]; then
                export DTK_CAPTURE_LETTER_PROBE=1
            fi
            timeout 30s "$work/$1" ;;
        notice)
            read -r -a flags <<<"$(pkg-config --cflags --libs Qt6Core)"
            g++ -std=c++17 -Wall -Wextra -fPIC -pthread -I"$editor" tests/linux/dtk-notice.cpp \
                "${flags[@]}" -o "$work/notice"
            notice_out=$(mktemp -d "$work/notice-files.XXXXXXXX")
            timeout 30s "$work/notice" "$notice_out"
            python3 -IB tests/linux/dtk-notice-verify.py "$notice_out" ;;
        window)
            python3 -IB "$editor/build-editor.py" "$work/compiled"
            binary="$work/compiled/letter-dtk-editor"
            readelf -h -d "$binary" | grep -E 'Machine:|NEEDED'
            sha256sum "$binary"
            sh tests/linux/dtk-editor-window.sh "$binary" ;;
        package)
            python3 -IB "$editor/test-package-deb.py" -v
            binary="$work/compiled/letter-dtk-editor"
            python3 -IB "$editor/package-deb.py" "$binary" "$work/deb-out"
            files=("$work"/deb-out/*.deb)
            test "${#files[@]}" = 1
            deb=${files[0]}
            test -f "$deb" && test ! -L "$deb"
            test "$(dpkg-deb -f "$deb" Architecture)" = "$(dpkg --print-architecture)"
            dpkg-deb -f "$deb" Package Version Architecture Depends
            dpkg-deb --contents "$deb"
            sha256sum "$deb"
            install -m 644 "$deb" /transfer/
            sha256sum "$binary" | cut -d' ' -f1 > /transfer/editor.sha
            chmod 644 /transfer/editor.sha ;;
        wayland)
            python3 -IB tests/linux/dtk-wayland-check.py
            bash tests/linux/dtk-wayland.sh "$work/compiled/letter-dtk-editor" ;;
        desktop-1|desktop-2)
            scale=${1#desktop-}
            private="$work/$1"
            mkdir -m 700 "$private"
            unset DISPLAY WAYLAND_DISPLAY SESSION_MANAGER XAUTHORITY DBUS_SESSION_BUS_ADDRESS
            export HOME="$private" XDG_RUNTIME_DIR="$private" TMPDIR="$private"
            export XDG_CONFIG_HOME="$private/config" XDG_DATA_HOME="$private/data"
            export XDG_CACHE_HOME="$private/cache" XDG_STATE_HOME="$private/state"
            export QT_QPA_PLATFORM=xcb QT_SCALE_FACTOR="$scale" QT_X11_NO_MITSHM=1
            export LIBGL_ALWAYS_SOFTWARE=1
            timeout 180s xvfb-run -a -s "-screen 0 $((1280*scale))x$((800*scale))x24 -nolisten tcp" \
                dbus-run-session -- bash tests/linux/dtk-desktop.sh "$work/compiled/letter-dtk-editor" ;;
        *) exit 2 ;;
    esac
}
status=0
for part in draft input letter-draft letter-preview notice window package wayland desktop-1 desktop-2; do
    echo "DTK $part start"
    set +e
    (set -e; run_case "$part")
    rc=$?
    set -e
    if ((rc)); then
        echo "FAILED $part ($rc)" >&2
        status=1
    else
        echo "PASS $part"
    fi
done
exit "$status"
