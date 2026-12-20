#!/bin/bash
# X11 input driver lives on the runner, not in the distro's dependency set.
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_ACTIONS" = true
root=$1 work=$2 tag=$3 stage=$4
[[ $DISPLAY =~ ^:[0-9]+$ ]]
socket=/tmp/.X11-unix/X${DISPLAY#:}
test -S "$socket"
test "$(wc -l </proc/net/dev)" -eq 3
grep -q 'lo:' /proc/net/dev
# A new session gets its own writable temporary area. No runner /tmp.
temp=$(mktemp -d "$work/temp-XXXXXX")
shm=$(mktemp -d "$work/shm-XXXXXX")
mkdir "$temp/.X11-unix"
chmod 1777 "$temp" "$shm" "$temp/.X11-unix"
sudo /usr/bin/env -i PATH=/usr/bin:/bin /usr/bin/bwrap \
    --unshare-pid --unshare-ipc --unshare-uts --new-session --die-with-parent \
    --ro-bind "$root" / --dev /dev --bind "$shm" /dev/shm --proc /proc --bind "$temp" /tmp --tmpfs /run \
    --ro-bind "$socket" "$socket" --ro-bind "$XAUTHORITY" /tmp/xauthority \
    --ro-bind "$work/harness" /case --bind "$work/profile" /proof --chdir /case \
    --cap-drop ALL --cap-add CAP_SETUID --cap-add CAP_SETGID \
    /usr/bin/setpriv --reuid="$(id -u)" --regid="$(id -g)" --clear-groups --no-new-privs \
    /usr/bin/env -i PATH=/usr/bin:/bin LANG=C.UTF-8 HOME=/proof/home DISPLAY="$DISPLAY" XAUTHORITY=/tmp/xauthority \
      XDG_CONFIG_HOME=/proof/config XDG_CACHE_HOME=/proof/cache XDG_DATA_HOME=/proof/data \
      GITHUB_ACTIONS="$GITHUB_ACTIONS" RUNNER_ENVIRONMENT="$RUNNER_ENVIRONMENT" \
      GITHUB_SHA="$GITHUB_SHA" RUNNER_TEMP=/proof LETTER_LINUX_TAG="$tag" \
      /bin/bash /case/tests/linux/rootfs/desktop.sh "$stage" &
pid=$!
if [[ $stage == write ]]; then
  for mode in default software; do
    while [[ ! -d $temp/ready-$mode ]]; do
      if ! kill -0 "$pid" 2>/dev/null; then wait "$pid"; exit 1; fi
      sleep 0.2
    done
    if ! win=$(timeout 38s xdotool search --sync --onlyvisible --name "工作联系函助手" | head -1); then
      echo "Window missing ($mode)"
      wait "$pid" || exit $?
      exit 1
    fi
    xdotool windowfocus "$win"
    mkdir "$temp/observed-$mode"
    xdotool key ctrl+w
    echo "PASS installed launcher on private X11 display ($mode)"
  done
fi
wait "$pid"
