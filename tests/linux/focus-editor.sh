#!/bin/bash
# In a private test display a transient X11 window can disappear between
# enumeration and XGetWindowAttributes. Retry only that race, never the app,
# the close keystroke, or any document operation.
set -euo pipefail
[[ ${1:-} =~ ^[1-9][0-9]{0,2}$ ]] || exit 2
end=$((SECONDS + $1))
log=$(mktemp)
trap 'rm -f -- "$log"' EXIT
while (( (remaining = end - SECONDS) > 0 )); do
    if wins=$(timeout "${remaining}s" xdotool search --sync --onlyvisible --name "工作联系函助手" 2>"$log"); then
        win=${wins%%$'\n'*}
        [[ $win =~ ^[1-9][0-9]*$ ]] || exit 1
        if xdotool windowfocus "$win" 2>"$log"; then
            exit 0
        fi
    fi
    cat "$log" >&2
    grep -qw 'BadWindow' "$log" || exit 1
    sleep 0.1
done
echo "Editor did not appear within the launch deadline" >&2
exit 1
