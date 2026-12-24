#!/usr/bin/env bash
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" = github-hosted ]]
case "${1:-}" in
  loong-host)
    for pkg in qemu-system-misc cpio mtools dosfstools binutils-loongarch64-linux-gnu; do
      dpkg-query -W -f='${Package} ${Version} ${Status}\n' "$pkg" | grep 'install ok installed$'
    done
    qemu-system-loongarch64 --version
    loongarch64-linux-gnu-objdump --version
    cpio --version
    mcopy -V
    command -v mkfs.vfat
    ;;
  rootfs-amd64|rootfs-arm64)
    if [[ "$1" = rootfs-arm64 ]]; then expected=arm64; else expected=amd64; fi
    test "$(dpkg --print-architecture)" = "$expected"
    for pkg in skopeo fontconfig python3-fonttools; do
      dpkg-query -W -f='${Package} ${Version} ${Status}\n' "$pkg" | grep 'install ok installed$'
    done
    skopeo --version
    fc-list --version
    /usr/bin/python3 -c 'import fontTools; print(fontTools.__version__)'
    ;;
  *) exit 2 ;;
esac
