#!/bin/bash
set -euo pipefail
if ! bash "$(dirname "$0")/../mac-ci-runtime.sh"; then
  echo '本项含 WebKit 集成测试，须由 GitHub Actions 的 Intel 运行器或隔离的本机 Apple 芯片虚拟机执行。' >&2
  exit 2
fi
cd "$(dirname "$0")/../.."
umask 077
base=$(mktemp -d "${RUNNER_TEMP:?}/letter-proof-test.XXXXXXXX")
trap 'rm -rf "$base"' EXIT
mkdir "$base/home" "$base/tmp"
swiftc -parse-as-library -target "$(uname -m)-apple-macos11.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" \
  -framework Cocoa -framework WebKit -framework PDFKit -framework Security \
  packaging/NativeFiles.swift packaging/LayoutProof.swift tests/layout/SwiftProofTest.swift \
  -o "$base/ProofChecks"
env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=en_US.UTF-8 \
  HOME="$base/home" CFFIXED_USER_HOME="$base/home" TMPDIR="$base/tmp" \
  GITHUB_ACTIONS="$GITHUB_ACTIONS" RUNNER_ENVIRONMENT="$RUNNER_ENVIRONMENT" RUNNER_ARCH="$RUNNER_ARCH" \
  LETTER_MAC_ISOLATED="${LETTER_MAC_ISOLATED:-}" GITHUB_REPOSITORY_ID="$GITHUB_REPOSITORY_ID" \
  "$base/ProofChecks"
