#!/bin/bash
# Only the disposable runtime image has these inputs. Never install on a runner.
set -euo pipefail
test -f /.dockerenv && test -f /letter-preview.deb
test "$GITHUB_ACTIONS:$RUNNER_ENVIRONMENT" = true:github-hosted
test "$(id -u)" = 0
test "$(dpkg --print-architecture):$(uname -m)" = "$1:$2"
grep -Ei '^ID="?deepin"?$' /etc/os-release
test "$(ls /sys/class/net)" = lo
for tool in g++ qmake6 dpkg-shlibdeps; do
    if command -v "$tool" >/dev/null; then echo "Unexpected SDK component $tool"; exit 1; fi
done
pkg=letter-dtk-editor-preview
bin=/usr/bin/letter-dtk-editor
desktop=io.github.XXTX_TOP.LetterDraft
test ! -e "$bin"
test "$(dpkg-deb -f /letter-preview.deb Package)" = "$pkg"
test "$(dpkg-deb -f /letter-preview.deb Architecture)" = "$1"
version=$(python3 -IB packaging/linux/dtk/editor/build-editor.py --version)
test "$(dpkg-deb -f /letter-preview.deb Version)" = "$version"
test "$(sha256sum /letter-preview.deb | cut -d' ' -f1)" = "$3"
test "$(dpkg-deb --ctrl-tarfile /letter-preview.deb | tar -tf - | sort)" = $'./\n./control'
dpkg -i /letter-preview.deb
test "$(dpkg-query -W -f='${Status}' "$pkg")" = 'install ok installed'
test "$(dpkg-query -W -f='${Version}' "$pkg")" = "$version"
test "$(sha256sum "$bin" | cut -d' ' -f1)" = "$4"
test -x "$bin"
desktop-file-validate "/usr/share/applications/$desktop.desktop"
test -f "/usr/share/mime/packages/$desktop.xml"
test -f "/usr/share/mime/packages/$desktop.letter.xml"
echo "PASS clean offline install $pkg on $1, executable $4"
export LANG=C.UTF-8
# Independent home, clipboard, display and timeout for each installed scenario.
status=0
roots=()
for part in letter notice; do
    work=$(mktemp -d /tmp/letter-dtk.XXXXXXXX)
    roots+=("$work")
    chown 10001:10001 "$work"
    for scale in 1 2; do
        echo "Installed DTK $part test ${scale}x"
        home=$work/desktop-$scale
        install -o 10001 -g 10001 -m 0700 -d "$home"
        if ! setpriv --reuid=10001 --regid=10001 --clear-groups --no-new-privs \
            env -i HOME="$home" TMPDIR="$home" XDG_RUNTIME_DIR="$home" \
            PATH=/usr/bin:/bin LANG=C.UTF-8 XDG_CONFIG_HOME="$home/config" XDG_DATA_HOME="$home/data" \
            XDG_CACHE_HOME="$home/cache" XDG_STATE_HOME="$home/state" QT_QPA_PLATFORM=xcb \
            QT_SCALE_FACTOR="$scale" QT_X11_NO_MITSHM=1 LIBGL_ALWAYS_SOFTWARE=1 \
            timeout 180s xvfb-run -a -s "-screen 0 $((1280*scale))x$((800*scale))x24 -nolisten tcp" \
            dbus-run-session -- bash tests/linux/dtk-desktop.sh "$bin" "$part"; then
            echo "FAIL installed $part ${scale}x"
            status=1
        fi
    done
done
# Check user-created data survives removal. Do not follow links or traverse outside the disposable home.
find "${roots[@]}" -xdev -type f \( -name '*.ladraft' -o -name '*.laletter' -o -name '*.lanotice' -o -name '*.草稿.json' -o -name '*.docx' \) \
    -exec sha256sum '{}' + | sort > /tmp/letter-files.txt
dpkg --purge "$pkg"
test ! -e "$bin" && test ! -e "/usr/share/applications/$desktop.desktop"
test ! -e "/usr/share/mime/packages/$desktop.xml"
test ! -e "/usr/share/mime/packages/$desktop.letter.xml"
if [[ -s /tmp/letter-files.txt ]]; then sha256sum --quiet -c /tmp/letter-files.txt; fi
test "$status" = 0
test "$(grep -c '\.docx$' /tmp/letter-files.txt)" -ge 4
test "$(grep -c '\.lanotice$' /tmp/letter-files.txt)" -ge 6
test "$(grep -c '\.草稿\.json$' /tmp/letter-files.txt)" -ge 4
test "$(grep -c '\.laletter$' /tmp/letter-files.txt)" -ge 4
test "$(grep -c '\.ladraft$' /tmp/letter-files.txt)" -ge 2
echo "PASS removed native editor, retained synthetic drafts and Word files"
