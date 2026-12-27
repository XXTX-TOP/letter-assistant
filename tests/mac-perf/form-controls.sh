#!/bin/bash
set -euo pipefail
bash tests/mac-ci-runtime.sh
umask 077
work=$(mktemp -d "${RUNNER_TEMP:?}/form-controls.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
for test in NativeFormControlTest NativeFormChoiceHistoryTest NativeFormRepeatTest NativeFormContextTest NativeFormTopicBoundaryTest; do
  swiftc -parse-as-library -target arm64-apple-macos26.0 \
    -module-cache-path "$work/cache" -framework Cocoa -framework WebKit \
    packaging/NativeFormControl.swift packaging/NativeFormBridge.swift \
    "tests/mac-perf/$test.swift" -o "$work/$test"
  if [[ "$test" == NativeFormTopicBoundaryTest ]]; then
    "$work/$test" tests/mac-perf/n4-topic-boundary.json
  else
    "$work/$test"
  fi
done
