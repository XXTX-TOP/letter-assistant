#!/bin/bash
# Only inside a disposable container. No registry login, publish, or host mounts.
set -euo pipefail
test -f /.dockerenv
if [[ $1 == yangtze ]]; then
  # Only empty directories on an isolated in-memory fs. Never write to sysfs.
  test "$(stat -f -c '%T' /sys)" = tmpfs
  mkdir -p /sys/{bus,block,devices,class,dev}
fi
test "$(dpkg --print-architecture)" = "$2"
grep -E '^(ID|NAME|VERSION_ID|VERSION_CODENAME)=' /etc/os-release
getconf GNU_LIBC_VERSION
case "$1" in
  buster)
    grep -q '^VERSION_CODENAME=buster$' /etc/os-release
    mirrors=(https://archive.debian.org/debian)
    components=main ;;
  bionic)
    grep -q '^VERSION_CODENAME=bionic$' /etc/os-release
    if [[ $2 == arm64 ]]; then
      mirrors=(https://ports.ubuntu.com/ubuntu-ports)
    else
      mirrors=(https://archive.ubuntu.com/ubuntu)
    fi
    components='main universe' ;;
  beige)
    grep -Eiq '^ID="?deepin"?$' /etc/os-release
    mirrors=(https://community-packages.deepin.com/beige https://mirror.nju.edu.cn/deepin/beige)
    components='main community' ;;
  nile|yangtze)
    grep -Eiq '^ID="?openkylin"?$' /etc/os-release
    mirrors=(https://mirror.nju.edu.cn/openkylin https://mirrors.aliyun.com/openkylin)
    components=main ;;
  *) exit 2 ;;
esac
test "$(dpkg-deb -f /test.deb Architecture)" = "$2"
test "$(dpkg-deb -f /test.deb Package)" = letter-assistant-preview
# Use the suite's own keys. Never inherit a testing overlay or Ubuntu sources.
export DEBIAN_FRONTEND=noninteractive
opts=(-o Dir::Etc::sourcelist=/tmp/probe.list -o Dir::Etc::sourceparts=-
      -o Acquire::https::CaInfo=/tmp/roots.crt -o Acquire::Retries=2
      -o Acquire::https::Timeout=30 -o Acquire::Languages=none
      -o Acquire::AllowInsecureRepositories=false -o APT::Get::AllowUnauthenticated=false
      -o Acquire::https::Verify-Peer=true -o Acquire::https::Verify-Host=true
      -o APT::Update::Error-Mode=any)
# Keep our package index separate even when the base image shipped old lists.
mkdir -p /tmp/indices/partial /case /proof
opts+=(-o Dir::State::lists=/tmp/indices)
mapfile -t libs < <(dpkg-deb -f /test.deb Depends | tr ',' '\n' | awk '{print $1}')
# Desktop images may already provide the entire dependency set. Do not
# ask apt to reconfigure unrelated system services on a container host.
# libgcc_s moved from libgcc1 to libgcc-s1. Do not inject a newer library
# into older releases. dpkg still resolves the unchanged alternatives.
# shellcheck disable=SC2016 # dpkg field identifier
if [[ $(dpkg-query -W -f='${db:Status-Status}' libgcc1 2>/dev/null || :) == installed ]]; then
  libs=("${libs[@]/#libgcc-s1/libgcc1}")
fi
tools=(util-linux desktop-file-utils dbus-x11 fonts-noto-cjk)
# In 18.04 setpriv is a separate signed package in universe. It is used
# exclusively by the isolated X11 harness, never by the shipped editor.
if [[ $1 == bionic ]]; then tools+=(setpriv); fi
installed(){
  local package
  for package in "${libs[@]}" "${tools[@]}"; do
    # shellcheck disable=SC2016 # dpkg field identifier
    [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null) == installed ]] || return 1
  done
}
dpkg --audit | head -20
if installed; then
  echo 'Dependencies already installed, no package changes requested'
  exit 0
fi
for mirror in "${mirrors[@]}"; do
  echo "deb $mirror $1 $components" >/tmp/probe.list
  echo "Checking signed suite $1 from $mirror"
  if ! apt-get "${opts[@]}" update; then continue; fi
  # Prefer time64 providers on distributions shipping both sides of the
  # transition. dpkg must still satisfy the *unchanged* public Depends.
  resolved=()
  for lib in "${libs[@]}"; do
    if apt-cache "${opts[@]}" show "${lib}t64" 2>/dev/null | grep '^Provides:' | grep -Fw "$lib" >/dev/null; then
      lib="${lib}t64"
    fi
    resolved+=("$lib")
  done
  echo "Resolved: ${resolved[*]}"
  if apt-get "${opts[@]}" install -y --no-install-recommends "${resolved[@]}" \
      "${tools[@]}"; then
    dpkg-query -W libc6 libnss3
    getconf GNU_LIBC_VERSION
    test -x /usr/bin/setpriv
    test -x /usr/bin/unshare
    exit 0
  fi
done
echo 'Signed repository or dependency provisioning failed' >&2
exit 1
