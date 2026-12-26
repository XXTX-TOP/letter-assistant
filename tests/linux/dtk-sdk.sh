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
packages=(python3 g++ pkg-config binutils libdtk6widget-dev libdtk6gui-dev libdtk6core-dev
          qt6-base-dev qt6-qpa-plugins fonts-noto-cjk fonts-noto-color-emoji fonts-dejavu-core libxcb-cursor0
          weston qt6-wayland xvfb xauth openbox xdotool xclip x11-utils dbus-daemon passwd
          python3-xlib python3-pil fcitx5 fcitx5-pinyin fcitx5-frontend-qt6)
for base in https://community-packages.deepin.com/beige https://mirror.nju.edu.cn/deepin/beige; do
    printf 'deb %s crimson main\n' "$base" >/tmp/sdk.list
    echo "Deepin 25 SDK from $base"
    if apt-get "${opts[@]}" update &&
        apt-get "${opts[@]}" install -y --no-install-recommends "${packages[@]}"; then
        dpkg-query -W "${packages[@]}"
        useradd --no-create-home --uid 10001 --home-dir /tmp/letter-vm --shell /usr/sbin/nologin letter-vm
        exit 0
    fi
done
echo 'No signed Deepin 25 repository provided the complete native SDK' >&2
exit 1
