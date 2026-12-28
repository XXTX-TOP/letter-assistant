#!/bin/bash
# Guard against an accidental local launch. The workflow verifies trust before checkout.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "$(uname -s)" == Darwin ]]
[[ "$(/usr/bin/sw_vers -productVersion | cut -d. -f1)" -ge 26 ]]
case "${RUNNER_ENVIRONMENT:-}:${RUNNER_ARCH:-}:$(uname -m)" in
  self-hosted:ARM64:arm64)
    [[ "${GITHUB_REPOSITORY_ID:-}:${LETTER_MAC_ISOLATED:-}" == 1494600358:1 ]]
    case "${RUNNER_NAME:-}" in letter-mac-arm64-isolated|letter-mac-arm64-isolated-*) ;; *) exit 2 ;; esac
    case "$(/usr/sbin/sysctl -n hw.model)" in VirtualMac*) ;; *) exit 2 ;; esac
    ;;
  *) echo 'Requires an isolated local Apple Silicon VM.' >&2; exit 2 ;;
esac
