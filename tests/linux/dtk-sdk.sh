#!/usr/bin/env bash
# Only in a throw-away Deepin container on a GitHub-hosted native Linux runner.
set -euo pipefail
test -f /.dockerenv
test "$(dpkg --print-architecture)" = "$1"
test "$(uname -m)" = "$2"
grep -Ei '^ID="?deepin"?$' /etc/os-release
grep -E '^(VERSION|VERSION_ID|VERSION_CODENAME|PRETTY_NAME)=' /etc/os-release
printf 'Native CPU %s / dpkg %s\n' "$(uname -m)" "$(dpkg --print-architecture)"
export DEBIAN_FRONTEND=noninteractive
# Ignore stale indexes shipped in the image. Require signed metadata from Deepin.
opts=(-o Dir::Etc::sourcelist=/tmp/sdk.list -o Dir::Etc::sourceparts=-
      -o Dir::State::lists=/tmp/dtk-indices -o Acquire::Languages=none
      -o Acquire::Retries=2 -o Acquire::https::Timeout=35
      -o Acquire::https::CaInfo=/tmp/build-ca.crt
      -o Acquire::https::Verify-Peer=true -o Acquire::https::Verify-Host=true
      -o Acquire::AllowInsecureRepositories=false -o APT::Get::AllowUnauthenticated=false
      -o APT::Update::Error-Mode=any)
mkdir -p /tmp/dtk-indices/partial
packages=(python3 fonts-noto-cjk fonts-noto-color-emoji fonts-dejavu-core
          xvfb xauth openbox xdotool xclip x11-utils dbus-daemon passwd util-linux
          python3-xlib python3-pil fcitx5 fcitx5-pinyin fcitx5-frontend-qt6)
mode=${3:-sdk}
case "$mode" in
    sdk) packages+=(g++ pkg-config binutils libdtk6widget-dev libdtk6gui-dev libdtk6core-dev
                    qt6-base-dev qt6-qpa-plugins libxcb-cursor0 weston qt6-wayland
                    dpkg-dev desktop-file-utils shared-mime-info) ;;
    runtime)
        test "$(dpkg-deb -f /letter-preview.deb Package)" = letter-dtk-editor-preview
        test "$(dpkg-deb -f /letter-preview.deb Architecture)" = "$1"
        deps=$(dpkg-deb -f /letter-preview.deb Depends)
        test -n "$deps"
        ;;
    legacy)
        # Only extend the clean runtime copy. Never install either application online.
        test "$(id -u letter-vm)" = 10001
        test "$(dpkg-deb -f /legacy.deb Package)" = letter-assistant-preview
        test "$(dpkg-deb -f /legacy.deb Architecture)" = "$1"
        packages=(desktop-file-utils shared-mime-info)
        deps=$(dpkg-deb -f /legacy.deb Depends)
        test -n "$deps"
        opts+=(--no-remove)
        ;;
    *) exit 64 ;;
esac
for base in https://community-packages.deepin.com/beige https://mirror.nju.edu.cn/deepin/beige; do
    printf 'deb %s crimson main\n' "$base" >/tmp/sdk.list
    echo "Deepin 25 $mode from $base"
    if apt-get "${opts[@]}" update &&
        apt-get "${opts[@]}" install -y --no-install-recommends "${packages[@]}" &&
        { [[ "$mode" == sdk ]] || apt-get "${opts[@]}" -y --no-install-recommends satisfy "$deps"; }; then
        dpkg-query -W "${packages[@]}"
        if [[ "$mode" != legacy ]]; then
            useradd --no-create-home --uid 10001 --home-dir /tmp/letter-vm --shell /usr/sbin/nologin letter-vm
        fi
        exit 0
    fi
done
echo 'No signed Deepin 25 repository provided the complete native SDK' >&2
exit 1
