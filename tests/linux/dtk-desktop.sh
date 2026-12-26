#!/bin/bash
# Only an isolated X server in the hosted Deepin container. Do not connect to
# the machine's display, clipboard, IM service, desktop session or documents.
set -euo pipefail
test -f /.dockerenv
test "$(id -u)" = 10001
test "$QT_QPA_PLATFORM" = xcb
[[ $DISPLAY =~ ^:[0-9]+$ && $HOME == /tmp/letter-dtk.*/desktop-* ]]
mkdir -p "$XDG_CONFIG_HOME/fcitx5"
cat > "$XDG_CONFIG_HOME/fcitx5/profile" <<'EOF'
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
openbox --sm-disable >"$HOME/wm.log" 2>&1 &
wm=$!
fcitx5 --disable=cloudpinyin >"$HOME/ime.log" 2>&1 &
ime=$!
finish() {
    if test "$?" != 0; then tail -25 "$HOME/wm.log" "$HOME/ime.log"; fi
    kill "$ime" "$wm" 2>/dev/null || true
}
trap finish EXIT
for _ in {1..60}; do
    if xprop -root _NET_SUPPORTING_WM_CHECK | grep -q 'window id' &&
        fcitx5-remote >/dev/null 2>&1; then break; fi
    sleep .1
done
kill -0 "$ime" "$wm"
export QT_IM_MODULE=fcitx XMODIFIERS=@im=fcitx
python3 -IBu tests/linux/dtk-desktop.py "$1"
